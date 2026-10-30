-- New bidding identities start without client-management privileges.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path=public as $$
declare is_first boolean;
begin
  select count(*)=0 into is_first from public.app_users;
  insert into public.app_users(id,email,full_name,avatar_url,role)
  values(new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url',case when is_first then 'owner'::public.app_role
      when new.raw_user_meta_data->>'workspace'='bidding' then 'bidding_only'::public.app_role
      else 'bidder'::public.app_role end)
  on conflict(id) do nothing;
  return new;
end;
$$;
-- Keep the client directory private from bidding-only identities.
drop policy if exists bidding_directory_boundary on public.app_users;
create policy bidding_directory_boundary on public.app_users as restrictive for select to authenticated
using (public.app_user_role() is distinct from 'bidding_only'::public.app_role or id=auth.uid());

create or replace function public.onboard_bidding_member(p_user_id uuid,p_role text,p_parent_id uuid,p_phone text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_owner() then raise exception 'Only owners can add bidding people' using errcode='42501'; end if;
  if p_phone is not null and p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Invalid WhatsApp number'; end if;
  perform public.set_bidding_member(p_user_id,p_role,p_parent_id);
  -- No client role, password or profile access is changed here.
  if p_phone is not null then
    insert into public.member_contacts(user_id,whatsapp_phone,updated_by)
    values(p_user_id,p_phone,auth.uid()) on conflict(user_id) do update set
      whatsapp_phone=excluded.whatsapp_phone,updated_by=excluded.updated_by,updated_at=now();
  end if;
end;
$$;
revoke all on function public.onboard_bidding_member(uuid,text,uuid,text) from public;
grant execute on function public.onboard_bidding_member(uuid,text,uuid,text) to authenticated;

-- Bidding onboarding must not become an alternate route to client chats.
create or replace function public.guard_bidding_client_grant()
returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid;
begin
  if TG_TABLE_NAME='assignments' then recipient:=new.assigned_to;
  else recipient:=new.user_id; end if;
  if exists(select 1 from public.app_users where id=recipient and role='bidding_only') then
    raise exception 'Bidding-only accounts cannot receive client assignments or grants';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_bidding_client_grant on public.room_grants;
create trigger guard_bidding_client_grant before insert or update on public.room_grants
for each row execute function public.guard_bidding_client_grant();
drop trigger if exists guard_bidding_client_grant on public.profile_grants;
create trigger guard_bidding_client_grant before insert or update on public.profile_grants
for each row execute function public.guard_bidding_client_grant();
drop trigger if exists guard_bidding_client_grant on public.assignments;
create trigger guard_bidding_client_grant before insert or update on public.assignments
for each row execute function public.guard_bidding_client_grant();
drop trigger if exists guard_bidding_client_grant on public.chat_observers;
create trigger guard_bidding_client_grant before insert or update on public.chat_observers
for each row execute function public.guard_bidding_client_grant();
notify pgrst, 'reload schema';
