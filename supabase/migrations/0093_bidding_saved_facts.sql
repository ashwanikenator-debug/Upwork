begin;

-- Reporting facts must outlive the short-lived inbox cache. Reuse observations
-- already collected by inbox sync; this function never requests Upwork data.
-- Deliberately do not create complete-history/Connects/direct-enquiry coverage.
create or replace function public.refresh_bidding_saved_facts()
returns jsonb language plpgsql security definer set search_path=public as $$
declare proposals_saved integer:=0; contracts_saved integer:=0;
begin
 if current_setting('role',true) is distinct from 'service_role'
    and not (coalesce(current_setting('role',true),'none') in ('none','') and session_user='postgres') then
  raise exception 'Service role required' using errcode='42501';
 end if;
 if not pg_try_advisory_xact_lock(hashtext('bidding-saved-facts')) then
  return jsonb_build_object('proposals',0,'contracts',0);
 end if;

 insert into public.bidding_upwork_items as old
 (profile_id,entity_key,source,source_kind,source_id,job_id,room_id,title,reference_url,occurred_at,date_basis,upstream_status,source_evidence,source_verified,fetched_at)
 select p.id,'proposal:'||c.proposal_id,
  case when c.status='Activated' then 'invitation' else 'bid' end,
  'proposal',c.proposal_id,c.job_id,null,c.job_title,null,c.created_at_upwork,'proposal_created',c.status,
  case when c.status='Activated' then 'Upwork invitation-accepted status; saved observation, not a complete history scan'
   else 'Saved proposal observation; original bid/invitation source is unavailable and history is incomplete' end,
  c.status='Activated',c.fetched_at
 from public.up_proposals c join public.upwork_profiles p using(org_uid)
 where p.revoked_at is null and p.org_uid<>''
  and not exists(select 1 from public.upwork_profiles other where other.org_uid=p.org_uid and other.id<>p.id)
  and c.proposal_id<>'' and c.created_at_upwork is not null and c.created_at_upwork<=c.fetched_at
  and c.status in ('Accepted','Offered','Hired','Activated','Declined','Withdrawn','Archived')
 on conflict(profile_id,entity_key) do update set
  title=coalesce(excluded.title,old.title),job_id=coalesce(excluded.job_id,old.job_id),
  upstream_status=excluded.upstream_status,fetched_at=excluded.fetched_at,
  occurred_at=coalesce(old.occurred_at,excluded.occurred_at),
  date_basis=case when old.occurred_at is null then excluded.date_basis else old.date_basis end,
  source=case when old.source_verified then old.source else excluded.source end,
  source_verified=old.source_verified or excluded.source_verified,
  source_evidence=case when old.source_verified then old.source_evidence else excluded.source_evidence end
 where old.fetched_at<excluded.fetched_at;
 get diagnostics proposals_saved=row_count;

 insert into public.bidding_contracts as old
 (profile_id,contract_id,started_at,title,status,fetched_at)
 select p.id,c.contract_id,c.started_at,c.title,c.status,c.fetched_at
 from public.up_contracts c join public.upwork_profiles p using(org_uid)
 where p.revoked_at is null and p.org_uid<>''
  and not exists(select 1 from public.upwork_profiles other where other.org_uid=p.org_uid and other.id<>p.id)
  and c.contract_id<>'' and c.started_at is not null and c.started_at<=c.fetched_at
 on conflict(profile_id,contract_id) do update set
  title=coalesce(excluded.title,old.title),status=excluded.status,fetched_at=excluded.fetched_at
 where old.fetched_at<excluded.fetched_at;
 get diagnostics contracts_saved=row_count;

 return jsonb_build_object('proposals',proposals_saved,'contracts',contracts_saved);
end;
$$;
revoke all on function public.refresh_bidding_saved_facts() from public,anon,authenticated;
grant execute on function public.refresh_bidding_saved_facts() to service_role;

-- Repair already collected observations once. Stable keys make replay safe.
select public.refresh_bidding_saved_facts();
notify pgrst,'reload schema';
commit;
