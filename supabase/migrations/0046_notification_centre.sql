-- Durable recipient-specific alerts. Existing records are retained; migration is quiet.
begin;
alter table public.portal_notifications alter column contract_id drop not null;
alter table public.portal_notifications alter column activation_version drop not null;
alter table public.portal_notifications add column if not exists sequence_id bigserial;
alter table public.portal_notifications add column if not exists event_key text;
alter table public.portal_notifications add column if not exists actor_id uuid references public.app_users(id) on delete set null;
alter table public.portal_notifications add column if not exists title text;
alter table public.portal_notifications add column if not exists body text;
alter table public.portal_notifications add column if not exists href text;
alter table public.portal_notifications add column if not exists action_required boolean not null default false;
alter table public.portal_notifications drop constraint if exists portal_notifications_kind_check;
alter table public.portal_notifications add constraint portal_notifications_kind_check check(kind in
  ('activated','review_required','plan_confirmed','project_paused','project_assigned','project_removed','project_review','project_plan','team_reporting','no_hours'));
create unique index if not exists notification_event_recipient on public.portal_notifications(user_id,event_key);
create index if not exists notification_recipient_sequence on public.portal_notifications(user_id,sequence_id desc);

-- Older migrations/functions still issue their legacy inserts. New activity-based events
-- replace those inserts, without deleting history or needing to rewrite earlier migrations.
create or replace function public.notification_skip_legacy() returns trigger language plpgsql as $$
begin
  if new.event_key is null and new.kind in ('review_required','plan_confirmed') then return null; end if;
  return new;
end $$;
drop trigger if exists notification_skip_legacy on public.portal_notifications;
create trigger notification_skip_legacy before insert on public.portal_notifications
  for each row execute function public.notification_skip_legacy();

create or replace function public.notification_lead(p_contract text) returns uuid language sql stable security invoker set search_path=public as $$
  select id from public.app_users where id=public.execution_lead(p_contract) and is_active and role='team_lead';
$$;

create or replace function public.publish_project_notification(p_contract text,p_kind text,p_actor uuid,p_event text,p_previous uuid default null)
returns void language plpgsql security invoker set search_path=public as $$
declare worker uuid; lead uuid; manager uuid; old_lead uuid; old_manager uuid; recipient record;
  project_name text; worker_name text; actor_name text; heading text; detail text; version integer;
begin
  if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501'; end if;
  worker:=public.execution_worker(p_contract); lead:=public.notification_lead(p_contract);
  if not exists(select 1 from public.app_users where id=p_actor) then p_actor:=null; end if;
  select manager_id into manager from public.project_assignments where contract_id=p_contract;
  select case when u.role='team_lead' then u.id else s.lead_id end,
    case when u.role='manager' then u.id else null end into old_lead,old_manager
    from public.app_users u left join public.team_workload_settings s on s.user_id=u.id where u.id=p_previous;
  select coalesce(nullif(title,''),nullif(client_name,''),p_contract) into project_name from public.up_contracts where contract_id=p_contract;
  project_name:=coalesce(project_name,p_contract);
  select coalesce(full_name,email) into worker_name from public.app_users where id=worker;
  select coalesce(full_name,email) into actor_name from public.app_users where id=p_actor;
  select activation_version into version from public.project_execution where contract_id=p_contract;
  heading:=case p_kind when 'activated' then 'Project is active · TL review needed'
    when 'project_paused' then 'Project paused' when 'project_assigned' then 'Project assignment updated'
    when 'project_review' then 'Project assigned to a team lead' when 'project_plan' then 'Work plan confirmed' end;
  detail:=project_name || case p_kind when 'activated' then ' is active. The TL must confirm the member, weekly work hours and instructions.'
    when 'project_paused' then ' is paused. Active work hours are no longer allocated. Wait for reactivation and a fresh TL review.'
    when 'project_assigned' then ' · Assigned to: '||coalesce(worker_name,'Unassigned')||'.'
    when 'project_review' then ' · Review the working member, weekly hours and instructions.'
    when 'project_plan' then ' · Your team lead has confirmed the working member, hours and instructions.' end;
  if actor_name is not null then detail:=detail||' Changed by: '||actor_name||'.'; end if;
  for recipient in select distinct u.id,u.role from public.app_users u where u.is_active and
    (u.role='owner' or u.id in (worker,lead,p_previous,old_lead) or
      (u.role='manager' and (u.id in (manager,old_manager) or u.id in
        (select s.manager_id from public.team_workload_settings s where s.user_id in (lead,old_lead)))))
  loop
    insert into public.portal_notifications(user_id,contract_id,activation_version,kind,event_key,actor_id,title,body,href,action_required)
      values(recipient.id,p_contract,case when p_kind='activated' then version else null end,
        case when p_kind='project_assigned' and recipient.id=p_previous and p_previous is distinct from worker
          and recipient.id is distinct from manager and recipient.id is distinct from lead then 'project_removed' else p_kind end,
        p_event,p_actor,
        case when p_kind='project_assigned' and recipient.id=p_previous and p_previous is distinct from worker
          and recipient.id is distinct from manager and recipient.id is distinct from lead then 'Project reassigned from you'
          when p_kind='project_assigned' and recipient.id=worker then 'Your project has been assigned' else heading end,
        detail,'/workload?project='||p_contract||'#projects',
        coalesce(p_kind in ('activated','project_assigned','project_review') and
          (recipient.id=lead or (lead is null and recipient.role in ('owner','manager'))),false)) on conflict do nothing;
  end loop;
end $$;

-- Contract mirror expiration/re-import is not a status transition: durable last_status
-- survives it. Repeated sync of the same status does not generate another event.
create or replace function public.track_execution_status() returns trigger language plpgsql security definer set search_path=public as $$
declare prior text; version integer; event_kind text;
begin
  if new.status is null then return new; end if;
  insert into public.project_execution(contract_id,last_status,activation_version) values(new.contract_id,'UNKNOWN',0) on conflict do nothing;
  select last_status,activation_version into prior,version from public.project_execution where contract_id=new.contract_id for update;
  if prior=upper(new.status) then return new; end if;
  if upper(new.status)='ACTIVE' then version:=version+1; end if;
  update public.project_execution set last_status=upper(new.status),activation_version=version where contract_id=new.contract_id;
  event_kind:=case when upper(new.status)='ACTIVE' then 'activated'
    when upper(new.status)='PAUSED' and prior<>'UNKNOWN' then 'project_paused' end;
  if event_kind is not null then
    perform public.publish_project_notification(new.contract_id,event_kind,null,
      case when event_kind='activated' then 'activation:'||new.contract_id||':'||version else 'pause:'||gen_random_uuid()::text end);
    insert into public.activity_log(action,target_type,target_id,payload,succeeded)
      values(case when event_kind='activated' then 'project.activated' else 'project.paused' end,'contract',new.contract_id,
        jsonb_build_object('previousStatus',prior,'version',version,'source','Upwork sync'),true);
  end if;
  return new;
end $$;

-- Deferred until the assignment transaction commits: delegation restores manager_id
-- after assign_project runs. This observes the final supervisor and cannot alert on rollback.
create or replace function public.notifications_from_activity() returns trigger language plpgsql security definer set search_path=public as $$
declare previous uuid; parent uuid; old_parent uuid; subject uuid; subject_name text; parent_name text; valid_actor uuid;
  actor_name text; recipient record; is_member boolean; event_kind text;
begin
  if new.succeeded is distinct from true then return new; end if;
  select id into valid_actor from public.app_users where id=new.actor_id;
  if new.action in ('team.project_assigned','project.lead_selected','project.plan_confirmed') then
    if new.action='team.project_assigned' then
      previous:=(new.payload->>'previousOwner')::uuid;
      if previous is not distinct from (new.payload->>'assignedTo')::uuid then return new; end if;
      event_kind:='project_assigned';
    elsif new.action='project.lead_selected' then event_kind:='project_review';
    else
      -- Retrying an unchanged confirmation in the same activation does not chime again.
      if new.payload->'previous'->>'workerId'=new.payload->>'workerId'
        and new.payload->'previous'->'weeklyHours'=new.payload->'weeklyHours'
        and new.payload->'previous'->>'instructions'=new.payload->>'instructions'
        and new.payload->'previous'->>'confirmedBy'=new.actor_id::text
        and exists(select 1 from public.activity_log a where a.id<new.id and a.action='project.plan_confirmed'
          and a.target_id=new.target_id and a.succeeded and a.payload->>'version'=new.payload->>'version') then return new; end if;
      event_kind:='project_plan';
    end if;
    perform public.publish_project_notification(new.target_id,event_kind,valid_actor,'activity:'||new.id,previous);
  elsif new.action in ('team.lead_changed','team.manager_changed') then
    is_member:=new.action='team.lead_changed'; subject:=new.target_id::uuid;
    parent:=(new.payload->>case when is_member then 'leadId' else 'managerId' end)::uuid;
    old_parent:=(new.payload->>case when is_member then 'previousLead' else 'previousManager' end)::uuid;
    if parent is not distinct from old_parent then return new; end if;
    select coalesce(full_name,email) into subject_name from public.app_users where id=subject;
    select coalesce(full_name,email) into parent_name from public.app_users where id=parent;
    select coalesce(full_name,email) into actor_name from public.app_users where id=new.actor_id;
    for recipient in select distinct u.id,u.role from public.app_users u where u.is_active and
      (u.role='owner' or u.id in (subject,parent,old_parent) or (is_member and u.role='manager' and u.id in
        (select manager_id from public.team_workload_settings where user_id in (parent,old_parent))))
    loop
      insert into public.portal_notifications(user_id,kind,event_key,actor_id,title,body,href)
        values(recipient.id,'team_reporting','activity:'||new.id,valid_actor,
          case when recipient.id=subject then case when is_member then 'Your team lead has changed' else 'Your manager has changed' end
            when recipient.id=parent then case when is_member then 'A team member has been assigned to you' else 'A team lead has been assigned to you' end
            when recipient.id=old_parent then 'Team reporting assignment removed' else 'Team reporting updated' end,
          coalesce(subject_name,'Member')||' · '||case when is_member then 'Team lead: ' else 'Manager: ' end||coalesce(parent_name,'Not assigned')||
            '. Changed by: '||coalesce(actor_name,'System')||'. Existing project and chat assignments are unchanged.',
          case when recipient.role in ('owner','manager') then '/team?member='||subject::text else '/workload' end) on conflict do nothing;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists notification_activity_events on public.activity_log;
create constraint trigger notification_activity_events after insert on public.activity_log
  deferrable initially deferred for each row execute function public.notifications_from_activity();

-- Re-selecting the same TL is a no-op, not a new assignment or plan invalidation.
create or replace function public.set_execution_lead(p_contract text,p_lead uuid,p_actor uuid) returns void language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('postgres','service_role') or not exists(select 1 from public.app_users where id=p_actor and is_active and role in ('owner','manager')) then
    raise exception 'Only owners and managers can route a project to a team lead' using errcode='42501'; end if;
  if not exists(select 1 from public.app_users where id=p_lead and is_active and role='team_lead') then
    raise exception 'Choose an active team lead'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_contract,0));
  if not exists(select 1 from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE') then
    raise exception 'Refresh this active contract first'; end if;
  if exists(select 1 from public.project_execution where contract_id=p_contract and lead_id=p_lead) then return; end if;
  update public.project_execution set lead_id=p_lead,confirmed_version=null,confirmed_by=null,confirmed_at=null where contract_id=p_contract;
  if not found then raise exception 'Project status is not synced yet'; end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor,'project.lead_selected','contract',p_contract,jsonb_build_object('leadId',p_lead),true);
end $$;

-- Reads do not complete an execution task. Evaluate current state and current ownership,
-- so paused, completed, moved and confirmed projects leave Action required automatically.
create or replace function public.notification_needs_action(n public.portal_notifications) returns boolean
language sql stable security invoker set search_path=public as $$
  select (n.action_required or n.kind in ('activated','review_required')) and exists(
    select 1 from public.project_execution e join public.up_contracts c on c.contract_id=e.contract_id
    join public.app_users viewer on viewer.id=n.user_id and viewer.is_active
    where e.contract_id=n.contract_id and upper(c.status)='ACTIVE' and e.last_status='ACTIVE'
      and (n.user_id=public.notification_lead(e.contract_id) or
        (public.notification_lead(e.contract_id) is null and viewer.role in ('owner','manager')))
      and not coalesce(e.confirmed_version=e.activation_version and e.confirmed_by=public.notification_lead(e.contract_id)
        and e.worker_id=public.execution_worker(e.contract_id)
        and exists(select 1 from public.app_users w where w.id=e.worker_id and w.is_active and w.role='team_member'),false)
      and (n.activation_version is null or n.activation_version=e.activation_version)
  );
$$;

create or replace function public.portal_notification_feed(p_filter text default 'all',p_page integer default 0,p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare result jsonb; take integer:=greatest(1,least(coalesce(p_limit,30),50));
begin
  if public.app_user_role() is null then return jsonb_build_object('items','[]'::jsonb,'unreadCount',0,'actionCount',0,'latestSequence',0,'hasMore',false); end if;
  with own as (
    select n.*,public.notification_needs_action(n) as needs_action from public.portal_notifications n where n.user_id=auth.uid()
  ), filtered as (
    select n.* from own n where p_filter='all' or (p_filter='unread' and read_at is null) or
      (p_filter='action' and needs_action and sequence_id=(select max(s.sequence_id) from own s where s.contract_id=n.contract_id and s.needs_action))
  ), page_rows as (
    select * from filtered order by sequence_id desc limit take offset greatest(0,least(coalesce(p_page,0),10000))*take
  ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by sequence_id desc) from page_rows p),'[]'::jsonb),
    'unreadCount',(select count(*) from own where read_at is null),'actionCount',(select count(distinct contract_id) from own where needs_action),
    'latestSequence',coalesce((select max(sequence_id) from own),0),'hasMore',(select count(*) from filtered)>(greatest(0,least(coalesce(p_page,0),10000))+1)*take) into result;
  return result;
end $$;

create or replace function public.mark_all_portal_notifications_read(p_through bigint) returns void
language plpgsql security definer set search_path=public as $$
begin
  if public.app_user_role() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  update public.portal_notifications set read_at=now() where user_id=auth.uid() and read_at is null and sequence_id<=p_through;
end $$;
commit;
