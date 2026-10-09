begin;
-- Operational retry metadata only, never Upwork report content.
create table if not exists public.billing_sync_attempts (
  profile_id uuid not null references public.upwork_profiles(id) on delete cascade,
  work_date date not null,
  attempted_at timestamptz not null default now(),
  outcome text not null check(outcome in ('complete','incomplete','error')),
  primary key(profile_id,work_date)
);
alter table public.billing_sync_attempts enable row level security;
revoke all on public.billing_sync_attempts from public,anon,authenticated;
grant all on public.billing_sync_attempts to service_role;
commit;
