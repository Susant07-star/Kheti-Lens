-- Demo partner details for the in-app directory and local map.
-- Apply after 003_partner_case_loop.sql in Supabase SQL Editor.

alter table public.partner_organizations
  add column if not exists is_demo boolean not null default false,
  add column if not exists phone_display text,
  add column if not exists website_url text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

alter table public.partner_organizations
  drop constraint if exists active_partner_has_verification;
alter table public.partner_organizations
  add constraint active_partner_has_verification check (
    is_active = false
    or is_demo = true
    or (verified_source_url is not null and verified_source_url like 'https://%')
  );

alter table public.partner_organizations
  drop constraint if exists partner_organizations_demo_location_pair;
alter table public.partner_organizations
  add constraint partner_organizations_demo_location_pair check (
    (latitude is null and longitude is null)
    or (
      latitude is not null and longitude is not null
      and latitude between 26.0 and 30.6
      and longitude between 80.0 and 88.3
    )
  );

alter table public.partner_organizations
  drop constraint if exists partner_organizations_website_https;
alter table public.partner_organizations
  add constraint partner_organizations_website_https check (
    website_url is null or website_url ~ '^https://[^[:space:]]+$'
  );

alter table public.partner_organizations
  drop constraint if exists partner_organizations_phone_display_length;
alter table public.partner_organizations
  add constraint partner_organizations_phone_display_length check (
    phone_display is null or char_length(trim(phone_display)) between 3 and 40
  );

create index if not exists partner_organizations_demo_area_idx
  on public.partner_organizations (is_demo, district, municipality)
  where is_active = true;
