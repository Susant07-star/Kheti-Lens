-- Kheti Lens — Weather alerts and Web Push subscriptions

create table if not exists public.weather_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  dedupe_key text not null,
  title text not null,
  description text not null,
  severity text not null check (severity in ('LOW', 'MEDIUM', 'HIGH')),
  affected_area text not null,
  crop_name text not null,
  forecast_time timestamptz not null,
  expires_at timestamptz not null,
  precautions jsonb not null default '[]'::jsonb,
  source text not null,
  retrieved_at timestamptz not null default now(),
  read_at timestamptz,
  is_demo_data boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

alter table public.weather_alerts enable row level security;

drop policy if exists weather_alerts_select_own on public.weather_alerts;
create policy weather_alerts_select_own
  on public.weather_alerts for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists weather_alerts_update_own on public.weather_alerts;
create policy weather_alerts_update_own
  on public.weather_alerts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists weather_alerts_user_active_idx
  on public.weather_alerts (user_id, expires_at desc)
  where expires_at > now();

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  expiration_time timestamptz,
  district text,
  municipality text,
  ward text,
  latitude double precision,
  longitude double precision,
  is_approximate boolean not null default false,
  crop_name text not null default 'Tomato',
  preferences jsonb not null default '{}'::jsonb,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own
  on public.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own
  on public.push_subscriptions for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own
  on public.push_subscriptions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own
  on public.push_subscriptions for delete to authenticated
  using ((select auth.uid()) = user_id);

create index if not exists push_subscriptions_location_idx
  on public.push_subscriptions (district, municipality)
  where expiration_time is null or expiration_time > now();

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default true,
  rainfall boolean not null default true,
  heat boolean not null default true,
  wind boolean not null default true,
  humidity boolean not null default true,
  district text,
  municipality text,
  ward text,
  crop_name text not null default 'Tomato',
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists notification_preferences_select_own on public.notification_preferences;
create policy notification_preferences_select_own
  on public.notification_preferences for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists notification_preferences_insert_own on public.notification_preferences;
create policy notification_preferences_insert_own
  on public.notification_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own
  on public.notification_preferences for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Explicit privileges for the Data API. RLS remains the row-level guard.
grant select, insert, update, delete on public.weather_alerts to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;
