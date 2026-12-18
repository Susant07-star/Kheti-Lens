-- Persist bounded voice transcripts and session metadata per case.
-- Apply after 005_adviser_draft_editing.sql. Audio and ephemeral Gemini tokens are never stored.

create table if not exists public.case_voice_sessions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.farmer_cases (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('farmer_follow_up', 'adviser_scribe')),
  model_used text check (model_used is null or char_length(model_used) <= 80),
  prompt_version text check (prompt_version is null or char_length(prompt_version) <= 80),
  context_snapshot text not null default '' check (char_length(context_snapshot) <= 8_000),
  transcript jsonb not null default '[]'::jsonb check (jsonb_typeof(transcript) = 'array'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint voice_session_end_after_start check (ended_at is null or ended_at >= started_at)
);

create index if not exists case_voice_sessions_case_started_idx
  on public.case_voice_sessions (case_id, started_at desc);

alter table public.case_voice_sessions enable row level security;
revoke all on public.case_voice_sessions from anon;
grant select on public.case_voice_sessions to authenticated;
grant insert (case_id, user_id, mode) on public.case_voice_sessions to authenticated;
grant update (transcript, model_used, prompt_version, context_snapshot, metadata, ended_at) on public.case_voice_sessions to authenticated;

drop policy if exists case_voice_sessions_select_participant on public.case_voice_sessions;
create policy case_voice_sessions_select_participant
  on public.case_voice_sessions for select to authenticated
  using (
    (mode = 'farmer_follow_up' and (select private.is_case_farmer(case_id)))
    or (mode = 'adviser_scribe' and (select private.is_case_org_member(case_id)))
  );

drop policy if exists case_voice_sessions_insert_owner on public.case_voice_sessions;
create policy case_voice_sessions_insert_owner
  on public.case_voice_sessions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      (mode = 'farmer_follow_up' and (select private.is_case_farmer(case_id)))
      or (mode = 'adviser_scribe' and (select private.is_case_org_member(case_id)))
    )
  );

drop policy if exists case_voice_sessions_update_open_owner on public.case_voice_sessions;
create policy case_voice_sessions_update_open_owner
  on public.case_voice_sessions for update to authenticated
  using (
    user_id = (select auth.uid()) and ended_at is null
    and (
      (mode = 'farmer_follow_up' and (select private.is_case_farmer(case_id)))
      or (mode = 'adviser_scribe' and (select private.is_case_org_member(case_id)))
    )
  )
  with check (
    user_id = (select auth.uid())
    and (ended_at is null or ended_at >= started_at)
    and (
      (mode = 'farmer_follow_up' and (select private.is_case_farmer(case_id)))
      or (mode = 'adviser_scribe' and (select private.is_case_org_member(case_id)))
    )
  );
