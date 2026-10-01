-- Safe profile metadata for staff-only project filters; never expose profile tokens.
create or replace view public.v_project_profiles as
  select id,label,org_uid from public.upwork_profiles where revoked_at is null and public.is_staff();
grant select on public.v_project_profiles to authenticated;

alter table public.project_assignments add column if not exists manager_id uuid references public.app_users(id) on delete set null;
update public.project_assignments p set manager_id=p.assigned_to
  from public.app_users u where u.id=p.assigned_to and u.role='manager' and u.is_active and p.manager_id is null;

-- Normal assignment is an ownership transfer. Delegation explicitly restores the supervisor below.
create or replace function public.set_project_manager_on_transfer()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.manager_id := null;
  if exists(select 1 from public.app_users where id=new.assigned_to and role='manager' and is_active) then
    new.manager_id := new.assigned_to;
  end if;
  return new;
end;
$$;
drop trigger if exists project_manager_on_transfer on public.project_assignments;
create trigger project_manager_on_transfer before insert or update of assigned_to on public.project_assignments
  for each row execute function public.set_project_manager_on_transfer();

create or replace function public.delegate_project(p_contract_id text,p_member_id uuid,p_actor_id uuid)
returns integer language plpgsql security invoker set search_path=public as $$
declare supervisor uuid; actor_role public.app_role; target_role public.app_role; linked integer; prior uuid;
begin
  if current_user not in ('postgres','service_role') then
    raise exception 'Use the delegation action' using errcode='42501';
  end if;
  select role into actor_role from public.app_users where id=p_actor_id and is_active;
  if actor_role is null or actor_role not in ('owner','manager') then
    raise exception 'Only owners and managers can delegate projects' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_contract_id,0));
  select manager_id,assigned_to into supervisor,prior from public.project_assignments where contract_id=p_contract_id for update;
  if supervisor is null or not exists(select 1 from public.app_users where id=supervisor and role='manager' and is_active) then
    raise exception 'Assign this project to an active manager first';
  end if;
  if actor_role='manager' and p_actor_id<>supervisor then
    raise exception 'Only this project''s manager or an owner can delegate it' using errcode='42501';
  end if;
  select role into target_role from public.app_users where id=p_member_id and is_active;
  if target_role='team_lead' then
    if not exists(select 1 from public.team_workload_settings where user_id=p_member_id and manager_id=supervisor) then
      raise exception 'Select a team lead reporting to this manager';
    end if;
  elsif target_role='team_member' then
    if not exists(select 1 from public.team_workload_settings member_setting
      join public.app_users lead on lead.id=member_setting.lead_id and lead.is_active and lead.role='team_lead'
      join public.team_workload_settings lead_setting on lead_setting.user_id=lead.id
      where member_setting.user_id=p_member_id and lead_setting.manager_id=supervisor) then
      raise exception 'Select a member from this manager''s team';
    end if;
  else raise exception 'Choose an active team member or team lead'; end if;
  linked := public.assign_project(p_contract_id,p_member_id,p_actor_id);
  update public.project_assignments set manager_id=supervisor where contract_id=p_contract_id;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor_id,'team.project_delegated','contract',p_contract_id,
      jsonb_build_object('managerId',supervisor,'assignedTo',p_member_id,'previousAssignee',prior,'linkedChats',linked),true);
  return linked;
end;
$$;
revoke all on function public.delegate_project(text,uuid,uuid) from public;
grant execute on function public.delegate_project(text,uuid,uuid) to service_role;
