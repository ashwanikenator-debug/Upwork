-- Internal work estimates are informational, not a cap on assignments.
alter table public.project_execution drop constraint if exists project_execution_weekly_hours_check;
alter table public.project_execution alter column weekly_hours type numeric(10,2);
alter table public.project_execution add constraint project_execution_weekly_hours_check check(weekly_hours>=0);

create or replace function public.confirm_project_execution(p_contract text,p_worker uuid,p_hours numeric,p_instructions text,p_version integer,p_actor uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare e public.project_execution; manager uuid; previous jsonb;
begin
  if current_user not in ('postgres','service_role') or not exists(select 1 from public.app_users where id=p_actor and role='team_lead' and is_active) then
    raise exception 'The responsible team lead must confirm the work plan' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_contract,0));
  if public.execution_lead(p_contract) is distinct from p_actor then raise exception 'This project is outside your team' using errcode='42501'; end if;
  select * into e from public.project_execution where contract_id=p_contract for update;
  if not found or e.last_status<>'ACTIVE' or e.activation_version is distinct from p_version
    or not exists(select 1 from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE') then
    raise exception 'Project status changed or expired. Refresh and review again'; end if;
  perform 1 from public.app_users u join public.team_workload_settings s on s.user_id=u.id
    where u.id=p_worker and u.role='team_member' and u.is_active and s.lead_id=p_actor for share of u,s;
  if not found then raise exception 'Choose an active member of your team'; end if;
  if p_hours is null or p_hours<0 or p_hours>=100000000 or p_hours='NaN'::numeric then raise exception 'Enter valid non-negative work hours'; end if;
  if p_instructions is null or length(trim(p_instructions))=0 or length(p_instructions)>2000 then raise exception 'Add execution instructions (maximum 2000 characters)'; end if;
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
end $$;
