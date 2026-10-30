-- Portal-owned bidding records. These grants never grant client Inbox access.
create table if not exists public.bidding_profile_assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.upwork_profiles(id),
  bidder_id uuid not null references public.app_users(id),
  handler_ids uuid[] not null default '{}',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  assigned_by uuid not null references public.app_users(id),
  check (ends_at is null or ends_at>=starts_at)
);
create unique index if not exists bidding_profile_current on public.bidding_profile_assignments(profile_id) where ends_at is null;
create index if not exists bidding_profile_bidder on public.bidding_profile_assignments(bidder_id);
alter table public.bidding_profile_assignments enable row level security;

create table if not exists public.bidding_records (
  id uuid primary key,
  assignment_id uuid not null references public.bidding_profile_assignments(id),
  profile_id uuid not null references public.upwork_profiles(id),
  primary_bidder_id uuid not null references public.app_users(id),
  handler_id uuid not null references public.app_users(id),
  manager_at_creation uuid references public.app_users(id),
  lead_at_creation uuid references public.app_users(id),
  source text not null check (source in ('bid','invitation','direct_enquiry')),
  stage text not null check (stage in ('draft','received','submitted','responded','offer','won','lost','withdrawn')),
  title text not null check (length(trim(title)) between 1 and 240),
  reference_url text not null check (length(reference_url) between 10 and 1500 and reference_url ~ '^https://(www\.)?upwork\.com/'),
  client_name text check (length(client_name)<=160),
  notes text check (length(notes)<=5000),
  created_by uuid not null references public.app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id,source,reference_url)
);
create index if not exists bidding_records_bidder_date on public.bidding_records(primary_bidder_id,created_at desc);
create index if not exists bidding_records_handler_date on public.bidding_records(handler_id,created_at desc);
alter table public.bidding_records enable row level security;

-- Downward reporting only: seeing a manager in the team selector does NOT
-- permit a bidder to read that manager's other people's records.
create or replace function public.can_manage_bidding_person(p_target uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_owner() or (
    exists(select 1 from public.app_users where id=auth.uid() and is_active)
    and exists(
      with recursive team as (
        select m.user_id from public.bidding_members m where m.user_id=auth.uid()
        union
        select m.user_id from public.bidding_members m join team t on m.parent_id=t.user_id
      ) select 1 from team where user_id=p_target
    )
  );
$$;
revoke all on function public.can_manage_bidding_person(uuid) from public;
grant execute on function public.can_manage_bidding_person(uuid) to authenticated;

create or replace function public.can_view_bidding_assignment(p_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_owner() or exists(
    select 1 from public.bidding_profile_assignments a where a.id=p_id and (
      public.can_manage_bidding_person(a.bidder_id) or
      exists(select 1 from unnest(a.handler_ids) h where public.can_manage_bidding_person(h))
    )
  );
$$;
revoke all on function public.can_view_bidding_assignment(uuid) from public;
grant execute on function public.can_view_bidding_assignment(uuid) to authenticated;

drop policy if exists bidding_assignments_read on public.bidding_profile_assignments;
create policy bidding_assignments_read on public.bidding_profile_assignments for select to authenticated
  using(public.can_view_bidding_assignment(id));
drop policy if exists bidding_records_read on public.bidding_records;
create policy bidding_records_read on public.bidding_records for select to authenticated
  using(public.can_manage_bidding_person(primary_bidder_id) or public.can_manage_bidding_person(handler_id));
grant select on public.bidding_profile_assignments,public.bidding_records to authenticated;
grant all on public.bidding_profile_assignments,public.bidding_records to service_role;

-- Return only names and IDs required by bidding; never credentials or the SEO directory.
create or replace function public.bidding_tracker_options()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'connected',p.revoked_at is null) order by p.label)
      from public.upwork_profiles p where
      (public.is_owner() and p.revoked_at is null) or exists(
        select 1 from public.bidding_profile_assignments a where a.profile_id=p.id and public.can_view_bidding_assignment(a.id)
      )), '[]'::jsonb),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.full_name,u.email),'active',u.is_active,'role',m.bidding_role,'parentId',m.parent_id) order by u.full_name,u.email)
      from public.bidding_members m join public.app_users u on u.id=m.user_id
      where public.can_manage_bidding_person(u.id) or exists(
        select 1 from public.bidding_profile_assignments a where public.can_view_bidding_assignment(a.id)
        and (a.bidder_id=u.id or u.id=any(a.handler_ids))
      )), '[]'::jsonb)
  );
$$;
revoke all on function public.bidding_tracker_options() from public;
grant execute on function public.bidding_tracker_options() to authenticated;

create or replace function public.assign_bidding_profile(p_profile uuid,p_bidder uuid,p_handlers uuid[])
returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid; current_row public.bidding_profile_assignments; handlers uuid[];
begin
  if not public.is_owner() then raise exception 'Only portal owners can assign bidding profiles' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('bidding_profile:'||p_profile::text));
  if not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Choose a connected profile'; end if;
  if not exists(select 1 from public.bidding_members m join public.app_users u on u.id=m.user_id and u.is_active
    where m.user_id=p_bidder and m.bidding_role='bidder') then raise exception 'Choose an active bidder'; end if;
  select coalesce(array_agg(distinct h order by h),'{}'::uuid[]) into handlers from unnest(coalesce(p_handlers,'{}'::uuid[])) h;
  if cardinality(handlers)>50 or exists(select 1 from unnest(handlers) h where not exists(
    select 1 from public.bidding_members m join public.app_users u on u.id=m.user_id and u.is_active where m.user_id=h
  )) then raise exception 'Choose active bidding people as enquiry handlers'; end if;
  select * into current_row from public.bidding_profile_assignments where profile_id=p_profile and ends_at is null for update;
  if current_row.bidder_id=p_bidder and current_row.handler_ids=handlers then return current_row.id; end if;
  update public.bidding_profile_assignments set ends_at=now() where id=current_row.id;
  insert into public.bidding_profile_assignments(profile_id,bidder_id,handler_ids,assigned_by)
    values(p_profile,p_bidder,handlers,auth.uid()) returning id into result;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(auth.uid(),'bidding.profile_assigned','profile',p_profile::text,jsonb_build_object('assignmentId',result,'bidderId',p_bidder,'handlers',handlers),true);
  return result;
end;
$$;
revoke all on function public.assign_bidding_profile(uuid,uuid,uuid[]) from public;
grant execute on function public.assign_bidding_profile(uuid,uuid,uuid[]) to authenticated;

create or replace function public.save_bidding_record(p_id uuid,p_data jsonb,p_expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.bidding_profile_assignments; old public.bidding_records; target_handler uuid;
  source_value text; stage_value text; manager_id uuid; lead_id uuid; parent public.bidding_members;
begin
  if not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Sign in to continue' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('bidding_record:'||p_id::text));
  select * into old from public.bidding_records where id=p_id for update;
  if old.id is not null then
    if not (public.can_manage_bidding_person(old.primary_bidder_id) or public.can_manage_bidding_person(old.handler_id))
      then raise exception 'This record is outside your bidding team' using errcode='42501'; end if;
    -- Idempotent retry after an uncertain create response: do not create twice.
    if p_expected_updated_at is null then
      if old.created_by=auth.uid() then return old.id; end if;
      raise exception 'Refresh before editing this record';
    end if;
    if old.updated_at<>p_expected_updated_at then raise exception 'Someone updated this record. Refresh before editing.'; end if;
    select * into a from public.bidding_profile_assignments where id=old.assignment_id;
  else
    if p_expected_updated_at is not null then raise exception 'Record not found'; end if;
    select * into a from public.bidding_profile_assignments where profile_id=(p_data->>'profileId')::uuid and ends_at is null;
    if a.id is null or not public.can_view_bidding_assignment(a.id) then raise exception 'Choose an assigned bidding profile' using errcode='42501'; end if;
    if not exists(select 1 from public.upwork_profiles where id=a.profile_id and revoked_at is null) then raise exception 'This profile is disconnected'; end if;
  end if;
  target_handler:=(p_data->>'handlerId')::uuid;
  source_value:=p_data->>'source'; stage_value:=p_data->>'stage';
  if source_value not in ('bid','invitation','direct_enquiry') or source_value is null then raise exception 'Choose a record type'; end if;
  if source_value='bid' and stage_value='received' then raise exception 'Received applies to invitations and direct enquiries'; end if;
  if old.id is not null and (source_value<>old.source or (p_data->>'profileId')::uuid<>old.profile_id) then raise exception 'Record source and profile cannot be changed'; end if;
  if target_handler is distinct from old.handler_id and not (public.is_owner() or public.can_manage_bidding_person(target_handler)) then raise exception 'Choose a handler within your team' using errcode='42501'; end if;
  if target_handler is null or (target_handler<>a.bidder_id and not (target_handler=any(a.handler_ids)))
    or (target_handler is distinct from old.handler_id and not exists(select 1 from public.app_users where id=target_handler and is_active))
    then raise exception 'Choose the primary bidder or a designated enquiry handler'; end if;
  if source_value='bid' and target_handler<>a.bidder_id then raise exception 'Bids are recorded under the primary bidder'; end if;
  if old.id is null then
    select p.* into parent from public.bidding_members b join public.bidding_members p on p.user_id=b.parent_id where b.user_id=a.bidder_id;
    manager_id:=case when parent.bidding_role='manager' then parent.user_id else parent.parent_id end;
    lead_id:=case when parent.bidding_role='team_lead' then parent.user_id end;
    insert into public.bidding_records(id,assignment_id,profile_id,primary_bidder_id,handler_id,manager_at_creation,lead_at_creation,
      source,stage,title,reference_url,client_name,notes,created_by)
    values(p_id,a.id,a.profile_id,a.bidder_id,target_handler,manager_id,lead_id,source_value,stage_value,
      trim(p_data->>'title'),p_data->>'referenceUrl',nullif(trim(p_data->>'clientName'),''),nullif(trim(p_data->>'notes'),''),auth.uid());
  else
    update public.bidding_records set handler_id=target_handler,stage=stage_value,title=trim(p_data->>'title'),
      reference_url=p_data->>'referenceUrl',client_name=nullif(trim(p_data->>'clientName'),''),notes=nullif(trim(p_data->>'notes'),''),updated_at=clock_timestamp()
      where id=p_id;
  end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(auth.uid(),'bidding.record_saved','bidding_record',p_id::text,jsonb_build_object('source',source_value,'stage',stage_value,'handlerId',target_handler),true);
  return p_id;
end;
$$;
revoke all on function public.save_bidding_record(uuid,jsonb,timestamptz) from public;
grant execute on function public.save_bidding_record(uuid,jsonb,timestamptz) to authenticated;
notify pgrst, 'reload schema';
