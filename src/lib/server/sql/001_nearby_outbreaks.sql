-- KrishiDrishti AI — Phase 3.2 PostGIS Nearby Outbreak Aggregates
-- Paste and run this script in the Supabase Dashboard SQL Editor:
-- https://supabase.com/dashboard/project/_/sql/new

create extension if not exists postgis with schema extensions;

create table if not exists public.crop_outbreak_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  crop_name text not null check (char_length(trim(crop_name)) > 0),
  symptom_category text not null check (char_length(trim(symptom_category)) > 0),
  district text not null check (char_length(trim(district)) > 0),
  municipality text not null check (char_length(trim(municipality)) > 0),
  ward text,
  -- Stored ONLY when the farmer explicitly opts into consented precise-location reporting.
  precise_location extensions.geography(Point, 4326),
  consented_for_nearby_aggregate boolean not null default false,
  is_verified boolean not null default false,
  is_demo_data boolean not null default false,
  reported_at timestamptz not null default now(),
  constraint precise_location_requires_aggregate_consent check (
    precise_location is null or consented_for_nearby_aggregate = true
  )
);

-- Enable Row Level Security so anonymous/authenticated clients never read other farmers' rows.
alter table public.crop_outbreak_reports enable row level security;

drop policy if exists crop_outbreak_reports_select_own on public.crop_outbreak_reports;
create policy crop_outbreak_reports_select_own
  on public.crop_outbreak_reports
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists crop_outbreak_reports_insert_own on public.crop_outbreak_reports;
create policy crop_outbreak_reports_insert_own
  on public.crop_outbreak_reports
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists crop_outbreak_reports_delete_own on public.crop_outbreak_reports;
create policy crop_outbreak_reports_delete_own
  on public.crop_outbreak_reports
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Indexes for RLS ownership checks, administrative-area lookups, and 5 km PostGIS lookups.
create index if not exists crop_outbreak_reports_user_id_idx
  on public.crop_outbreak_reports (user_id);

create index if not exists crop_outbreak_reports_admin_window_idx
  on public.crop_outbreak_reports (
    lower(trim(district)),
    lower(trim(municipality)),
    reported_at desc
  )
  where consented_for_nearby_aggregate = true;

create index if not exists crop_outbreak_reports_precise_location_gist_idx
  on public.crop_outbreak_reports
  using gist (precise_location)
  where consented_for_nearby_aggregate = true and precise_location is not null;

-- Aggregate-only server RPC. Executed strictly by the Next.js server using service_role.
create or replace function public.get_nearby_outbreaks(
  p_query_mode text,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_radius_m integer default 5000,
  p_district text default null,
  p_municipality text default null,
  p_ward text default null,
  p_window_days integer default 14
)
returns table (
  report_count integer,
  has_demo_data boolean,
  latest_reported_at timestamptz
)
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_window_days integer := greatest(1, least(coalesce(p_window_days, 14), 30));
  v_radius_m integer := greatest(100, least(coalesce(p_radius_m, 5000), 5000));
begin
  if p_query_mode = 'consented_5km_radius' then
    if p_latitude is null or p_longitude is null then
      raise exception 'consented_5km_radius requires p_latitude and p_longitude';
    end if;

    return query
    select
      count(*)::integer as report_count,
      coalesce(bool_or(r.is_demo_data), false) as has_demo_data,
      max(r.reported_at) as latest_reported_at
    from public.crop_outbreak_reports as r
    where r.consented_for_nearby_aggregate = true
      and (r.is_verified = true or r.is_demo_data = true)
      and r.precise_location is not null
      and r.reported_at >= (now() - make_interval(days => v_window_days))
      and extensions.st_dwithin(
        r.precise_location,
        extensions.st_setsrid(
          extensions.st_makepoint(p_longitude, p_latitude),
          4326
        )::extensions.geography,
        v_radius_m
      );
    return;
  elsif p_query_mode = 'administrative_area' then
    if p_district is null or trim(p_district) = '' or p_municipality is null or trim(p_municipality) = '' then
      raise exception 'administrative_area requires non-empty p_district and p_municipality';
    end if;

    return query
    select
      count(*)::integer as report_count,
      coalesce(bool_or(r.is_demo_data), false) as has_demo_data,
      max(r.reported_at) as latest_reported_at
    from public.crop_outbreak_reports as r
    where r.consented_for_nearby_aggregate = true
      and (r.is_verified = true or r.is_demo_data = true)
      and r.reported_at >= (now() - make_interval(days => v_window_days))
      and lower(trim(r.district)) = lower(trim(p_district))
      and lower(trim(r.municipality)) = lower(trim(p_municipality))
      and (
        p_ward is null
        or trim(p_ward) = ''
        or lower(trim(r.ward)) = lower(trim(p_ward))
      );
    return;
  else
    raise exception 'Unsupported p_query_mode: %', p_query_mode;
  end if;
end;
$$;

-- Least privilege: prevent direct browser probing of nearby aggregates; allow only server service_role.
revoke execute on function public.get_nearby_outbreaks(
  text,
  double precision,
  double precision,
  integer,
  text,
  text,
  text,
  integer
) from public, anon, authenticated;

grant execute on function public.get_nearby_outbreaks(
  text,
  double precision,
  double precision,
  integer,
  text,
  text,
  text,
  integer
) to service_role;
