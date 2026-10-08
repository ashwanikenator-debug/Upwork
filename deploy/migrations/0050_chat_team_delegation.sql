-- Chat routing uses the same atomic project operation as Projects. A TL keeps
-- oversight; a member gets the work, not whole-profile access or send approval.
alter table public.assignments add column if not exists lead_id uuid references public.app_users(id) on delete set null;

create or replace function public.room_team_lead(p_room text) returns uuid
language sql stable security definer set search_path=public as $$
  select l.id from public.up_rooms r
  left join public.assignments a on a.target_type='room' and a.target_id=r.room_id
  left join public.app_users w on w.id=a.assigned_to and w.is_active
  left join public.team_workload_settings s on s.user_id=w.id
  join public.app_users l on l.id=case when r.contract_id is not null then public.execution_lead(r.contract_id)
    else coalesce(a.lead_id,case when w.role='team_lead' then w.id when w.role='team_member' then s.lead_id end) end
    and l.role='team_lead' and l.is_active
  where r.room_id=p_room;
$$;

create or replace function public.profiles_for_room(p_room_id text,p_user_id uuid default auth.uid())
returns table(profile_id uuid,can_send boolean) language sql stable security definer set search_path=public as $$
  select pg.profile_id,pg.can_send from public.profile_grants pg
    join public.room_profiles rp on rp.profile_id=pg.profile_id
    join public.app_users u on u.id=pg.user_id and u.is_active
    where pg.user_id=p_user_id and rp.room_id=p_room_id
  union
  select rg.profile_id,rg.can_send from public.room_grants rg
    join public.app_users u on u.id=rg.user_id and u.is_active
    where rg.user_id=p_user_id and rg.room_id=p_room_id
  union
  select rp.profile_id,true from public.room_profiles rp
    join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
    where rp.room_id=p_room_id and public.room_team_lead(p_room_id)=p_user_id;
$$;

create or replace function public.visible_room_ids(p_user_id uuid default auth.uid()) returns setof text
language sql stable security definer set search_path=public as $$
  select rp.room_id from public.room_profiles rp join public.profile_grants pg on pg.profile_id=rp.profile_id
    join public.app_users u on u.id=pg.user_id and u.is_active where pg.user_id=p_user_id
  union select rg.room_id from public.room_grants rg join public.app_users u on u.id=rg.user_id and u.is_active where rg.user_id=p_user_id
  union select r.room_id from public.up_rooms r where public.inbox_scope()='all'
  union select a.target_id from public.assignments a where a.target_type='room' and a.assigned_to=p_user_id
    and public.inbox_scope() in ('assigned','assigned_or_unassigned')
  union select r.room_id from public.up_rooms r where public.inbox_scope()='assigned_or_unassigned'
    and not exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=r.room_id)
  union select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id;
$$;

-- Oversight is retained even while the room/profile mirror link is pending.
create or replace function public.can_see_target(p_type public.assignment_target,p_id text) returns boolean
language sql stable security definer set search_path=public as $$
  select case
    when p_type='room' and public.room_team_lead(p_id)=auth.uid() then true
    when p_type='room' and public.has_room_grant(p_id) then true
    else case public.inbox_scope()
      when 'all' then true
      when 'assigned' then exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
      when 'assigned_or_unassigned' then not exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id)
        or exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
      else false end end;
$$;

-- Read the current assignment even after delegation; writes remain staff-only
-- at table level. TL writes must pass the validated service action below.
drop policy if exists assignments_select on public.assignments;
create policy assignments_select on public.assignments for select to authenticated
  using(public.is_staff() or assigned_to=auth.uid() or (target_type='room' and public.room_team_lead(target_id)=auth.uid()));

create or replace function public.chat_assignment_context(p_room text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare actor uuid:=auth.uid(); actor_role public.app_role; lead uuid; current_member uuid; project text; roster jsonb;
begin
  select u.role into actor_role from public.app_users u where id=actor and is_active;
  if actor_role is null or not public.can_see_target('room',p_room) then return null; end if;
  select assigned_to into current_member from public.assignments where target_type='room' and target_id=p_room;
  select contract_id into project from public.up_rooms where room_id=p_room;
  lead:=public.room_team_lead(p_room);
  select coalesce(jsonb_agg(u.id),'[]'::jsonb) into roster from public.app_users u
    left join public.team_workload_settings s on s.user_id=u.id where u.is_active
    and (actor_role in ('owner','manager') or (actor_role='team_lead' and u.role='team_member' and s.lead_id=actor));
  return jsonb_build_object('assignedTo',current_member,'leadId',lead,'contractId',project,
    'canAssign',actor_role in ('owner','manager') or (actor_role='team_lead' and lead=actor),
    'memberIds',roster);
end $$;

create or replace function public.assign_conversation(p_room text,p_member uuid,p_actor uuid,p_expected uuid)
returns integer language plpgsql security invoker set search_path=public as $$
declare actor_role public.app_role; project text; old_member uuid; lead uuid; manager uuid; linked integer:=1;
begin
  if current_user not in ('postgres','service_role') then raise exception 'Use the chat assignment action' using errcode='42501'; end if;
  select u.role into actor_role from public.app_users u where id=p_actor and is_active;
  if actor_role is null or actor_role not in ('owner','manager','team_lead') then raise exception 'Your role cannot assign chats' using errcode='42501'; end if;
  select contract_id into project from public.up_rooms where room_id=p_room;
  if not found then raise exception 'This chat is no longer available. Refresh first'; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(project,'room:'||p_room),0));
  -- Lock after the project lock, matching the Projects action lock order.
  perform 1 from public.up_rooms where room_id=p_room and contract_id is not distinct from project for update;
  if not found then raise exception 'The contract link changed. Refresh first'; end if;
  select assigned_to into old_member from public.assignments where target_type='room' and target_id=p_room for update;
  if old_member is distinct from p_expected then raise exception 'Assignment changed. Refresh before assigning again'; end if;
  lead:=public.room_team_lead(p_room);
  if actor_role='team_lead' then
    if lead is distinct from p_actor then raise exception 'Only the responsible team lead can delegate this chat' using errcode='42501'; end if;
    perform 1 from public.app_users u join public.team_workload_settings s on s.user_id=u.id
      where u.id=p_member and u.role='team_member' and u.is_active and s.lead_id=p_actor for share of u,s;
    if not found then raise exception 'Choose an active member of your own team' using errcode='42501'; end if;
  elsif p_member is not null and not exists(select 1 from public.app_users where id=p_member and is_active) then
    raise exception 'Choose an active member';
  end if;
  if old_member is not distinct from p_member then return 0; end if;
  if project is not null then
    select manager_id into manager from public.project_assignments where contract_id=project;
    if actor_role='team_lead' and manager is null then select manager_id into manager from public.team_workload_settings where user_id=p_actor; end if;
    linked:=public.assign_project(project,p_member,p_actor);
    if actor_role='team_lead' then
      update public.project_assignments set manager_id=manager where contract_id=project;
      update public.project_execution set lead_id=p_actor where contract_id=project;
    end if;
  elsif p_member is null then
    delete from public.assignments where target_type='room' and target_id=p_room;
  else
    if actor_role<>'team_lead' then
      select case when u.role='team_lead' then u.id when u.role='team_member' then s.lead_id end into lead
        from public.app_users u left join public.team_workload_settings s on s.user_id=u.id where u.id=p_member;
    end if;
    insert into public.assignments(target_type,target_id,assigned_to,assigned_by,lead_id)
      values('room',p_room,p_member,p_actor,lead)
      on conflict(target_type,target_id) do update set assigned_to=excluded.assigned_to,assigned_by=excluded.assigned_by,lead_id=excluded.lead_id;
  end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(p_actor,case when p_member is null then 'inbox.unassigned' else 'inbox.assigned' end,'room',p_room,
      jsonb_build_object('assignedTo',p_member,'previousAssignee',old_member,'leadId',lead,'contractId',project,'linkedChats',linked),true);
  return linked;
end $$;
revoke all on function public.assign_conversation(text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.assign_conversation(text,uuid,uuid,uuid) to service_role;
revoke all on function public.chat_assignment_context(text) from public,anon;
grant execute on function public.chat_assignment_context(text) to authenticated;

-- The responsible TL must remain available as an approver after handing off.
create or replace view public.v_room_participants as
 select room_id,user_id,full_name,email,role,bool_or(can_send) as can_send,profile_id,profile_label,max(last_seen_at) as last_seen_at
 from (
  select rp.room_id,pg.user_id,u.full_name,u.email,u.role,pg.can_send,p.id as profile_id,p.label as profile_label,rp.last_seen_at
    from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id
    join public.profile_grants pg on pg.profile_id=p.id join public.app_users u on u.id=pg.user_id
    where p.revoked_at is null and u.is_active
  union all
  select rg.room_id,rg.user_id,u.full_name,u.email,u.role,rg.can_send,p.id,p.label,rp.last_seen_at
    from public.room_grants rg join public.upwork_profiles p on p.id=rg.profile_id join public.app_users u on u.id=rg.user_id
    left join public.room_profiles rp on rp.room_id=rg.room_id and rp.profile_id=rg.profile_id where p.revoked_at is null and u.is_active
  union all
  select rp.room_id,u.id,u.full_name,u.email,u.role,true,p.id,p.label,rp.last_seen_at
    from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
    join public.app_users u on u.id=public.room_team_lead(rp.room_id) and u.is_active and u.role='team_lead'
 ) grants where room_id in(select public.visible_room_ids())
 group by room_id,user_id,full_name,email,role,profile_id,profile_label;
