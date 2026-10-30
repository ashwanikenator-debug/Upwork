-- Bidding managers connect profiles and access only their own connected chats.
create table if not exists public.bidding_profile_connections (
  profile_id uuid primary key references public.upwork_profiles(id) on delete cascade,
  manager_id uuid not null references public.app_users(id),
  created_at timestamptz not null default now()
);
create index if not exists bidding_profile_connection_manager on public.bidding_profile_connections(manager_id);
alter table public.bidding_profile_connections enable row level security;
grant select on public.bidding_profile_connections to authenticated;
grant all on public.bidding_profile_connections to service_role;
drop policy if exists bidding_connections_read on public.bidding_profile_connections;
create policy bidding_connections_read on public.bidding_profile_connections for select to authenticated using (
  public.is_owner() or (manager_id=auth.uid() and exists(
    select 1 from public.bidding_members m join public.app_users u on u.id=m.user_id and u.is_active
    where m.user_id=auth.uid() and m.bidding_role='manager'
  ))
);

create or replace function public.can_connect_bidding_profile()
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_owner() or exists(select 1 from public.bidding_members m
    join public.app_users u on u.id=m.user_id and u.is_active
    where m.user_id=auth.uid() and m.bidding_role='manager');
$$;
revoke all on function public.can_connect_bidding_profile() from public;
grant execute on function public.can_connect_bidding_profile() to authenticated;

-- Called only after OAuth code exchange on the server. Ciphertext never passes
-- through the browser. Store connection and bidding ownership atomically.
create or replace function public.store_bidding_profile(p_actor uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare existing uuid; result uuid; owner_actor boolean;
begin
  if current_setting('role',true)<>'service_role' then raise exception 'Server-only connection operation' using errcode='42501'; end if;
  select role='owner' into owner_actor from public.app_users where id=p_actor and is_active;
  if owner_actor is null or not (owner_actor or exists(select 1 from public.bidding_members where user_id=p_actor and bidding_role='manager'))
    then raise exception 'Only active owners or bidding managers can connect profiles' using errcode='42501'; end if;
  if nullif(trim(p_data->>'label'),'') is null or length(p_data->>'label')>120 or nullif(p_data->>'org_uid','') is null
    or nullif(p_data->>'upwork_user_id','') is null then raise exception 'Profile identity is incomplete'; end if;
  perform pg_advisory_xact_lock(hashtext('bidding_connect:'||(p_data->>'org_uid')||':'||(p_data->>'upwork_user_id')));
  select id into existing from public.upwork_profiles where org_uid=p_data->>'org_uid' and upwork_user_id=p_data->>'upwork_user_id' for update;
  if existing is not null and not owner_actor and not exists(
    select 1 from public.bidding_profile_connections where profile_id=existing and manager_id=p_actor
  ) then raise exception 'This profile is already connected. Ask a portal owner to review its bidding assignment.' using errcode='42501'; end if;
  insert into public.upwork_profiles(label,upwork_user_name,upwork_user_id,org_uid,org_name,org_role,connected_by,
    access_token_ct,access_token_iv,access_token_tag,refresh_token_ct,refresh_token_iv,refresh_token_tag,
    key_version,access_token_expires_at,refresh_after,refreshed_at)
  values(p_data->>'label',p_data->>'upwork_user_name',p_data->>'upwork_user_id',p_data->>'org_uid',p_data->>'org_name',p_data->>'org_role',p_actor,
    p_data->>'access_token_ct',p_data->>'access_token_iv',p_data->>'access_token_tag',p_data->>'refresh_token_ct',p_data->>'refresh_token_iv',p_data->>'refresh_token_tag',
    (p_data->>'key_version')::integer,(p_data->>'access_token_expires_at')::timestamptz,(p_data->>'refresh_after')::timestamptz,(p_data->>'refreshed_at')::timestamptz)
  on conflict(org_uid,upwork_user_id) do update set label=excluded.label,upwork_user_name=excluded.upwork_user_name,
    org_name=excluded.org_name,org_role=excluded.org_role,access_token_ct=excluded.access_token_ct,access_token_iv=excluded.access_token_iv,
    access_token_tag=excluded.access_token_tag,refresh_token_ct=excluded.refresh_token_ct,refresh_token_iv=excluded.refresh_token_iv,
    refresh_token_tag=excluded.refresh_token_tag,key_version=excluded.key_version,access_token_expires_at=excluded.access_token_expires_at,
    refresh_after=excluded.refresh_after,refreshed_at=excluded.refreshed_at,connect_error=null,revoked_at=null,consecutive_failures=0,circuit_open_until=null
    where owner_actor or exists(select 1 from public.bidding_profile_connections c where c.profile_id=upwork_profiles.id and c.manager_id=p_actor)
  returning id into result;
  if result is null then raise exception 'This profile is already connected. Ask a portal owner to review its bidding assignment.' using errcode='42501'; end if;
  if not owner_actor then
    insert into public.bidding_profile_connections(profile_id,manager_id) values(result,p_actor) on conflict(profile_id) do nothing;
  end if;
  return result;
end;
$$;
revoke all on function public.store_bidding_profile(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.store_bidding_profile(uuid,jsonb) to service_role;

create or replace function public.bidding_tracker_options()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'connected',p.revoked_at is null) order by p.label)
      from public.upwork_profiles p where
      (public.is_owner() and p.revoked_at is null) or exists(
        select 1 from public.bidding_profile_assignments a where a.profile_id=p.id and public.can_view_bidding_assignment(a.id)
      ) or (public.can_connect_bidding_profile() and exists(
        select 1 from public.bidding_profile_connections c where c.profile_id=p.id and c.manager_id=auth.uid()
      ))), '[]'::jsonb),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.full_name,u.email),'active',u.is_active,'role',m.bidding_role,'parentId',m.parent_id) order by u.full_name,u.email)
      from public.bidding_members m join public.app_users u on u.id=m.user_id
      where public.can_manage_bidding_person(u.id) or exists(
        select 1 from public.bidding_profile_assignments a where public.can_view_bidding_assignment(a.id)
        and (a.bidder_id=u.id or u.id=any(a.handler_ids))
      )), '[]'::jsonb)
  );
$$;
notify pgrst, 'reload schema';

-- Derived access follows active manager membership; no global role or legacy grant changes.
create or replace function public.bidding_chat_profile_ids(p_user uuid default auth.uid()) returns setof uuid
language sql stable security definer set search_path=public as $$
 select c.profile_id from public.bidding_profile_connections c
 join public.bidding_members m on m.user_id=c.manager_id and m.bidding_role='manager'
 join public.app_users u on u.id=m.user_id and u.is_active
 join public.upwork_profiles p on p.id=c.profile_id and p.revoked_at is null
 where c.manager_id=p_user and (p_user=auth.uid() or public.is_owner() or current_setting('role',true)='service_role');
$$;
create or replace function public.has_bidding_chat_access() returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.bidding_chat_profile_ids());
$$;
revoke all on function public.has_bidding_chat_access() from public;
grant execute on function public.has_bidding_chat_access() to authenticated;

create or replace function public.profiles_for_room(p_room_id text,p_user_id uuid default auth.uid())
returns table(profile_id uuid,can_send boolean) language sql stable security definer set search_path=public as $$
 select pg.profile_id,pg.can_send from public.profile_grants pg join public.room_profiles rp on rp.profile_id=pg.profile_id
  join public.app_users u on u.id=pg.user_id and u.is_active where pg.user_id=p_user_id and rp.room_id=p_room_id
 union select rg.profile_id,rg.can_send from public.room_grants rg join public.app_users u on u.id=rg.user_id and u.is_active
  where rg.user_id=p_user_id and rg.room_id=p_room_id
 union select rp.profile_id,true from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
  where rp.room_id=p_room_id and public.room_team_lead(p_room_id)=p_user_id
 union select rp.profile_id,false from public.room_profiles rp join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
  where rp.room_id=p_room_id and public.is_chat_observer(p_room_id,p_user_id)
 union select rp.profile_id,true from public.room_profiles rp
 where rp.room_id=p_room_id and rp.profile_id in (select public.bidding_chat_profile_ids(p_user_id));
$$;

create or replace function public.visible_room_ids(p_user_id uuid default auth.uid()) returns setof text
language plpgsql stable security definer set search_path=public as $$
begin
 if public.inbox_scope()='all' then
   return query select r.room_id from public.up_rooms r;
   return;
 end if;
 return query
  select rp.room_id from public.room_profiles rp join public.profile_grants pg on pg.profile_id=rp.profile_id
    join public.app_users u on u.id=pg.user_id and u.is_active where pg.user_id=p_user_id
  union select rg.room_id from public.room_grants rg join public.app_users u on u.id=rg.user_id and u.is_active where rg.user_id=p_user_id
  union select a.target_id from public.assignments a where a.target_type='room' and a.assigned_to=p_user_id
    and public.inbox_scope() in ('assigned','assigned_or_unassigned')
  union select r.room_id from public.up_rooms r where public.inbox_scope()='assigned_or_unassigned'
    and not exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=r.room_id)
  union select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id
  union select o.room_id from public.chat_observers o where o.user_id=p_user_id and public.is_chat_observer(o.room_id,p_user_id)
  union select rp.room_id from public.room_profiles rp where rp.profile_id in (select public.bidding_chat_profile_ids(p_user_id));
end;
$$;

create or replace function public.visible_profile_ids(p_user_id uuid default auth.uid())
returns setof uuid language plpgsql stable security definer set search_path=public as $$
begin
  if public.is_staff() then
    return query select p.id from public.upwork_profiles p where p.revoked_at is null;
    return;
  end if;
  return query
  with accessible_rooms as materialized (
    select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id
    union select a.target_id from public.assignments a where a.target_type='room' and a.assigned_to=p_user_id
    union select o.room_id from public.chat_observers o where o.user_id=p_user_id and public.is_chat_observer(o.room_id,p_user_id)
  ), granted_profiles as (
    select public.bidding_chat_profile_ids(p_user_id) as profile_id
    union select g.profile_id from public.profile_grants g where g.user_id=p_user_id
    union select g.profile_id from public.room_grants g where g.user_id=p_user_id
    union select rp.profile_id from public.room_profiles rp join accessible_rooms a on a.room_id=rp.room_id
  )
  select p.id from public.upwork_profiles p join granted_profiles g on g.profile_id=p.id where p.revoked_at is null;
end;
$$;
notify pgrst, 'reload schema';
