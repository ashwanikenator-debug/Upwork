-- Portal-owned planning data persists independently of the short-lived Upwork mirror.
create table if not exists public.team_workload_settings (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  lead_id uuid references public.app_users(id) on delete set null,
  weekly_capacity numeric(6,2) check (weekly_capacity between 0 and 168),
  updated_by uuid references public.app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (lead_id is null or lead_id <> user_id)
);

create table if not exists public.project_workload_plans (
  contract_id text not null,
  user_id uuid not null references public.app_users(id) on delete cascade,
  weekly_hours numeric(6,2) check (weekly_hours between 0 and 168),
  due_on date,
  priority text not null default 'normal' check (priority in ('normal', 'high', 'urgent')),
  blocker text not null default '',
  updated_by uuid references public.app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (contract_id, user_id)
);

alter table public.team_workload_settings enable row level security;
alter table public.project_workload_plans enable row level security;
drop policy if exists workload_settings_read on public.team_workload_settings;
create policy workload_settings_read on public.team_workload_settings
  for select to authenticated using (public.is_staff());
drop policy if exists workload_plans_read on public.project_workload_plans;
create policy workload_plans_read on public.project_workload_plans
  for select to authenticated using (public.is_staff());
-- Writes go through validated, audited server actions.
grant select on public.team_workload_settings, public.project_workload_plans to authenticated;
grant all on public.team_workload_settings, public.project_workload_plans to service_role;
