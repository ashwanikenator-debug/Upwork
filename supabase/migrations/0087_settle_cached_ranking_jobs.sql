begin;
-- Complete every redundant request satisfied by the exact account/keyword cache
-- in one pass. Explicit latest requests still need a search started after them.
create or replace function public.settle_cached_ranking_jobs() returns integer
language plpgsql security invoker set search_path=public as $$
declare settled integer;begin
 if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501';end if;
 update public.bidding_visibility_jobs j set status='complete',finished_at=now(),retry_at=null,error=null
 from public.bidding_visibility_batches b where j.batch_id=b.id and j.status='queued' and j.keyword_id is not null
 and exists(select 1 from public.upwork_profiles p where p.id=b.profile_id and p.revoked_at is null)
 and exists(select 1 from public.bidding_profile_keywords pk where pk.profile_id=b.profile_id and pk.keyword_id=j.keyword_id)
 and exists(select 1 from public.bidding_ranking_runs r where r.keyword_id=j.keyword_id and r.reference_profile_id=b.profile_id
  and r.kind='ranking' and r.status in ('complete','partial') and r.checked_count>0 and r.finished_at>now()-interval '7 days'
  and (not b.force_refresh or r.started_at>=coalesce(b.priority_at,b.created_at)));
 get diagnostics settled=row_count;return settled;
end $$;
revoke all on function public.settle_cached_ranking_jobs() from public,anon,authenticated;
grant execute on function public.settle_cached_ranking_jobs() to service_role;

create or replace function public.claim_visibility_job() returns jsonb language plpgsql security definer set search_path=public as $$
declare owner_id uuid;profile record;job record;run_id uuid;opts jsonb;due timestamptz;old_sub text;begin
 if current_setting('role',true) in ('authenticated','anon') then raise exception 'Server only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('visibility-worker'));
 if public.settle_cached_ranking_jobs()>0 then return null;end if;
 select id into owner_id from public.app_users where role='owner' and is_active order by created_at limit 1;
 if owner_id is null then return null;end if;
 old_sub:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 due:=(date_trunc('week',now() at time zone 'Asia/Kolkata')+interval '6 hours') at time zone 'Asia/Kolkata';
 if now()>=due then
  for profile in select id from public.upwork_profiles where revoked_at is null loop
   perform public.enqueue_visibility_internal(profile.id,owner_id,'weekly:'||due::text);
  end loop;
 end if;
 update public.bidding_visibility_jobs set status='queued',started_at=null,finished_at=null,retry_at=now()+interval '1 minute',
  error='Previous check was interrupted. Automatic retry is queued; saved positions are retained.'
  where status='running' and keyword_id is not null and started_at<now()-interval '10 minutes';
 update public.bidding_visibility_jobs set status='failed',finished_at=now(),error='Update interrupted. Saved results retained; request latest to retry.'
  where status='running' and keyword_id is null and started_at<now()-interval '10 minutes';
 if exists(select 1 from public.bidding_visibility_jobs where status='running') then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 -- Skip disconnected profiles and keywords removed after queueing.
 update public.bidding_visibility_jobs j set status='cancelled',finished_at=now() from public.bidding_visibility_batches b where b.id=j.batch_id and j.status='queued' and
 (not exists(select 1 from public.upwork_profiles p where p.id=b.profile_id and p.revoked_at is null) or (j.keyword_id is not null and not exists(select 1 from public.bidding_profile_keywords pk where pk.profile_id=b.profile_id and pk.keyword_id=j.keyword_id)));
 select j.*,b.profile_id,b.force_refresh into job from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.status='queued' and (j.retry_at is null or j.retry_at<=now()) order by b.priority_at desc nulls last,(j.keyword_id is not null),(j.benchmark_key is not null),b.created_at,j.id limit 1 for update of j skip locked;
 if job.id is null then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 if job.keyword_id is not null then
  -- Same conservative 20,000 background ceiling as SELF_IMPOSED. Check before
  -- reserving a ranking run, while still allowing seven-day cache hits.
  if public.sync_budget_today()>=20000 and (job.force_refresh or not exists(
   select 1 from public.bidding_ranking_runs where keyword_id=job.keyword_id and reference_profile_id=job.profile_id
   and kind='ranking' and status in ('complete','partial') and checked_count>0 and finished_at>now()-interval '7 days')) then
   update public.bidding_visibility_jobs set retry_at=date_trunc('day',now())+interval '1 day',
    error='Background request budget paused. Automatic retry after the daily reset.' where id=job.id;
   perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;
  end if;
  begin run_id:=public.start_bidding_ranking(job.keyword_id,job.profile_id,'ranking',job.force_refresh);
  exception when sqlstate '55000' then
   update public.bidding_visibility_jobs set retry_at=greatest(now()+interval '5 seconds',public.ranking_retry_at()),
    error='Ranking check is waiting for the next available slot. It will retry automatically.' where id=job.id;
   perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end;
  if exists(select 1 from public.bidding_ranking_runs where id=run_id and status<>'running') then
   update public.bidding_visibility_jobs set status='complete',finished_at=now(),error=null where id=job.id;
   perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
   return null;
  end if;
 end if;
 opts:=public.bidding_tracker_options();
 update public.bidding_visibility_jobs set status='running',started_at=now(),retry_at=null,error=null where id=job.id;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return jsonb_build_object('id',job.id,'profileId',job.profile_id,'ownerId',owner_id,'keywordId',job.keyword_id,'runId',run_id,'query',(select query from public.bidding_ranking_keywords where id=job.keyword_id),'profiles',opts->'profiles','benchmarkKey',job.benchmark_key,'benchmarkRunId',job.benchmark_run_id);
end $$;


notify pgrst,'reload schema';
commit;
