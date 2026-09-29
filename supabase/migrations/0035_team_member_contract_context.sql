-- ============================================================================
-- 0035_team_member_contract_context.sql
-- Thread-only team members, lead-approved replies, and scoped contract context.
-- ============================================================================

do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'app_role' and e.enumlabel = 'team_member'
  ) then
    alter type public.app_role add value 'team_member' after 'team_lead';
  end if;
end$$;

-- Compare role names as text so this migration remains valid when a migration
-- runner wraps the whole file in one transaction after ALTER TYPE ADD VALUE.
create or replace function public.inbox_scope()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case public.app_user_role()::text
    when 'owner'       then 'all'
    when 'manager'     then 'all'
    when 'team_lead'   then 'assigned'
    when 'team_member' then 'assigned'
    when 'bidder'      then 'assigned_or_unassigned'
    else 'none'
  end;
$$;

comment on function public.inbox_scope is
  'Team members and team leads see only individually assigned or explicitly granted rooms.';

-- A team member must never inherit all of Ajay/Pooja/etc. through a profile
-- grant. Enforce this in the database as well as in the profile-management UI.
create or replace function public.reject_team_member_profile_grant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.app_users u
    where u.id = new.user_id and u.role::text = 'team_member'
  ) then
    raise exception 'Team members may receive individual conversation access only';
  end if;
  return new;
end;
$$;

drop trigger if exists profile_grants_reject_team_member on public.profile_grants;
create trigger profile_grants_reject_team_member
  before insert or update on public.profile_grants
  for each row execute function public.reject_team_member_profile_grant();

-- Changing an existing profile holder to Team member must narrow access in the
-- same transaction; otherwise an old grant would silently defeat the new role.
create or replace function public.narrow_team_member_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role::text = 'team_member' and old.role::text <> 'team_member' then
    delete from public.profile_grants where user_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists app_users_narrow_team_member on public.app_users;
create trigger app_users_narrow_team_member
  after update of role on public.app_users
  for each row execute function public.narrow_team_member_access();

-- Defensive cleanup for databases where the role was introduced manually.
delete from public.profile_grants pg
using public.app_users u
where u.id = pg.user_id and u.role::text = 'team_member';

-- Contract details used in the conversation header and context panel.
alter table public.up_contracts add column if not exists contract_kind text;
alter table public.up_contracts add column if not exists weekly_hours_limit numeric(8,2);
alter table public.up_contracts add column if not exists weekly_charge_amount numeric(12,2);

create table if not exists public.sync_refresh_state (
  dataset text not null,
  org_uid text not null,
  fetched_at timestamptz not null default now(),
  primary key (dataset, org_uid)
);

alter table public.sync_refresh_state enable row level security;
grant all on public.sync_refresh_state to service_role;
revoke all on public.sync_refresh_state from anon, authenticated;

-- Expose one contract only through a room the current member can already see.
-- Team members therefore get the useful work terms without gaining access to
-- the agency-wide contracts table.
drop view if exists public.v_room_contracts;
create view public.v_room_contracts as
  select
    r.room_id,
    c.contract_id,
    c.title,
    c.client_name,
    c.status,
    c.contract_type,
    c.contract_kind,
    c.hourly_rate,
    c.weekly_hours_limit,
    c.weekly_charge_amount,
    c.currency
  from public.up_rooms r
  join public.up_contracts c on c.contract_id = r.contract_id
  where r.room_id in (select public.visible_room_ids());

grant select on public.v_room_contracts to authenticated, anon;

-- Managers retain the complete audit trail for the new role. Leads keep the
-- narrower queue and per-conversation context rather than seeing every member's
-- activity across the agency.
create or replace function public.can_see_activity_of(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_actor = auth.uid() then true
    when public.app_user_role()::text = 'owner' then true
    when public.app_user_role()::text = 'manager' then
      p_actor is null
      or exists (
        select 1 from public.app_users a
        where a.id = p_actor
          and a.role::text in ('team_lead', 'team_member', 'bidder', 'manager')
      )
    else false
  end;
$$;

comment on function public.can_see_activity_of is
  'Owner sees all; manager sees managers and below (including team members); everyone else sees their own activity.';
