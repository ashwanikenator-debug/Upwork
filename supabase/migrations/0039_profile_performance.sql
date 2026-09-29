-- ============================================================================
-- 0039_profile_performance.sql — durable, normalized profile health history
-- ============================================================================
-- Raw Upwork responses remain in the short-lived mirror. This table keeps only
-- small daily facts needed to answer "what changed since last month?". JSS,
-- public rating and lifetime hours can also be entered by staff when the API
-- does not expose them.

create table if not exists public.profile_performance_snapshots (
  id                         bigserial primary key,
  profile_id                 uuid not null references public.upwork_profiles(id) on delete cascade,
  captured_on                date not null,
  jss                        smallint check (jss between 0 and 100),
  public_rating              numeric(3,2) check (public_rating between 0 and 5),
  public_review_count        integer check (public_review_count >= 0),
  lifetime_hours             numeric(12,2) check (lifetime_hours >= 0),
  talent_badge               text,
  total_earnings_label       text,
  total_feedback             integer check (total_feedback >= 0),
  total_fixed_jobs           integer check (total_fixed_jobs >= 0),
  total_hourly_jobs          integer check (total_hourly_jobs >= 0),
  total_jobs                 integer check (total_jobs >= 0),
  active_hourly_contracts    integer check (active_hourly_contracts >= 0),
  committed_hours_per_week   numeric(10,2) check (committed_hours_per_week >= 0),
  availability_label         text,
  captured_by                uuid references public.app_users(id) on delete set null,
  api_refreshed_at           timestamptz,
  manual_updated_at          timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  unique (profile_id, captured_on)
);

create index if not exists profile_performance_history_idx
  on public.profile_performance_snapshots (profile_id, captured_on desc);

drop trigger if exists profile_performance_snapshots_touch
  on public.profile_performance_snapshots;
create trigger profile_performance_snapshots_touch
  before update on public.profile_performance_snapshots
  for each row execute function public.touch_updated_at();

create table if not exists public.profile_feedback_entries (
  id             bigserial primary key,
  profile_id     uuid not null references public.upwork_profiles(id) on delete cascade,
  client_name    text,
  contract_title text not null,
  rating         numeric(2,1) not null check (rating between 1 and 5),
  feedback_text  text,
  ended_on       date,
  recorded_by    uuid references public.app_users(id) on delete set null,
  created_at     timestamptz not null default now()
);

create index if not exists profile_feedback_recent_idx
  on public.profile_feedback_entries (profile_id, ended_on desc nulls last, created_at desc);

comment on table public.profile_performance_snapshots is
  'Daily normalized profile-health facts for month-over-month comparison. Contains no raw Upwork payload.';
comment on table public.profile_feedback_entries is
  'Staff-recorded public contract feedback used for the latest-five reputation view.';

alter table public.profile_performance_snapshots enable row level security;
alter table public.profile_feedback_entries enable row level security;

drop policy if exists profile_performance_staff_select on public.profile_performance_snapshots;
create policy profile_performance_staff_select on public.profile_performance_snapshots
  for select to authenticated using (public.is_staff());
drop policy if exists profile_performance_staff_insert on public.profile_performance_snapshots;
create policy profile_performance_staff_insert on public.profile_performance_snapshots
  for insert to authenticated with check (public.is_staff());
drop policy if exists profile_performance_staff_update on public.profile_performance_snapshots;
create policy profile_performance_staff_update on public.profile_performance_snapshots
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists profile_feedback_staff_select on public.profile_feedback_entries;
create policy profile_feedback_staff_select on public.profile_feedback_entries
  for select to authenticated using (public.is_staff());
drop policy if exists profile_feedback_staff_insert on public.profile_feedback_entries;
create policy profile_feedback_staff_insert on public.profile_feedback_entries
  for insert to authenticated with check (public.is_staff());

grant select, insert, update on public.profile_performance_snapshots to authenticated;
grant select, insert on public.profile_feedback_entries to authenticated;
grant all on public.profile_performance_snapshots, public.profile_feedback_entries to service_role;
grant usage, select on sequence public.profile_performance_snapshots_id_seq to authenticated, service_role;
grant usage, select on sequence public.profile_feedback_entries_id_seq to authenticated, service_role;
