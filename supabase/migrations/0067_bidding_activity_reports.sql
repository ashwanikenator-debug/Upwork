-- Existing records retain their original recorded date unless explicitly edited.
alter table public.bidding_records add column if not exists occurred_on date;
create index if not exists bidding_records_activity_date on public.bidding_records((coalesce(occurred_on,(created_at at time zone 'Asia/Kolkata')::date)));
create or replace function public.save_bidding_record(p_id uuid,p_data jsonb,p_expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.bidding_profile_assignments; old public.bidding_records; target_handler uuid;
  event_date date; source_value text; stage_value text; manager_id uuid; lead_id uuid; parent public.bidding_members;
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
  event_date:=coalesce(nullif(p_data->>'occurredOn','')::date,old.occurred_on,(old.created_at at time zone 'Asia/Kolkata')::date,(now() at time zone 'Asia/Kolkata')::date);
  if event_date<date '2000-01-01' or event_date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose an activity date up to today' using errcode='22023'; end if;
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
  perform pg_advisory_xact_lock(hashtext('bidding_reference:'||a.profile_id::text||':'||coalesce(p_data->>'referenceUrl','')));
  if exists(select 1 from public.bidding_records where profile_id=a.profile_id and reference_url=p_data->>'referenceUrl' and id<>p_id) then
    raise exception 'This profile already has a record for this link' using errcode='23505';
  end if;
  if old.id is null then
    select p.* into parent from public.bidding_members b join public.bidding_members p on p.user_id=b.parent_id where b.user_id=a.bidder_id;
    manager_id:=case when exists(select 1 from public.bidding_members where user_id=a.bidder_id and bidding_role='manager') then a.bidder_id when parent.bidding_role='manager' then parent.user_id else parent.parent_id end;
    lead_id:=case when parent.bidding_role='team_lead' then parent.user_id end;
    insert into public.bidding_records(id,assignment_id,profile_id,primary_bidder_id,handler_id,manager_at_creation,lead_at_creation,
      source,stage,title,reference_url,client_name,notes,created_by,occurred_on)
    values(p_id,a.id,a.profile_id,a.bidder_id,target_handler,manager_id,lead_id,source_value,stage_value,
      trim(p_data->>'title'),p_data->>'referenceUrl',nullif(trim(p_data->>'clientName'),''),nullif(trim(p_data->>'notes'),''),auth.uid(),event_date);
  else
    update public.bidding_records set occurred_on=event_date,handler_id=target_handler,stage=stage_value,title=trim(p_data->>'title'),
      reference_url=p_data->>'referenceUrl',client_name=nullif(trim(p_data->>'clientName'),''),notes=nullif(trim(p_data->>'notes'),''),updated_at=clock_timestamp()
      where id=p_id;
  end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(auth.uid(),'bidding.record_saved','bidding_record',p_id::text,jsonb_build_object('source',source_value,'stage',stage_value,'handlerId',target_handler,'occurredOn',event_date),true);
  return p_id;
end;
$$;

-- Run as the caller: existing record RLS controls every aggregate and filter.
create or replace function public.bidding_activity_report(p_from date,p_to date,p_group text default 'manager',p_profile uuid default null,p_manager uuid default null,p_person uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Choose a date range of up to 366 days' using errcode='22023'; end if;
 if p_group is null or p_group not in ('manager','bidder','handler','profile','day') then raise exception 'Choose a report grouping' using errcode='22023'; end if;
 with visible as materialized (
  select *,coalesce(occurred_on,(created_at at time zone 'Asia/Kolkata')::date) as activity_date
  from public.bidding_records r
  where coalesce(occurred_on,(created_at at time zone 'Asia/Kolkata')::date) between p_from and p_to
    and (p_profile is null or r.profile_id=p_profile)
    and (p_manager is null or r.manager_at_creation=p_manager)
    and (p_person is null or r.primary_bidder_id=p_person or r.handler_id=p_person)
 ), grouped as (
  select case p_group when 'manager' then manager_at_creation::text when 'bidder' then primary_bidder_id::text when 'handler' then handler_id::text when 'profile' then profile_id::text else activity_date::text end as key,
    count(*) as total,
    count(*) filter(where source='bid' and stage<>'draft') as bids,
    count(*) filter(where source='invitation' and stage<>'draft') as invitations,
    count(*) filter(where source='direct_enquiry' and stage<>'draft') as direct_messages,
    count(*) filter(where stage='draft') as drafts,
    count(*) filter(where stage='responded') as replied,
    count(*) filter(where stage='offer') as offers,
    count(*) filter(where stage='won') as wins
  from visible group by 1
 ), totals as (
  select count(*) as total,
    count(*) filter(where source='bid' and stage<>'draft') as bids,
    count(*) filter(where source='invitation' and stage<>'draft') as invitations,
    count(*) filter(where source='direct_enquiry' and stage<>'draft') as direct_messages,
    count(*) filter(where stage='draft') as drafts,
    count(*) filter(where stage='responded') as replied,
    count(*) filter(where stage='offer') as offers,
    count(*) filter(where stage='won') as wins,
    count(*) filter(where occurred_on is null) as logged_date_fallback
  from visible
 ) select jsonb_build_object('totals',(select to_jsonb(t) from totals t),'rows',coalesce((select jsonb_agg(to_jsonb(g)) from (select * from grouped order by total desc,key nulls last limit 500) g),'[]'::jsonb),'truncated',(select count(*)>500 from grouped)) into result;
 return result;
end;
$$;
revoke all on function public.bidding_activity_report(date,date,text,uuid,uuid,uuid) from public,anon;
grant execute on function public.bidding_activity_report(date,date,text,uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
