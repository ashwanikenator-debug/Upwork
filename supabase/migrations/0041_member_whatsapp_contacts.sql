-- Phone numbers are private roster data, not fields on the broadly readable app_users table.
create table if not exists public.member_contacts (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  whatsapp_phone text check (whatsapp_phone is null or whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'),
  updated_by uuid references public.app_users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.member_contacts enable row level security;
drop policy if exists member_contacts_staff_read on public.member_contacts;
create policy member_contacts_staff_read on public.member_contacts
  for select to authenticated using (
    public.is_staff() or (user_id = auth.uid() and public.app_user_role() = 'team_lead')
  );
grant select on public.member_contacts to authenticated;
grant all on public.member_contacts to service_role;

-- Name, role (when creating) and number save together. No auth metadata copies of phone numbers.
create or replace function public.save_member_details(
  p_user_id uuid, p_full_name text, p_whatsapp_phone text,
  p_actor_id uuid, p_role public.app_role default null
)
returns void language plpgsql security invoker set search_path = public as $$
declare
  actor_role public.app_role;
  old_phone text;
  old_name text;
begin
  -- deploy grants EXECUTE broadly, so enforce this even when called directly over REST.
  if current_user not in ('service_role', 'postgres') then
    raise exception 'Use the member management action' using errcode = '42501';
  end if;
  select role into actor_role from public.app_users where id = p_actor_id and is_active;
  if actor_role is null or not (
    actor_role in ('owner', 'manager') or
    (actor_role = 'team_lead' and p_actor_id = p_user_id and p_full_name is null and p_role is null)
  ) then
    raise exception 'Not allowed to edit this member' using errcode = '42501';
  end if;
  if p_role = 'owner' and actor_role <> 'owner' then
    raise exception 'Only owners can create owners' using errcode = '42501';
  end if;
  if p_full_name is not null and length(trim(p_full_name)) not between 1 and 120 then
    raise exception 'Name must contain 1 to 120 characters';
  end if;
  select full_name into old_name from public.app_users where id = p_user_id for update;
  if not found then raise exception 'Member not found'; end if;
  select whatsapp_phone into old_phone from public.member_contacts where user_id = p_user_id;
  if p_full_name is not null or p_role is not null then
    update public.app_users
      set full_name = coalesce(trim(p_full_name), full_name), role = coalesce(p_role, role)
      where id = p_user_id;
  end if;
  insert into public.member_contacts (user_id, whatsapp_phone, updated_by)
    values (p_user_id, p_whatsapp_phone, p_actor_id)
    on conflict (user_id) do update set
      whatsapp_phone = excluded.whatsapp_phone, updated_by = excluded.updated_by, updated_at = now();
  -- Audit and update commit together: an audit failure rolls the change back.
  -- Mask digits in the shared activity feed; full numbers stay in member_contacts.
  if old_phone is distinct from p_whatsapp_phone then
    insert into public.activity_log (actor_id, action, target_type, target_id, payload, succeeded)
    values (p_actor_id, 'team.whatsapp_updated', 'user', p_user_id::text,
      jsonb_build_object(
        'change', case when old_phone is null then 'added' when p_whatsapp_phone is null then 'removed' else 'changed' end,
        'before', case when old_phone is null then null else '***' || right(old_phone, 4) end,
        'after', case when p_whatsapp_phone is null then null else '***' || right(p_whatsapp_phone, 4) end
      ), true);
  end if;
  if p_full_name is not null and old_name is distinct from trim(p_full_name) then
    insert into public.activity_log (actor_id, action, target_type, target_id, payload, succeeded)
    values (p_actor_id, 'team.member_renamed', 'user', p_user_id::text,
      jsonb_build_object('before', old_name, 'after', trim(p_full_name)), true);
  end if;
end;
$$;
revoke all on function public.save_member_details(uuid, text, text, uuid, public.app_role) from public;
grant execute on function public.save_member_details(uuid, text, text, uuid, public.app_role) to service_role;
