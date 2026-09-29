-- ============================================================================
-- 0038_role_based_reply_approval.sql — approval follows the portal role
-- ============================================================================
-- send_requires_approval was an older per-profile preference. It produced the
-- wrong behaviour: a lead, manager or owner could be forced to request approval
-- merely because of the Upwork profile selected for a chat.
--
-- Keep the column for backwards-compatible views, but make it permanently false.
-- The application now requires approval only when app_users.role=team_member.

update public.upwork_profiles
set send_requires_approval = false
where send_requires_approval;

alter table public.upwork_profiles
  alter column send_requires_approval set default false;

alter table public.upwork_profiles
  drop constraint if exists upwork_profiles_role_based_approval;

alter table public.upwork_profiles
  add constraint upwork_profiles_role_based_approval
  check (send_requires_approval = false);

comment on column public.upwork_profiles.send_requires_approval is
  'Deprecated compatibility field, fixed to false. Reply approval is role-based: only team_member requires review.';
