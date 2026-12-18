-- Let an adviser edit only their own private report draft before approval.
-- Apply after 003_partner_case_loop.sql (and 004_demo_partner_directory.sql if using demo mode).

grant update (adviser_summary, medication_decision, medication_details)
  on public.adviser_reports to authenticated;

drop policy if exists adviser_reports_edit_own_draft on public.adviser_reports;
create policy adviser_reports_edit_own_draft
  on public.adviser_reports for update to authenticated
  using (
    status = 'draft'
    and created_by = (select auth.uid())
    and (select private.is_case_org_member(case_id))
  )
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and (select private.is_case_org_member(case_id))
  );

drop policy if exists adviser_reports_approve_draft on public.adviser_reports;
create policy adviser_reports_approve_draft
  on public.adviser_reports for update to authenticated
  using (
    status = 'draft'
    and created_by = (select auth.uid())
    and (select private.is_case_org_member(case_id))
  )
  with check (
    status = 'approved'
    and created_by = (select auth.uid())
    and approved_by = (select auth.uid())
    and approved_at is not null
    and (select private.is_case_org_member(case_id))
  );
