-- One reporting relationship shared by Team and Team workload. No project/chat writes.
alter table public.team_workload_settings add column if not exists manager_id uuid references public.app_users(id) on delete set null;
create or replace function public.validate_reporting_lead()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.manager_id is not null and (tg_op='INSERT' or new.manager_id is distinct from old.manager_id) then
    if new.user_id=new.manager_id or not exists(select 1 from public.app_users where id=new.manager_id and role='manager' and is_active) then
      raise exception 'Select an active manager';
    end if;
    if not exists(select 1 from public.app_users where id=new.user_id and role='team_lead') then
      raise exception 'Only team leads report directly to a manager here';
    end if;
  end if;
  if new.lead_id is not null and (tg_op='INSERT' or new.lead_id is distinct from old.lead_id) then
    if new.user_id=new.lead_id or not exists(select 1 from public.app_users where id=new.lead_id and role='team_lead' and is_active) then
      raise exception 'Select an active team lead';
    end if;
    if exists(select 1 from public.app_users where id=new.user_id and role='team_lead') then
      raise exception 'Team leads cannot report to another team lead here';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists workload_validate_reporting_lead on public.team_workload_settings;
create trigger workload_validate_reporting_lead before insert or update on public.team_workload_settings
  for each row execute function public.validate_reporting_lead();

create or replace function public.audit_reporting_lead()
returns trigger language plpgsql security definer set search_path=public as $$
declare prior uuid; prior_manager uuid;
begin
  if tg_op='UPDATE' then prior:=old.lead_id; end if;
  if tg_op='UPDATE' then prior_manager:=old.manager_id; end if;
  if prior_manager is distinct from new.manager_id then
    insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
      values(new.updated_by,'team.manager_changed','user',new.user_id::text,
        jsonb_build_object('previousManager',prior_manager,'managerId',new.manager_id),true);
  end if;
  if prior is distinct from new.lead_id then
    insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
      values(new.updated_by,'team.lead_changed','user',new.user_id::text,
        jsonb_build_object('previousLead',prior,'leadId',new.lead_id),true);
  end if;
  return new;
end;
$$;
drop trigger if exists workload_audit_reporting_lead on public.team_workload_settings;
create trigger workload_audit_reporting_lead after insert or update on public.team_workload_settings
  for each row execute function public.audit_reporting_lead();

create or replace function public.set_member_lead(p_user_id uuid,p_lead_id uuid,p_actor_id uuid)
returns void language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('postgres','service_role') or not exists (
    select 1 from public.app_users where id=p_actor_id and is_active and role in ('owner','manager')
  ) then raise exception 'Only owners and managers can change team leads' using errcode='42501'; end if;
  if not exists(select 1 from public.app_users where id=p_user_id and is_active and role='team_member') then
    raise exception 'Choose an active team member';
  end if;
  if p_lead_id is null or p_lead_id=p_user_id or not exists (
    select 1 from public.app_users where id=p_lead_id and is_active and role='team_lead'
  ) then raise exception 'Select an active team lead'; end if;
  insert into public.team_workload_settings(user_id,lead_id,updated_by)
    values(p_user_id,p_lead_id,p_actor_id)
    on conflict(user_id) do update set lead_id=excluded.lead_id,updated_by=excluded.updated_by,updated_at=now();
end;
$$;
revoke all on function public.set_member_lead(uuid,uuid,uuid) from public;
grant execute on function public.set_member_lead(uuid,uuid,uuid) to service_role;

create or replace function public.set_team_lead_manager(p_user_id uuid,p_manager_id uuid,p_actor_id uuid)
returns void language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('postgres','service_role') or not exists (
    select 1 from public.app_users where id=p_actor_id and is_active and role in ('owner','manager')
  ) then raise exception 'Only owners and managers can change reporting' using errcode='42501'; end if;
  if not exists(select 1 from public.app_users where id=p_user_id and is_active and role='team_lead') then
    raise exception 'Choose an active team lead';
  end if;
  if p_manager_id is null or p_manager_id=p_user_id or not exists (
    select 1 from public.app_users where id=p_manager_id and is_active and role='manager'
  ) then raise exception 'Select an active manager'; end if;
  insert into public.team_workload_settings(user_id,manager_id,updated_by)
    values(p_user_id,p_manager_id,p_actor_id)
    on conflict(user_id) do update set manager_id=excluded.manager_id,updated_by=excluded.updated_by,updated_at=now();
end;
$$;
revoke all on function public.set_team_lead_manager(uuid,uuid,uuid) from public;
grant execute on function public.set_team_lead_manager(uuid,uuid,uuid) to service_role;

-- Provision role, contact and reporting team atomically after auth creates the account.
create or replace function public.provision_member(
  p_user_id uuid,p_full_name text,p_whatsapp_phone text,p_actor_id uuid,p_role public.app_role,p_lead_id uuid,p_manager_id uuid
)
returns void language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('postgres','service_role') or not exists (
    select 1 from public.app_users where id=p_actor_id and is_active and role in ('owner','manager')
  ) then raise exception 'Only owners and managers can add members' using errcode='42501'; end if;
  if p_role='team_member' and p_lead_id is null then raise exception 'Choose this member''s team lead'; end if;
  if p_role<>'team_member' and p_lead_id is not null then raise exception 'Only team members need a reporting lead here'; end if;
  if p_role='team_lead' and p_manager_id is null then raise exception 'Choose this team lead''s manager'; end if;
  if p_role<>'team_lead' and p_manager_id is not null then raise exception 'Only team leads report directly to a manager here'; end if;
  perform public.save_member_details(p_user_id,p_full_name,p_whatsapp_phone,p_actor_id,p_role);
  if p_role='team_member' then perform public.set_member_lead(p_user_id,p_lead_id,p_actor_id); end if;
  if p_role='team_lead' then perform public.set_team_lead_manager(p_user_id,p_manager_id,p_actor_id); end if;
end;
$$;
revoke all on function public.provision_member(uuid,text,text,uuid,public.app_role,uuid,uuid) from public;
grant execute on function public.provision_member(uuid,text,text,uuid,public.app_role,uuid,uuid) to service_role;
