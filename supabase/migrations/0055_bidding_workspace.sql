-- Bidding reporting is independent of client-delivery roles and assignments.
create table if not exists public.bidding_members (
  user_id uuid primary key references public.app_users(id),
  bidding_role text not null check (bidding_role in ('manager','team_lead','bidder')),
  parent_id uuid references public.bidding_members(user_id),
  updated_by uuid references public.app_users(id),
  updated_at timestamptz not null default now(),
  check (user_id is distinct from parent_id),
  check ((bidding_role='manager') = (parent_id is null))
);
create index if not exists bidding_members_parent on public.bidding_members(parent_id);
alter table public.bidding_members enable row level security;

create or replace function public.can_view_bidding_member(p_target uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_owner() or (
    exists(select 1 from public.app_users where id=auth.uid() and is_active)
    and exists(
      select 1 from public.bidding_members t
      join public.app_users tu on tu.id=t.user_id and tu.is_active
      join public.bidding_members viewer on viewer.user_id=auth.uid()
      left join public.bidding_members tp on tp.user_id=t.parent_id
      left join public.bidding_members vp on vp.user_id=viewer.parent_id
      where t.user_id=p_target
      and (t.user_id=viewer.user_id or t.parent_id=viewer.user_id or tp.parent_id=viewer.user_id
        or viewer.parent_id=t.user_id or vp.parent_id=t.user_id)
    )
  );
$$;
revoke all on function public.can_view_bidding_member(uuid) from public;
grant execute on function public.can_view_bidding_member(uuid) to authenticated, service_role;
drop policy if exists bidding_members_read on public.bidding_members;
create policy bidding_members_read on public.bidding_members for select to authenticated
  using (public.can_view_bidding_member(user_id));
grant select on public.bidding_members to authenticated;
grant all on public.bidding_members to service_role;

create or replace function public.set_bidding_member(p_user_id uuid,p_role text,p_parent_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare expected_parent text; previous_row jsonb;
begin
  if not public.is_owner() then raise exception 'Only portal owners can set bidding reporting' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('bidding_reporting'));
  if p_role is null or p_role not in ('manager','team_lead','bidder') then raise exception 'Choose a bidding role'; end if;
  if not exists(select 1 from public.app_users where id=p_user_id and is_active) then raise exception 'Choose an active portal account'; end if;
  expected_parent:=case p_role when 'team_lead' then 'manager' when 'bidder' then 'team_lead' end;
  if p_role='manager' and p_parent_id is not null then raise exception 'Managers report to portal owners'; end if;
  if expected_parent is not null and (p_parent_id is null or p_parent_id=p_user_id or not exists(
    select 1 from public.bidding_members m join public.app_users u on u.id=m.user_id and u.is_active
    where m.user_id=p_parent_id and m.bidding_role=expected_parent
  )) then raise exception 'Choose an active bidding %',expected_parent; end if;
  if exists(select 1 from public.bidding_members where parent_id=p_user_id and
    not ((p_role='manager' and bidding_role='team_lead') or (p_role='team_lead' and bidding_role='bidder')))
    then raise exception 'Reassign this person''s team before changing their bidding role'; end if;
  select to_jsonb(m) into previous_row from public.bidding_members m where user_id=p_user_id;
  insert into public.bidding_members(user_id,bidding_role,parent_id,updated_by)
    values(p_user_id,p_role,p_parent_id,auth.uid())
    on conflict(user_id) do update set bidding_role=excluded.bidding_role,parent_id=excluded.parent_id,
      updated_by=excluded.updated_by,updated_at=now();
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(auth.uid(),'bidding.reporting_changed','user',p_user_id::text,
      jsonb_build_object('previous',previous_row,'role',p_role,'parentId',p_parent_id),true);
end;
$$;
revoke all on function public.set_bidding_member(uuid,text,uuid) from public;
grant execute on function public.set_bidding_member(uuid,text,uuid) to authenticated;
notify pgrst, 'reload schema';
