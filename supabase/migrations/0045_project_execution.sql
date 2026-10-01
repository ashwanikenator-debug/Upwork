-- Portal-owned execution decisions and status-transition bookkeeping, not an Upwork response cache.
create table if not exists public.project_execution (
  contract_id text primary key,
  lead_id uuid references public.app_users(id) on delete set null,
  last_status text not null,
  activation_version integer not null default 1,
  confirmed_version integer,
  confirmed_by uuid references public.app_users(id) on delete set null,
  confirmed_at timestamptz,
  worker_id uuid references public.app_users(id) on delete set null,
  weekly_hours numeric(6,2) check(weekly_hours between 0 and 50),
  instructions text not null default ''
);
create table if not exists public.portal_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  contract_id text not null,
  activation_version integer not null,
  kind text not null check(kind in ('activated','review_required','plan_confirmed')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique(user_id,contract_id,activation_version,kind)
);
alter table public.project_execution enable row level security;
alter table public.portal_notifications enable row level security;
drop policy if exists execution_staff_read on public.project_execution;
create policy execution_staff_read on public.project_execution for select to authenticated using(public.is_staff());
drop policy if exists notifications_self_read on public.portal_notifications;
create policy notifications_self_read on public.portal_notifications for select to authenticated
  using(user_id=auth.uid() and public.app_user_role() is not null);
grant select on public.project_execution,public.portal_notifications to authenticated;
grant all on public.project_execution,public.portal_notifications to service_role;

-- INVOKER helpers cannot bypass the caller's existing row permissions.
create or replace function public.execution_worker(p_contract text) returns uuid language sql stable security invoker set search_path=public as $$
  select coalesce((select assigned_to from public.project_assignments where contract_id=p_contract),
    (select (array_agg(distinct a.assigned_to))[1] from public.assignments a join public.up_rooms r on r.room_id=a.target_id
      where a.target_type='room' and r.contract_id=p_contract having count(distinct a.assigned_to)=1));
$$;
create or replace function public.execution_lead(p_contract text) returns uuid language sql stable security invoker set search_path=public as $$
  select coalesce((select lead_id from public.project_execution where contract_id=p_contract),
    (select case when u.role='team_lead' then u.id else s.lead_id end from public.app_users u
      left join public.team_workload_settings s on s.user_id=u.id where u.id=public.execution_worker(p_contract)));
$$;

-- Seed current contracts quietly; subsequent NEW active contracts and paused->active transitions alert once.
insert into public.project_execution(contract_id,last_status)
  select contract_id,upper(status) from public.up_contracts where status is not null on conflict do nothing;
create or replace function public.track_execution_status() returns trigger language plpgsql security definer set search_path=public as $$
declare prior text; version integer; worker uuid; lead uuid;
begin
  if new.status is null then return new; end if;
  insert into public.project_execution(contract_id,last_status,activation_version)
    values(new.contract_id,'UNKNOWN',0) on conflict do nothing;
  select last_status,activation_version into prior,version from public.project_execution where contract_id=new.contract_id for update;
  if prior=upper(new.status) then return new; end if;
  if upper(new.status)='ACTIVE' then version:=version+1; end if;
  update public.project_execution set last_status=upper(new.status),activation_version=version where contract_id=new.contract_id;
  if upper(new.status)='ACTIVE' then
    worker:=public.execution_worker(new.contract_id); lead:=public.execution_lead(new.contract_id);
    insert into public.portal_notifications(user_id,contract_id,activation_version,kind)
      select id,new.contract_id,version,'activated' from public.app_users
      where is_active and (role in ('owner','manager') or (role in ('team_lead','team_member') and id in (worker,lead))) on conflict do nothing;
    insert into public.activity_log(action,target_type,target_id,payload,succeeded)
      values('project.activated','contract',new.contract_id,jsonb_build_object('previousStatus',prior,'version',version),true);
  end if;
  return new;
end;
$$;
drop trigger if exists contracts_execution_status on public.up_contracts;
create trigger contracts_execution_status after insert or update of status on public.up_contracts
  for each row execute function public.track_execution_status();

-- A changed assignee must be reviewed again; no previous worker's approval follows a transfer.
create or replace function public.reset_execution_on_assignment() returns trigger language plpgsql security definer set search_path=public as $$
declare worker uuid; lead uuid; key text;
begin
  if tg_op='UPDATE' and new.assigned_to is not distinct from old.assigned_to then return new; end if;
  if tg_op='DELETE' then key:=old.contract_id; else key:=new.contract_id; worker:=new.assigned_to; end if;
  select case when u.role='team_lead' then u.id when u.role='team_member' then s.lead_id end into lead
    from public.app_users u left join public.team_workload_settings s on s.user_id=u.id where u.id=worker;
  update public.project_execution set lead_id=lead,confirmed_version=null,confirmed_by=null,confirmed_at=null,worker_id=null
    where contract_id=key;
  if tg_op='DELETE' then return old; end if; return new;
end;
$$;
drop trigger if exists assignments_execution_review on public.project_assignments;
create trigger assignments_execution_review after insert or update of assigned_to or delete on public.project_assignments
  for each row execute function public.reset_execution_on_assignment();

create or replace function public.execution_confirmed_hours(p_worker uuid,p_except text default '') returns numeric language sql stable security invoker set search_path=public as $$
  select coalesce(sum(e.weekly_hours),0) from public.project_execution e
    where e.worker_id=p_worker and e.contract_id<>p_except and e.last_status='ACTIVE'
      and e.confirmed_version=e.activation_version and e.confirmed_by is not null
      and public.execution_worker(e.contract_id)=p_worker;
$$;

create or replace function public.save_execution_capacity(p_user uuid,p_capacity numeric,p_actor uuid) returns void language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('postgres','service_role') or not exists(select 1 from public.app_users where id=p_actor and is_active and role in ('owner','manager')) then
    raise exception 'Only owners and managers can change capacity' using errcode='42501'; end if;
  if p_capacity is null or p_capacity<0 or p_capacity>50 then raise exception 'Capacity must be between 0 and 50 hours'; end if;
  if not exists(select 1 from public.app_users where id=p_user and role='team_member' and is_active) then raise exception 'Choose an active team member'; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacity:'||p_user::text,0));
  if public.execution_confirmed_hours(p_user)>p_capacity then raise exception 'Confirmed work exceeds this capacity. Reduce the project plans first'; end if;
  insert into public.team_workload_settings(user_id,weekly_capacity,updated_by) values(p_user,p_capacity,p_actor)
    on conflict(user_id) do update set weekly_capacity=excluded.weekly_capacity,updated_by=excluded.updated_by,updated_at=now();
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor,'workload.member_updated','user',p_user::text,jsonb_build_object('capacity',p_capacity),true);
end;
$$;

create or replace function public.set_execution_lead(p_contract text,p_lead uuid,p_actor uuid) returns void language plpgsql security invoker set search_path=public as $$
declare version integer;
begin
  if current_user not in ('postgres','service_role') or not exists(select 1 from public.app_users where id=p_actor and is_active and role in ('owner','manager')) then
    raise exception 'Only owners and managers can route a project to a team lead' using errcode='42501'; end if;
  if not exists(select 1 from public.app_users where id=p_lead and is_active and role='team_lead') then raise exception 'Choose an active team lead'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_contract,0));
  if not exists(select 1 from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE') then raise exception 'Refresh this active contract first'; end if;
  update public.project_execution set lead_id=p_lead,confirmed_version=null,confirmed_by=null,confirmed_at=null
    where contract_id=p_contract returning activation_version into version;
  if not found then raise exception 'Project status is not synced yet'; end if;
  insert into public.portal_notifications(user_id,contract_id,activation_version,kind) values(p_lead,p_contract,version,'review_required')
    on conflict(user_id,contract_id,activation_version,kind) do update set read_at=null,created_at=now();
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor,'project.lead_selected','contract',p_contract,jsonb_build_object('leadId',p_lead),true);
end;
$$;

create or replace function public.assign_project(p_contract_id text, p_assigned_to uuid, p_actor_id uuid)
returns integer language plpgsql security invoker set search_path = public as $$
declare old_owner uuid; linked integer; project_title text; previous_chats jsonb;
begin
  if current_user not in ('postgres', 'service_role') then
    raise exception 'Use the project assignment action' using errcode='42501';
  end if;
  if not exists (select 1 from public.app_users where id=p_actor_id and is_active and role in ('owner','manager'))
    and not exists(select 1 from public.app_users actor join public.team_workload_settings member_setting on member_setting.lead_id=actor.id
      join public.app_users member on member.id=member_setting.user_id and member.role='team_member' and member.is_active
      where actor.id=p_actor_id and actor.role='team_lead' and actor.is_active and member.id=p_assigned_to
        and public.execution_lead(p_contract_id)=p_actor_id) then
    raise exception 'Only owners and managers can assign projects' using errcode='42501';
  end if;
  -- Serializes assignments even before an ownership row exists.
  perform pg_advisory_xact_lock(hashtextextended(p_contract_id, 0));
  select title into project_title from public.up_contracts
    where contract_id=p_contract_id and upper(status) in ('ACTIVE','PAUSED') for update;
  if not found then raise exception 'Refresh: this active or paused contract is not available'; end if;
  if p_assigned_to is not null and not exists (select 1 from public.app_users where id=p_assigned_to and is_active) then
    raise exception 'Choose an active member';
  end if;
  select assigned_to into old_owner from public.project_assignments where contract_id=p_contract_id;
  select coalesce(jsonb_agg(jsonb_build_object('roomId',target_id,'assignedTo',assigned_to)), '[]'::jsonb)
    into previous_chats from public.assignments where target_type='room' and
    (project_contract_id=p_contract_id or target_id in (select room_id from public.up_rooms where contract_id=p_contract_id));
  if p_assigned_to is null then
    delete from public.project_assignments where contract_id=p_contract_id;
    delete from public.assignments where target_type='room' and
      (project_contract_id=p_contract_id or target_id in (select room_id from public.up_rooms where contract_id=p_contract_id));
  else
    insert into public.project_assignments(contract_id,assigned_to,assigned_by)
    values(p_contract_id,p_assigned_to,p_actor_id)
    on conflict(contract_id) do update set assigned_to=excluded.assigned_to, assigned_by=excluded.assigned_by, updated_at=now();
    -- Include managed chats temporarily missing from the mirror.
    update public.assignments set assigned_to=p_assigned_to,assigned_by=p_actor_id
      where target_type='room' and project_contract_id=p_contract_id;
    insert into public.assignments(target_type,target_id,assigned_to,assigned_by,project_contract_id)
      select 'room',room_id,p_assigned_to,p_actor_id,p_contract_id from public.up_rooms where contract_id=p_contract_id
      on conflict(target_type,target_id) do update set assigned_to=excluded.assigned_to,
        assigned_by=excluded.assigned_by, project_contract_id=excluded.project_contract_id;
  end if;
  select count(*) into linked from public.up_rooms where contract_id=p_contract_id;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor_id,'team.project_assigned','contract',p_contract_id,
      jsonb_build_object('title',project_title,'previousOwner',old_owner,'previousChats',previous_chats,'assignedTo',p_assigned_to,'linkedChats',linked),true);
  return linked;
end;
$$;
revoke all on function public.assign_project(text,uuid,uuid) from public;
grant execute on function public.assign_project(text,uuid,uuid) to service_role;

create or replace function public.confirm_project_execution(p_contract text,p_worker uuid,p_hours numeric,p_instructions text,p_version integer,p_actor uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare e public.project_execution; capacity numeric; manager uuid; previous jsonb;
begin
  if current_user not in ('postgres','service_role') or not exists(select 1 from public.app_users where id=p_actor and role='team_lead' and is_active) then
    raise exception 'The responsible team lead must confirm the work plan' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_contract,0));
  if public.execution_lead(p_contract) is distinct from p_actor then raise exception 'This project is outside your team' using errcode='42501'; end if;
  select * into e from public.project_execution where contract_id=p_contract for update;
  if not found or e.last_status<>'ACTIVE' or e.activation_version is distinct from p_version
    or not exists(select 1 from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE') then
    raise exception 'Project status changed or expired. Refresh and review again'; end if;
  if not exists(select 1 from public.app_users u join public.team_workload_settings s on s.user_id=u.id
    where u.id=p_worker and u.role='team_member' and u.is_active and s.lead_id=p_actor) then raise exception 'Choose an active member of your team'; end if;
  if p_hours is null or p_hours<0 or p_hours>50 then raise exception 'Confirm between 0 and 50 work hours per week'; end if;
  if p_instructions is null or length(trim(p_instructions))=0 or length(p_instructions)>2000 then raise exception 'Add execution instructions (maximum 2000 characters)'; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacity:'||p_worker::text,0));
  select least(coalesce(weekly_capacity,50),50) into capacity from public.team_workload_settings where user_id=p_worker;
  if public.execution_confirmed_hours(p_worker,p_contract)+p_hours>coalesce(capacity,50) then
    raise exception 'This plan exceeds the member''s weekly capacity (maximum 50 hours). Reduce hours or choose another member'; end if;
  select manager_id into manager from public.project_assignments where contract_id=p_contract;
  if manager is null then select manager_id into manager from public.team_workload_settings where user_id=p_actor; end if;
  previous:=jsonb_build_object('workerId',e.worker_id,'weeklyHours',e.weekly_hours,'instructions',e.instructions,'confirmedBy',e.confirmed_by);
  perform public.assign_project(p_contract,p_worker,p_actor);
  update public.project_assignments set manager_id=manager where contract_id=p_contract;
  update public.project_execution set lead_id=p_actor,worker_id=p_worker,weekly_hours=p_hours,instructions=trim(p_instructions),
    confirmed_version=activation_version,confirmed_by=p_actor,confirmed_at=now() where contract_id=p_contract;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor,'project.plan_confirmed','contract',p_contract,jsonb_build_object('workerId',p_worker,'weeklyHours',p_hours,'instructions',trim(p_instructions),'previous',previous,'version',p_version),true);
  insert into public.portal_notifications(user_id,contract_id,activation_version,kind) values(p_worker,p_contract,p_version,'plan_confirmed')
    on conflict(user_id,contract_id,activation_version,kind) do update set read_at=null,created_at=now();
end;
$$;

-- Authenticated, scoped read model. Never grants a TL the whole agency roster, profiles or contracts.
create or replace function public.execution_dashboard() returns jsonb language plpgsql stable security definer set search_path=public as $$
declare actor uuid:=auth.uid(); actor_role public.app_role; roster jsonb; projects jsonb;
begin
  select role into actor_role from public.app_users where id=actor and is_active;
  if actor_role is null or actor_role not in ('owner','manager','team_lead','team_member') then
    return jsonb_build_object('members','[]'::jsonb,'projects','[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.full_name,'role',u.role,'leadId',s.lead_id,'managerId',s.manager_id,
    'capacity',least(coalesce(s.weekly_capacity,50),50),
    'unresolved',(select count(*) from public.assignments a left join public.up_rooms r on r.room_id=a.target_id
      left join public.up_contracts c on c.contract_id=r.contract_id
      where a.assigned_to=u.id and a.target_type='room' and (r.room_id is null or
        (coalesce(upper(c.status),upper(r.contract_status),'ACTIVE')='ACTIVE' and
          (r.contract_id is null or public.execution_worker(r.contract_id) is distinct from u.id))))) order by u.full_name),'[]'::jsonb) into roster
    from public.app_users u left join public.team_workload_settings s on s.user_id=u.id where u.is_active and
      (actor_role in ('owner','manager') or u.id=actor or (actor_role='team_lead' and u.role='team_member' and s.lead_id=actor)
        or (actor_role='team_member' and u.role='team_lead' and u.id=(select lead_id from public.team_workload_settings where user_id=actor)));
  select coalesce(jsonb_agg(jsonb_build_object('id',e.contract_id,'title',c.title,'client',c.client_name,'status',coalesce(upper(c.status),e.last_status),
    'billingLimit',c.weekly_hours_limit,'contractType',c.contract_type,'workerId',public.execution_worker(e.contract_id),
    'leadId',public.execution_lead(e.contract_id),'version',e.activation_version,'hours',e.weekly_hours,'instructions',e.instructions,
    'confirmed',c.contract_id is not null and e.confirmed_version=e.activation_version and e.confirmed_by=e.lead_id and e.worker_id=public.execution_worker(e.contract_id)
      and exists(select 1 from public.app_users w where w.id=e.worker_id and w.is_active and w.role='team_member')
      and exists(select 1 from public.app_users l where l.id=e.confirmed_by and l.is_active and l.role='team_lead'),
    'confirmedAt',e.confirmed_at,'syncedAt',c.fetched_at) order by c.title),'[]'::jsonb) into projects
    from public.project_execution e left join public.up_contracts c on e.contract_id=c.contract_id
    where coalesce(upper(c.status),e.last_status) in ('ACTIVE','PAUSED') and (actor_role in ('owner','manager')
      or (actor_role='team_lead' and (public.execution_lead(e.contract_id)=actor or exists(
        select 1 from public.team_workload_settings s join public.app_users u on u.id=s.user_id
        where s.user_id=public.execution_worker(e.contract_id) and s.lead_id=actor and u.role='team_member' and u.is_active)))
      or (actor_role='team_member' and public.execution_worker(e.contract_id)=actor));
  return jsonb_build_object('members',roster,'projects',projects);
end;
$$;
create or replace function public.mark_portal_notification_read(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  update public.portal_notifications set read_at=now() where id=p_id and user_id=auth.uid() and public.app_user_role() is not null;
end;
$$;
