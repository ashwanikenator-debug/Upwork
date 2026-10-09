-- Secondary assignments are observers, never workload/project owners.
-- No mirror FK: portal-owned access survives the disposable Upwork cache.
create table if not exists public.chat_observers (
  room_id text not null,
  user_id uuid not null references public.app_users(id) on delete cascade,
  granted_by uuid references public.app_users(id) on delete set null,
  lead_id uuid references public.app_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(room_id,user_id)
);
create index if not exists chat_observers_user_idx on public.chat_observers(user_id,room_id);
alter table public.chat_observers enable row level security;
grant select on public.chat_observers to authenticated;
grant all on public.chat_observers to service_role;

create or replace function public.is_chat_observer(p_room text,p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.chat_observers o join public.app_users u on u.id=o.user_id and u.is_active
  where o.room_id=p_room and o.user_id=p_user and (o.lead_id is null or (
   o.lead_id=public.room_team_lead(p_room) and u.role='team_member' and exists(
    select 1 from public.team_workload_settings s where s.user_id=p_user and s.lead_id=o.lead_id))));
$$;

create or replace function public.secondary_chat_only(p_room text,p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
 select public.is_chat_observer(p_room,p_user)
  and not exists(select 1 from public.app_users where id=p_user and is_active and role in ('owner','manager'))
  and public.room_team_lead(p_room) is distinct from p_user
  and not exists(select 1 from public.assignments where target_type='room' and target_id=p_room and assigned_to=p_user)
  and not exists(select 1 from public.room_grants where room_id=p_room and user_id=p_user and can_send)
  and not exists(select 1 from public.profile_grants pg join public.room_profiles rp using(profile_id)
    where rp.room_id=p_room and pg.user_id=p_user and pg.can_send);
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
  union select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id
  union select o.room_id from public.chat_observers o where o.user_id=p_user_id and public.is_chat_observer(o.room_id,p_user_id);
$$;

create or replace function public.can_see_target(p_type public.assignment_target,p_id text) returns boolean
language sql stable security definer set search_path=public as $$
 select case
  when p_type='room' and (public.room_team_lead(p_id)=auth.uid() or public.is_chat_observer(p_id)) then true
  when p_type='room' and public.has_room_grant(p_id) then true
  else case public.inbox_scope()
   when 'all' then true
   when 'assigned' then exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
   when 'assigned_or_unassigned' then not exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id)
    or exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
   else false end end;
$$;

create or replace function public.visible_profile_ids(p_user_id uuid default auth.uid()) returns setof uuid
language sql stable security definer set search_path=public as $$
 select p.id from public.upwork_profiles p where p.revoked_at is null and (
  public.is_staff()
  or exists(select 1 from public.profile_grants pg where pg.profile_id=p.id and pg.user_id=p_user_id)
  or exists(select 1 from public.room_grants rg where rg.profile_id=p.id and rg.user_id=p_user_id)
  or exists(select 1 from public.room_profiles rp where rp.profile_id=p.id and (
   public.is_chat_observer(rp.room_id,p_user_id) or public.room_team_lead(rp.room_id)=p_user_id
   or exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=rp.room_id and a.assigned_to=p_user_id))));
$$;

create or replace function public.profiles_for_room(p_room_id text,p_user_id uuid default auth.uid())
returns table(profile_id uuid,can_send boolean) language sql stable security definer set search_path=public as $$
 select pg.profile_id,pg.can_send from public.profile_grants pg join public.room_profiles rp on rp.profile_id=pg.profile_id
  join public.app_users u on u.id=pg.user_id and u.is_active where pg.user_id=p_user_id and rp.room_id=p_room_id
 union select rg.profile_id,rg.can_send from public.room_grants rg join public.app_users u on u.id=rg.user_id and u.is_active
  where rg.user_id=p_user_id and rg.room_id=p_room_id
 union select rp.profile_id,true from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
  where rp.room_id=p_room_id and public.room_team_lead(p_room_id)=p_user_id
 union select rp.profile_id,false from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
  where rp.room_id=p_room_id and public.is_chat_observer(p_room_id,p_user_id);
$$;

drop policy if exists chat_observers_read on public.chat_observers;
create policy chat_observers_read on public.chat_observers for select to authenticated
 using(public.can_see_target('room',room_id));
-- No client write policy. All writes use validated service transactions.

create or replace function public.chat_assignment_context(p_room text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare actor uuid:=auth.uid(); actor_role public.app_role; lead uuid; current_member uuid; project text; roster jsonb; observers jsonb;
begin
 select u.role into actor_role from public.app_users u where id=actor and is_active;
 if actor_role is null or not public.can_see_target('room',p_room) then return null; end if;
 select assigned_to into current_member from public.assignments where target_type='room' and target_id=p_room;
 select contract_id into project from public.up_rooms where room_id=p_room;
 lead:=public.room_team_lead(p_room);
 select coalesce(jsonb_agg(u.id order by u.full_name,u.id),'[]'::jsonb) into roster from public.app_users u
  left join public.team_workload_settings s on s.user_id=u.id where u.is_active
  and (actor_role in ('owner','manager') or (actor_role='team_lead' and u.role='team_member' and s.lead_id=actor));
 select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.full_name,u.email)) order by u.full_name,u.id),'[]'::jsonb)
  into observers from public.chat_observers o join public.app_users u on u.id=o.user_id
  where o.room_id=p_room and public.is_chat_observer(p_room,u.id);
 return jsonb_build_object('assignedTo',current_member,'leadId',lead,'contractId',project,
  'canAssign',actor_role in ('owner','manager') or (actor_role='team_lead' and lead=actor),
  'memberIds',roster,'observers',observers,'secondaryOnly',public.secondary_chat_only(p_room,actor));
end $$;

create or replace function public.set_chat_observer(p_room text,p_member uuid,p_enabled boolean,p_actor uuid,p_expected uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare actor_role public.app_role; project text; primary_member uuid; responsible uuid;
begin
 if current_user not in ('postgres','service_role') then raise exception 'Use the secondary assignment action' using errcode='42501'; end if;
 select role into actor_role from public.app_users where id=p_actor and is_active;
 if actor_role is null or actor_role not in ('owner','manager','team_lead') then raise exception 'Your role cannot assign chats' using errcode='42501'; end if;
 select contract_id into project from public.up_rooms where room_id=p_room;
 if not found then raise exception 'Chat unavailable. Refresh first'; end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(project,'room:'||p_room),0));
 perform 1 from public.up_rooms where room_id=p_room and contract_id is not distinct from project for update;
 if not found then raise exception 'Contract link changed. Refresh first'; end if;
 select assigned_to into primary_member from public.assignments where target_type='room' and target_id=p_room for update;
 if primary_member is distinct from p_expected then raise exception 'Primary assignment changed. Refresh first'; end if;
 responsible:=public.room_team_lead(p_room);
 if actor_role='team_lead' then
  if responsible is distinct from p_actor then raise exception 'Only the responsible team lead can assign secondary members' using errcode='42501'; end if;
  if p_enabled then
   perform 1 from public.app_users u join public.team_workload_settings s on s.user_id=u.id
    where u.id=p_member and u.is_active and u.role='team_member' and s.lead_id=p_actor for share of u,s;
   if not found then raise exception 'Choose an active member of your own team' using errcode='42501'; end if;
  end if;
 end if;
 if p_enabled then
  if primary_member is null then raise exception 'Choose the primary assignee first'; end if;
  if p_member=primary_member then raise exception 'The primary member cannot also be secondary'; end if;
  perform 1 from public.app_users where id=p_member and is_active for share;
  if not found then raise exception 'Choose an active member'; end if;
  insert into public.chat_observers(room_id,user_id,granted_by,lead_id)
   values(p_room,p_member,p_actor,case when actor_role='team_lead' then p_actor end)
   on conflict(room_id,user_id) do update set granted_by=excluded.granted_by,lead_id=excluded.lead_id;
 else
  delete from public.chat_observers where room_id=p_room and user_id=p_member;
 end if;
 insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
  values(p_actor,case when p_enabled then 'inbox.secondary_added' else 'inbox.secondary_removed' end,'room',p_room,
   jsonb_build_object('memberId',p_member,'primaryId',primary_member,'hoursCounted',false),true);
end $$;
revoke all on function public.set_chat_observer(text,uuid,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_chat_observer(text,uuid,boolean,uuid,uuid) to service_role;

create or replace function public.remove_primary_observer() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.target_type='room' then delete from public.chat_observers where room_id=new.target_id and user_id=new.assigned_to; end if;
 return new;
end $$;
drop trigger if exists assignments_remove_primary_observer on public.assignments;
create trigger assignments_remove_primary_observer after insert or update of assigned_to on public.assignments
 for each row execute function public.remove_primary_observer();

-- Prevent read-only observers bypassing the composer through a direct draft POST.
create or replace function public.guard_secondary_draft() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if public.secondary_chat_only(new.room_id,new.author_id) then
  raise exception 'Secondary access is view-only. Ask your team lead to make you primary before drafting a reply' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists outbound_drafts_secondary_guard on public.outbound_drafts;
create trigger outbound_drafts_secondary_guard before insert or update of body on public.outbound_drafts
 for each row execute function public.guard_secondary_draft();

-- Keep existing primary, workload, execution and billing formulas untouched.
-- Observers are deliberately absent from assignments/project_assignments.

-- Restrictive policies also cover direct REST writes, not only the hidden UI.
drop policy if exists secondary_notes_readonly on public.internal_notes;
-- Select stays available through the normal policies; only mutations restricted.
create policy secondary_notes_readonly on public.internal_notes as restrictive for insert to authenticated
 with check(target_type<>'room' or not public.secondary_chat_only(target_id));
drop policy if exists secondary_directions_readonly on public.message_directions;
create policy secondary_directions_readonly on public.message_directions as restrictive for insert to authenticated
 with check(not public.secondary_chat_only(room_id));
drop policy if exists secondary_directions_update_readonly on public.message_directions;
create policy secondary_directions_update_readonly on public.message_directions as restrictive for update to authenticated
 using(not public.secondary_chat_only(room_id)) with check(not public.secondary_chat_only(room_id));
drop policy if exists secondary_followups_readonly on public.room_followups;
create policy secondary_followups_readonly on public.room_followups as restrictive for insert to authenticated
 with check(not public.secondary_chat_only(room_id));
drop policy if exists secondary_followups_update_readonly on public.room_followups;
create policy secondary_followups_update_readonly on public.room_followups as restrictive for update to authenticated
 using(not public.secondary_chat_only(room_id)) with check(not public.secondary_chat_only(room_id));

create or replace function public.waive_room_reply(p_room_id text,p_waive boolean) returns boolean
language plpgsql security definer set search_path=public as $$
declare waiting timestamptz;
begin
 if not public.can_see_target('room',p_room_id) or public.secondary_chat_only(p_room_id) then
  raise exception 'No working access to this conversation' using errcode='42501';
 end if;
 select awaiting_since into waiting from public.room_reply_state where room_id=p_room_id;
 if waiting is null then return false; end if;
 if p_waive then
  update public.room_reply_state set waived_for=waiting,waived_by=auth.uid(),waived_at=now() where room_id=p_room_id;
 else
  update public.room_reply_state set waived_for=null,waived_by=null,waived_at=null where room_id=p_room_id;
 end if;
 return p_waive;
end $$;
