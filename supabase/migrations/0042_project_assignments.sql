-- Portal ownership survives expiry of Upwork mirror rows.
create table if not exists public.project_assignments (
  contract_id text primary key,
  assigned_to uuid not null references public.app_users(id) on delete cascade,
  assigned_by uuid references public.app_users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.project_assignments enable row level security;
drop policy if exists project_assignments_read on public.project_assignments;
create policy project_assignments_read on public.project_assignments for select to authenticated
  using (public.is_staff() or (assigned_to = auth.uid() and public.app_user_role() is not null));
grant select on public.project_assignments to authenticated;
grant all on public.project_assignments to service_role;
alter table public.assignments add column if not exists project_contract_id text;

create or replace function public.assign_project(p_contract_id text, p_assigned_to uuid, p_actor_id uuid)
returns integer language plpgsql security invoker set search_path = public as $$
declare old_owner uuid; linked integer; project_title text; previous_chats jsonb;
begin
  if current_user not in ('postgres', 'service_role') then
    raise exception 'Use the project assignment action' using errcode='42501';
  end if;
  if not exists (select 1 from public.app_users where id=p_actor_id and is_active and role in ('owner','manager')) then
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

-- Sync can discover the chat after the project was assigned. Exact contract id only.
create or replace function public.sync_project_chat_assignment()
returns trigger language plpgsql security definer set search_path=public as $$
declare owner_id uuid; actor_id uuid;
begin
  if tg_op='UPDATE' and old.contract_id is distinct from new.contract_id then
    delete from public.assignments where target_type='room' and target_id=new.room_id and project_contract_id=old.contract_id;
  end if;
  select p.assigned_to,p.assigned_by into owner_id,actor_id from public.project_assignments p
    join public.app_users u on u.id=p.assigned_to and u.is_active where p.contract_id=new.contract_id;
  if owner_id is not null then
    insert into public.assignments(target_type,target_id,assigned_to,assigned_by,project_contract_id)
      values('room',new.room_id,owner_id,actor_id,new.contract_id)
      on conflict(target_type,target_id) do update set assigned_to=excluded.assigned_to,
        assigned_by=excluded.assigned_by,project_contract_id=excluded.project_contract_id
        where assignments.assigned_to is distinct from excluded.assigned_to
          or assignments.project_contract_id is distinct from excluded.project_contract_id;
    if found then
      insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
      values(null,'inbox.project_auto_assigned','room',new.room_id,
        jsonb_build_object('assignedTo',owner_id,'contractId',new.contract_id),true);
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists up_rooms_project_assignment on public.up_rooms;
create trigger up_rooms_project_assignment after insert or update of contract_id on public.up_rooms
  for each row execute function public.sync_project_chat_assignment();

-- Never resurrect ownership after deactivation/reactivation.
create or replace function public.clear_inactive_project_ownership()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.is_active and not new.is_active then
    delete from public.project_assignments where assigned_to=new.id;
    delete from public.assignments where assigned_to=new.id and project_contract_id is not null;
  end if;
  return new;
end;
$$;
drop trigger if exists app_users_project_ownership on public.app_users;
create trigger app_users_project_ownership after update of is_active on public.app_users
  for each row execute function public.clear_inactive_project_ownership();

-- A chat assigned through Projects cannot silently diverge via the old picker or REST.
create or replace function public.guard_project_chat_owner()
returns trigger language plpgsql security definer set search_path=public as $$
declare room_key text; contract_key text; owner_id uuid;
begin
  if tg_op='DELETE' then
    if old.target_type <> 'room' then return old; end if;
    room_key := old.target_id;
  else
    if new.target_type <> 'room' then return new; end if;
    room_key := new.target_id;
  end if;
  select contract_id into contract_key from public.up_rooms where room_id=room_key;
  if not found then
    if tg_op='INSERT' then contract_key := new.project_contract_id;
    else contract_key := old.project_contract_id; end if;
  end if;
  select p.assigned_to into owner_id from public.project_assignments p join public.app_users u on u.id=p.assigned_to and u.is_active where p.contract_id=contract_key;
  if owner_id is not null then
    if tg_op='DELETE' then raise exception 'Change this assignment from Projects; its linked chats are managed together'; end if;
    if new.assigned_to is distinct from owner_id then
      raise exception 'Change this assignment from Projects; its linked chats are managed together';
    end if;
    new.project_contract_id := contract_key;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists assignments_project_owner_guard on public.assignments;
create trigger assignments_project_owner_guard before insert or update or delete on public.assignments
  for each row execute function public.guard_project_chat_owner();

create or replace function public.revoke_member_access(p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  delete from public.project_assignments where assigned_to=p_user_id;
  delete from public.profile_grants where user_id=p_user_id;
  delete from public.room_grants where user_id=p_user_id;
  delete from public.assignments where assigned_to=p_user_id;
  update public.outbound_drafts set status='withdrawn' where author_id=p_user_id and status='pending';
  update public.upwork_profiles set connect_error='Connected by a member who has since been removed — review this profile.' where connected_by=p_user_id;
end;
$$;
