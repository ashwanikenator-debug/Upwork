begin;

-- Keep the existing trigger names so earlier migration replay remains safe.
-- Lock the recipient to serialize a grant against a concurrent role change.
create or replace function public.reject_team_member_profile_grant()
returns trigger language plpgsql security definer set search_path=public as $$
declare target_role text; target_active boolean;
begin
  select role::text,is_active into target_role,target_active
    from public.app_users where id=new.user_id for update;
  if target_role is null or target_role not in ('owner','manager') or not target_active then
    raise exception 'Only active owners and managers may receive whole-profile grants';
  end if;
  return new;
end $$;

create or replace function public.narrow_team_member_access()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.role::text not in ('owner','manager') then
    with removed as (
      delete from public.profile_grants where user_id=new.id returning *
    )
    insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
      select auth.uid(),'profile.grant_revoked','profile',profile_id::text,
        jsonb_build_object('userId',user_id,'canSend',can_send,
          'reason','role_no_longer_eligible','previousRole',old.role,'newRole',new.role),true
      from removed;
  end if;
  return new;
end $$;

-- Remove only whole-profile grants, never client/chat grants or assignments.
-- Audit each removed grant. A replay produces no duplicate removal events.
with removed as (
  delete from public.profile_grants pg using public.app_users u
    where u.id=pg.user_id and u.role::text not in ('owner','manager')
    returning pg.*
)
insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
  select null,'profile.grant_revoked','profile',profile_id::text,
    jsonb_build_object('userId',user_id,'canSend',can_send,
      'reason','management_only_profile_access'),true
  from removed;

revoke all on function public.reject_team_member_profile_grant() from public,anon,authenticated;
revoke all on function public.narrow_team_member_access() from public,anon,authenticated;
commit;
