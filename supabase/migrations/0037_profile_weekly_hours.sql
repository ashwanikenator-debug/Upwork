-- ============================================================================
-- 0037_profile_weekly_hours.sql
-- Completed-week actual hours by profile, kept separately from theoretical
-- contract limits so the dashboard never presents capacity as utilization.
-- ============================================================================

create table if not exists public.up_profile_weekly_hours_days (
  profile_id uuid not null references public.upwork_profiles(id) on delete cascade,
  work_date date not null,
  week_start date not null,
  hours_worked numeric(8,2),
  report_rows integer not null default 0,
  source_total_count integer not null default 0,
  is_complete boolean not null default false,
  fetched_at timestamptz not null default now(),
  primary key (profile_id, work_date),
  constraint weekly_hours_work_date_check
    check (work_date between week_start and week_start + 6),
  constraint weekly_hours_nonnegative_check
    check (hours_worked is null or hours_worked >= 0),
  constraint weekly_hours_incomplete_is_null_check
    check (is_complete or hours_worked is null)
);

create index if not exists up_profile_weekly_hours_days_week_idx
  on public.up_profile_weekly_hours_days (week_start, fetched_at);

alter table public.up_profile_weekly_hours_days enable row level security;
grant all on public.up_profile_weekly_hours_days to service_role;
revoke all on public.up_profile_weekly_hours_days from anon, authenticated;

drop view if exists public.v_profile_contract_capacity;

create view public.v_profile_contract_capacity as
  with contract_capacity as (
    select
      p.id as profile_id,
      p.label as profile_label,
      count(c.contract_id) filter (
        where upper(c.status) = 'ACTIVE'
      ) as active_contracts,
      count(c.contract_id) filter (
        where upper(c.status) = 'PAUSED'
      ) as paused_contracts,
      count(c.contract_id) filter (
        where upper(c.status) = 'ACTIVE'
          and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
      ) as active_hourly_contracts,
      count(c.weekly_hours_limit) filter (
        where upper(c.status) = 'ACTIVE'
          and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
      ) as hourly_contracts_with_limit,
      coalesce(sum(c.weekly_hours_limit) filter (
        where upper(c.status) = 'ACTIVE'
          and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
      ), 0)::numeric as weekly_hours_available
    from public.upwork_profiles p
    left join public.up_contracts c
      on c.org_uid = p.org_uid
     and (
       public.is_staff()
       or exists (
         select 1
         from public.room_profiles rp
         join public.up_rooms r
           on r.room_id = rp.room_id
          and r.contract_id = c.contract_id
         where rp.profile_id = p.id
           and public.can_see_target('room', rp.room_id)
       )
     )
    where p.revoked_at is null
      and p.id in (select public.visible_profile_ids())
    group by p.id, p.label
  ), last_week as (
    select
      d.profile_id,
      d.week_start,
      count(*) as days_synced,
      bool_and(d.is_complete) and count(*) = 7 as is_complete,
      case
        when bool_and(d.is_complete) and count(*) = 7
          then sum(d.hours_worked)::numeric
        else null
      end as hours_worked,
      max(d.fetched_at) as fetched_at
    from public.up_profile_weekly_hours_days d
    where d.week_start =
      (date_trunc('week', now() at time zone 'Asia/Kolkata')::date - 7)
    group by d.profile_id, d.week_start
  )
  select
    c.*,
    case when public.is_staff() then w.week_start else null end as last_week_start,
    case when public.is_staff() then coalesce(w.days_synced, 0)::integer else 0 end
      as last_week_days_synced,
    case when public.is_staff() then coalesce(w.is_complete, false) else false end
      as last_week_complete,
    case when public.is_staff() then w.hours_worked else null end as last_week_hours,
    case when public.is_staff() then w.fetched_at else null end as last_week_fetched_at
  from contract_capacity c
  left join last_week w on w.profile_id = c.profile_id;

comment on table public.up_profile_weekly_hours_days is
  'Short-lived aggregate of Upwork time reports, one completed-week day per profile. Incomplete API pages never expose a misleading hours total.';

comment on view public.v_profile_contract_capacity is
  'Visible per-profile contract limits plus the previous completed week actual hours. Staff see the full org; other roles remain thread-scoped.';

grant select on public.v_profile_contract_capacity to authenticated, anon;

-- Time totals are still derived from an Upwork response, so they obey the same
-- strict cache TTL as the rest of the mirror. Re-declare the complete sweeper;
-- migrations are replayable and the newest definition must retain every table.
create or replace function public.expire_upwork_mirror(p_max_age interval default '24 hours')
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  cutoff timestamptz := now() - p_max_age;
  n bigint;
begin
  delete from public.up_messages where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_messages'; deleted := n; return next;

  delete from public.up_rooms where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_rooms'; deleted := n; return next;

  delete from public.up_jobs where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_jobs'; deleted := n; return next;

  delete from public.up_proposals where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_proposals'; deleted := n; return next;

  delete from public.up_milestones where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_milestones'; deleted := n; return next;

  delete from public.up_contracts where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_contracts'; deleted := n; return next;

  delete from public.up_profile_weekly_hours_days where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_profile_weekly_hours_days'; deleted := n; return next;
end;
$$;
