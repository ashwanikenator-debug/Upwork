-- A bidding manager may also perform bidding work; preserve reporting history.
create or replace function public.assign_bidding_profile(p_profile uuid,p_bidder uuid,p_handlers uuid[])
returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid; current_row public.bidding_profile_assignments; handlers uuid[];
begin
  if not public.is_owner() then raise exception 'Only portal owners can assign bidding profiles' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('bidding_profile:'||p_profile::text));
  if not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Choose a connected profile'; end if;
  if not exists(select 1 from public.bidding_members m join public.app_users u on u.id=m.user_id and u.is_active
    where m.user_id=p_bidder and m.bidding_role in ('bidder','manager')) then raise exception 'Choose an active bidder or bidding manager'; end if;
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
    manager_id:=case when exists(select 1 from public.bidding_members where user_id=a.bidder_id and bidding_role='manager') then a.bidder_id when parent.bidding_role='manager' then parent.user_id else parent.parent_id end;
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
notify pgrst,'reload schema';
