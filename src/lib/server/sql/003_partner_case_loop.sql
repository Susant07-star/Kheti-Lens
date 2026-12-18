-- Farmer accounts, approved partner organizations, shared crop cases and
-- adviser-approved reports. Apply once from the Supabase SQL Editor.
-- Bootstrap platform admins only with a trusted Auth user; never from signup.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.account_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null check (char_length(trim(email)) between 3 and 320),
  display_name text not null check (char_length(trim(display_name)) between 2 and 120),
  account_type text not null check (account_type in ('farmer', 'adviser', 'organization')),
  access_status text not null check (access_status in ('active', 'pending_review', 'rejected')),
  requested_organization text check (
    requested_organization is null or char_length(trim(requested_organization)) between 2 and 160
  ),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint account_profile_status_matches_type check (
    (account_type = 'farmer' and access_status = 'active'
      and requested_organization is null and reviewed_by is null and reviewed_at is null)
    or
    (account_type in ('adviser', 'organization') and requested_organization is not null
      and ((access_status = 'pending_review' and reviewed_by is null and reviewed_at is null)
        or (access_status in ('active', 'rejected') and reviewed_by is not null and reviewed_at is not null)))
  )
);

create table if not exists public.partner_organizations (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(trim(display_name)) between 2 and 160),
  organization_type text not null check (organization_type in ('krishi_gyan_kendra', 'municipal_agriculture_office', 'cooperative', 'ngo', 'private_adviser')),
  district text not null check (char_length(trim(district)) between 2 and 100),
  municipality text not null check (char_length(trim(municipality)) between 2 and 120),
  service_area text,
  verified_source_url text,
  is_active boolean not null default false,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  constraint active_partner_has_verification check (
    is_active = false or (verified_source_url is not null and verified_source_url like 'https://%')
  )
);

create table if not exists public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.partner_organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  member_role text not null check (member_role in ('adviser', 'manager')),
  status text not null check (status in ('pending_review', 'active', 'rejected')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id),
  constraint membership_review_fields check (
    (status = 'pending_review' and reviewed_by is null and reviewed_at is null)
    or (status in ('active', 'rejected') and reviewed_by is not null and reviewed_at is not null)
  )
);

create table if not exists public.farmer_cases (
  id uuid primary key default gen_random_uuid(),
  ticket_code text generated always as ('KL-' || upper(substr(id::text, 1, 8))) stored unique,
  farmer_id uuid not null references auth.users (id) on delete restrict,
  farmer_name text not null check (char_length(trim(farmer_name)) between 2 and 120),
  farmer_email text not null check (char_length(trim(farmer_email)) between 3 and 320),
  organization_id uuid not null references public.partner_organizations (id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'needs_farmer', 'needs_adviser', 'resolved', 'closed')),
  farmer_report jsonb not null,
  confirmed_area jsonb not null,
  share_consent_at timestamptz not null,
  consented_pdf_path text,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.case_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.farmer_cases (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  sender_type text not null check (sender_type in ('farmer', 'adviser', 'system', 'ai')),
  body text not null check (char_length(trim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.adviser_reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.farmer_cases (id) on delete cascade,
  version integer not null check (version > 0),
  created_by uuid not null references auth.users (id),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  adviser_summary text not null check (char_length(trim(adviser_summary)) between 1 and 8000),
  medication_decision text not null check (
    medication_decision in ('prescribed', 'not_needed', 'more_information_required')
  ),
  medication_details jsonb not null default '[]'::jsonb check (jsonb_typeof(medication_details) = 'array'),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_id, version),
  constraint report_approval_consistency check (
    (status = 'draft' and approved_by is null and approved_at is null)
    or (status = 'approved' and approved_by is not null and approved_at is not null)
  ),
  constraint medication_details_match_decision check (
    (medication_decision = 'prescribed' and jsonb_array_length(medication_details) > 0)
    or (medication_decision <> 'prescribed' and jsonb_array_length(medication_details) = 0)
  )
);

create table if not exists public.case_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users (id) on delete cascade,
  case_id uuid not null references public.farmer_cases (id) on delete cascade,
  notification_type text not null check (notification_type in ('case_received', 'adviser_question', 'adviser_report_ready', 'case_resolved')),
  title text not null default 'Update on your crop support ticket',
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists farmer_cases_farmer_activity_idx on public.farmer_cases (farmer_id, last_activity_at desc);
create index if not exists farmer_cases_org_activity_idx on public.farmer_cases (organization_id, last_activity_at desc);
create index if not exists case_messages_case_created_idx on public.case_messages (case_id, created_at);
create index if not exists adviser_reports_case_version_idx on public.adviser_reports (case_id, version desc);
create index if not exists case_notifications_recipient_unread_idx on public.case_notifications (recipient_id, created_at desc) where read_at is null;

create or replace function private.is_platform_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins as a
    where a.user_id = (select auth.uid())
  );
$$;

create or replace function private.has_active_profile(p_type text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.account_profiles as p
    where p.user_id = (select auth.uid())
      and p.account_type = p_type
      and p.access_status = 'active'
  );
$$;

create or replace function private.is_active_org_member(p_org_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships as m
    join public.partner_organizations as o on o.id = m.organization_id
    join public.account_profiles as p on p.user_id = m.user_id
    where m.organization_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.is_active = true
      and p.account_type in ('adviser', 'organization')
      and p.access_status = 'active'
  );
$$;

create or replace function private.org_has_active_members(p_org_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships as m
    join public.account_profiles as p on p.user_id = m.user_id
    join public.partner_organizations as o on o.id = m.organization_id
    where m.organization_id = p_org_id
      and m.status = 'active'
      and p.account_type in ('adviser', 'organization')
      and p.access_status = 'active'
      and o.is_active = true
  );
$$;

create or replace function private.can_access_case(p_case_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.farmer_cases as c
    where c.id = p_case_id
      and (
        c.farmer_id = (select auth.uid())
        or private.is_active_org_member(c.organization_id)
      )
  );
$$;

create or replace function private.is_case_farmer(p_case_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.farmer_cases as c
    where c.id = p_case_id and c.farmer_id = (select auth.uid())
  );
$$;

create or replace function private.is_case_org_member(p_case_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.farmer_cases as c
    where c.id = p_case_id
      and private.is_active_org_member(c.organization_id)
  );
$$;

create or replace function private.can_access_case_path(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_case_id uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_case_id := split_part(p_name, '/', 1)::uuid;
  return private.can_access_case(v_case_id);
end;
$$;

create or replace function private.notify_case_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_case public.farmer_cases%rowtype;
  v_type text;
begin
  select * into v_case from public.farmer_cases where id = new.case_id;
  if not found then return new; end if;

  if new.sender_type = 'farmer' then
    v_type := 'adviser_question';
    insert into public.case_notifications (recipient_id, case_id, notification_type)
    select m.user_id, v_case.id, v_type
    from public.organization_memberships as m
    where m.organization_id = v_case.organization_id
      and m.status = 'active' and m.user_id <> new.author_id;
    update public.farmer_cases set status = 'needs_adviser', last_activity_at = now()
      where id = v_case.id;
  elsif new.sender_type = 'adviser' then
    v_type := 'adviser_question';
    insert into public.case_notifications (recipient_id, case_id, notification_type)
    values (v_case.farmer_id, v_case.id, v_type);
    update public.farmer_cases set status = 'needs_farmer', last_activity_at = now()
      where id = v_case.id;
  end if;
  return new;
end;
$$;

create or replace function private.notify_case_created()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.case_notifications (recipient_id, case_id, notification_type)
  select m.user_id, new.id, 'case_received'
  from public.organization_memberships as m
  where m.organization_id = new.organization_id and m.status = 'active';
  return new;
end;
$$;

create or replace function private.notify_adviser_report_approved()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_farmer_id uuid;
begin
  if old.status = 'draft' and new.status = 'approved' then
    select farmer_id into v_farmer_id from public.farmer_cases where id = new.case_id;
    insert into public.case_notifications (recipient_id, case_id, notification_type)
      values (v_farmer_id, new.case_id, 'adviser_report_ready');
    update public.farmer_cases set status = 'needs_farmer', last_activity_at = now()
      where id = new.case_id;
  end if;
  return new;
end;
$$;

create or replace function private.protect_farmer_case_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- The farmer's only direct case-row update is linking the PDF they consented to share.
  -- Nested updates from the trusted message/report notification triggers may change status.
  if (select auth.uid()) = old.farmer_id and pg_trigger_depth() = 1 then
    if (to_jsonb(new) - 'consented_pdf_path') <> (to_jsonb(old) - 'consented_pdf_path')
      or old.consented_pdf_path is not null
      or new.consented_pdf_path is distinct from (old.id::text || '/summary.pdf') then
      raise exception 'Farmers can only link their consented case PDF';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.notify_case_activity() from public, anon, authenticated;
revoke execute on function private.notify_case_created() from public, anon, authenticated;
revoke execute on function private.notify_adviser_report_approved() from public, anon, authenticated;
revoke execute on function private.protect_farmer_case_update() from public, anon, authenticated;

drop trigger if exists case_message_activity_notification on public.case_messages;
create trigger case_message_activity_notification after insert on public.case_messages
  for each row execute function private.notify_case_activity();
drop trigger if exists farmer_case_created_notification on public.farmer_cases;
create trigger farmer_case_created_notification after insert on public.farmer_cases
  for each row execute function private.notify_case_created();
drop trigger if exists approved_adviser_report_notification on public.adviser_reports;
create trigger approved_adviser_report_notification after update on public.adviser_reports
  for each row execute function private.notify_adviser_report_approved();
drop trigger if exists protect_farmer_case_update_trigger on public.farmer_cases;
create trigger protect_farmer_case_update_trigger before update on public.farmer_cases
  for each row execute function private.protect_farmer_case_update();

revoke execute on function private.is_platform_admin() from public, anon;
revoke execute on function private.has_active_profile(text) from public, anon;
revoke execute on function private.is_active_org_member(uuid) from public, anon;
revoke execute on function private.org_has_active_members(uuid) from public, anon;
revoke execute on function private.can_access_case(uuid) from public, anon;
revoke execute on function private.is_case_farmer(uuid) from public, anon;
revoke execute on function private.is_case_org_member(uuid) from public, anon;
revoke execute on function private.can_access_case_path(text) from public, anon;
grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.has_active_profile(text) to authenticated;
grant execute on function private.is_active_org_member(uuid) to authenticated;
grant execute on function private.org_has_active_members(uuid) to authenticated;
grant execute on function private.can_access_case(uuid) to authenticated;
grant execute on function private.is_case_farmer(uuid) to authenticated;
grant execute on function private.is_case_org_member(uuid) to authenticated;
grant execute on function private.can_access_case_path(text) to authenticated;

alter table public.platform_admins enable row level security;
alter table public.account_profiles enable row level security;
alter table public.partner_organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.farmer_cases enable row level security;
alter table public.case_messages enable row level security;
alter table public.adviser_reports enable row level security;
alter table public.case_notifications enable row level security;

revoke all on public.platform_admins, public.account_profiles, public.partner_organizations,
  public.organization_memberships, public.farmer_cases, public.case_messages,
  public.adviser_reports, public.case_notifications from anon;
grant select on public.platform_admins to authenticated;
grant select, insert on public.account_profiles to authenticated;
grant update (display_name, access_status, reviewed_by, reviewed_at) on public.account_profiles to authenticated;
grant select on public.partner_organizations to authenticated;
grant select on public.organization_memberships to authenticated;
grant select, insert, update (status, last_activity_at, resolved_at, consented_pdf_path) on public.farmer_cases to authenticated;
grant select, insert on public.case_messages to authenticated;
grant select, insert on public.adviser_reports to authenticated;
grant update (status, approved_by, approved_at) on public.adviser_reports to authenticated;
grant select, update (read_at) on public.case_notifications to authenticated;

drop policy if exists platform_admins_select_self on public.platform_admins;
create policy platform_admins_select_self on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists account_profiles_select_self_admin on public.account_profiles;
create policy account_profiles_select_self_admin on public.account_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));
drop policy if exists account_profiles_insert_self on public.account_profiles;
create policy account_profiles_insert_self on public.account_profiles for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and lower(email) = lower((select auth.jwt() ->> 'email'))
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'true') = 'false'
    and (
      (account_type = 'farmer' and access_status = 'active' and requested_organization is null)
      or (account_type in ('adviser', 'organization') and access_status = 'pending_review'
        and requested_organization is not null and reviewed_by is null and reviewed_at is null)
    )
  );
drop policy if exists account_profiles_update_name_self on public.account_profiles;
create policy account_profiles_update_name_self on public.account_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists account_profiles_admin_review on public.account_profiles;
create policy account_profiles_admin_review on public.account_profiles for update to authenticated
  using ((select private.is_platform_admin()) and access_status = 'pending_review')
  with check (
    (select private.is_platform_admin())
    and access_status in ('active', 'rejected')
    and reviewed_by = (select auth.uid())
    and reviewed_at is not null
  );

drop policy if exists partner_organizations_select_active on public.partner_organizations;
create policy partner_organizations_select_active on public.partner_organizations for select to authenticated
  using ((is_active and (select private.org_has_active_members(id))) or (select private.is_platform_admin()));
drop policy if exists partner_organizations_admin_insert on public.partner_organizations;
create policy partner_organizations_admin_insert on public.partner_organizations for insert to authenticated
  with check ((select private.is_platform_admin()) and created_by = (select auth.uid()));
drop policy if exists partner_organizations_admin_update on public.partner_organizations;
create policy partner_organizations_admin_update on public.partner_organizations for update to authenticated
  using ((select private.is_platform_admin())) with check ((select private.is_platform_admin()));
drop policy if exists partner_organizations_admin_delete on public.partner_organizations;
create policy partner_organizations_admin_delete on public.partner_organizations for delete to authenticated
  using ((select private.is_platform_admin()));
grant insert, update, delete on public.partner_organizations to authenticated;

drop policy if exists organization_memberships_select_self_admin on public.organization_memberships;
create policy organization_memberships_select_self_admin on public.organization_memberships for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));
drop policy if exists organization_memberships_admin_insert on public.organization_memberships;
create policy organization_memberships_admin_insert on public.organization_memberships for insert to authenticated
  with check ((select private.is_platform_admin()) and status = 'active' and reviewed_by = (select auth.uid()) and reviewed_at is not null);
drop policy if exists organization_memberships_admin_update on public.organization_memberships;
create policy organization_memberships_admin_update on public.organization_memberships for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()) and reviewed_by = (select auth.uid()) and reviewed_at is not null);
grant insert, update on public.organization_memberships to authenticated;

drop policy if exists farmer_cases_select_participant on public.farmer_cases;
create policy farmer_cases_select_participant on public.farmer_cases for select to authenticated
  using ((select private.can_access_case(id)));
drop policy if exists farmer_cases_insert_farmer_consent on public.farmer_cases;
create policy farmer_cases_insert_farmer_consent on public.farmer_cases for insert to authenticated
  with check (
    farmer_id = (select auth.uid())
    and (select private.has_active_profile('farmer'))
    and farmer_email = lower((select auth.jwt() ->> 'email'))
    and exists (select 1 from public.account_profiles p where p.user_id = farmer_id and p.display_name = farmer_name)
    and share_consent_at is not null
    and exists (select 1 from public.partner_organizations o where o.id = organization_id and o.is_active)
    and (select private.org_has_active_members(organization_id))
  );
drop policy if exists farmer_cases_update_participant on public.farmer_cases;
create policy farmer_cases_update_participant on public.farmer_cases for update to authenticated
  using ((select private.is_case_org_member(id)))
  with check ((select private.is_case_org_member(id)));
drop policy if exists farmer_cases_add_consented_pdf on public.farmer_cases;
create policy farmer_cases_add_consented_pdf on public.farmer_cases for update to authenticated
  using (farmer_id = (select auth.uid()) and consented_pdf_path is null)
  with check (
    farmer_id = (select auth.uid())
    and consented_pdf_path = id::text || '/summary.pdf'
  );

drop policy if exists case_messages_select_participant on public.case_messages;
create policy case_messages_select_participant on public.case_messages for select to authenticated
  using ((select private.can_access_case(case_id)));
drop policy if exists case_messages_insert_farmer on public.case_messages;
create policy case_messages_insert_farmer on public.case_messages for insert to authenticated
  with check (author_id = (select auth.uid()) and sender_type = 'farmer' and (select private.is_case_farmer(case_id)));
drop policy if exists case_messages_insert_adviser on public.case_messages;
create policy case_messages_insert_adviser on public.case_messages for insert to authenticated
  with check (author_id = (select auth.uid()) and sender_type = 'adviser' and (select private.is_case_org_member(case_id)));

drop policy if exists adviser_reports_select_participant on public.adviser_reports;
create policy adviser_reports_select_participant on public.adviser_reports for select to authenticated
  using (
    (select private.can_access_case(case_id))
    and (status = 'approved' or created_by = (select auth.uid()) or (select private.is_platform_admin()))
  );
drop policy if exists adviser_reports_insert_draft on public.adviser_reports;
create policy adviser_reports_insert_draft on public.adviser_reports for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and status = 'draft' and approved_by is null and approved_at is null
    and (select private.is_case_org_member(case_id))
  );
drop policy if exists adviser_reports_approve_draft on public.adviser_reports;
create policy adviser_reports_approve_draft on public.adviser_reports for update to authenticated
  using (status = 'draft' and (select private.is_case_org_member(case_id)))
  with check (status = 'approved' and approved_by = (select auth.uid()) and approved_at is not null
    and (select private.is_case_org_member(case_id)));

drop policy if exists case_notifications_select_own on public.case_notifications;
create policy case_notifications_select_own on public.case_notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and (select private.can_access_case(case_id)));
drop policy if exists case_notifications_mark_read_own on public.case_notifications;
create policy case_notifications_mark_read_own on public.case_notifications for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('case-pdfs', 'case-pdfs', false, 8388608, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 8388608, allowed_mime_types = array['application/pdf'];

drop policy if exists case_pdfs_upload_farmer on storage.objects;
create policy case_pdfs_upload_farmer on storage.objects for insert to authenticated
  with check (
    bucket_id = 'case-pdfs'
    and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/summary\.pdf$'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (select private.is_case_farmer(((storage.foldername(name))[1])::uuid))
  );
drop policy if exists case_pdfs_read_participant on storage.objects;
create policy case_pdfs_read_participant on storage.objects for select to authenticated
  using (
    bucket_id = 'case-pdfs'
    and (select private.can_access_case_path(name))
  );

-- Create a trusted admin after an Auth user has been invited and confirmed:
-- insert into public.platform_admins (user_id)
-- select id from auth.users
-- where lower(email) = lower('YOUR_ADMIN_EMAIL') and email_confirmed_at is not null;
