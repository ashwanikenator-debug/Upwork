begin;
alter table public.bidding_ranking_runs add column if not exists local_refusal boolean not null default false;
alter table public.bidding_visibility_jobs add column if not exists retry_at timestamptz;
create index if not exists ranking_charged_attempts on public.bidding_ranking_runs(started_at desc) where not local_refusal;

-- Reclassify only zero-result calls whose own audit proves page zero was refused
-- locally, before an Upwork search. Keep every run, timestamp and audit record.
update public.bidding_ranking_runs r set local_refusal=true
where r.kind='ranking' and r.status='failed' and r.checked_count=0 and not r.local_refusal
and exists(select 1 from public.activity_log a join public.bidding_ranking_keywords k on k.id=r.keyword_id
 where a.action='upwork.find_freelancers.search' and a.target_id=r.reference_profile_id::text
 and a.created_at between r.started_at and r.finished_at and a.succeeded=false
 and a.payload->>'refusedLocally'='true' and a.payload->'args'->'params'->>'query'=k.query
 and a.payload->'args'->'params'->>'offset'='0'
 and (a.error like 'Background sync paused:%' or a.error like 'Daily request budget reached%'));

-- Previously requested jobs that never searched remain requests, not failures.
update public.bidding_visibility_jobs j set status='queued',started_at=null,finished_at=null,retry_at=now(),
 error='Previously paused before any search. Automatic retry is queued.'
from public.bidding_visibility_batches b,public.bidding_ranking_runs r
where j.batch_id=b.id and j.status='failed' and j.keyword_id=r.keyword_id
 and b.profile_id=r.reference_profile_id and j.started_at=r.started_at
 and r.local_refusal and r.kind='ranking';

create or replace function public.ranking_retry_at() returns timestamptz
language sql stable security definer set search_path=public as $$
 select greatest(now(),
  coalesce((select started_at+interval '1 hour' from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '1 hour' order by started_at desc offset 14 limit 1),now()),
  coalesce((select started_at+interval '24 hours' from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '24 hours' order by started_at desc offset 59 limit 1),now()),
  coalesce((select max(started_at)+interval '30 seconds' from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '30 seconds'),now()),
  coalesce((select max(started_at)+interval '3 minutes' from public.bidding_ranking_runs where status='running' and started_at>now()-interval '3 minutes'),now())
 );
$$;
revoke all on function public.ranking_retry_at() from public,anon,authenticated;
grant execute on function public.ranking_retry_at() to service_role;

create or replace function public.request_keyword_ranking(p_keyword uuid,p_reference uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare saved_run uuid;batch uuid;pending_job uuid;waiting_until timestamptz;begin
 if not exists(select 1 from public.app_users where id=auth.uid() and is_active)
 or (not public.is_owner() and (not public.can_manage_profile_keywords(p_reference)
 or not exists(select 1 from public.bidding_profile_keywords where profile_id=p_reference and keyword_id=p_keyword)))
 then raise exception 'Only an owner or this profile''s bidding manager can check rankings' using errcode='42501';end if;
 if not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null)
 or not exists(select 1 from public.bidding_profile_keywords where keyword_id=p_keyword)
 then raise exception 'Choose a tracked keyword and connected search account' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('ranking-request:'||p_reference||':'||p_keyword));
 select id into saved_run from public.bidding_ranking_runs where keyword_id=p_keyword and reference_profile_id=p_reference
 and kind='ranking' and status in ('complete','partial') and checked_count>0 and finished_at>now()-interval '7 days'
 order by finished_at desc limit 1;
 if saved_run is not null then return jsonb_build_object('state','saved','runId',saved_run);end if;
 select j.id,j.batch_id,j.retry_at into pending_job,batch,waiting_until from public.bidding_visibility_jobs j
 join public.bidding_visibility_batches b on b.id=j.batch_id where b.profile_id=p_reference and j.keyword_id=p_keyword
 and j.status in ('queued','running') order by b.created_at desc limit 1;
 if pending_job is null then
  insert into public.bidding_visibility_batches(profile_id,requested_by,cycle,priority_at,force_refresh)
  values(p_reference,auth.uid(),'keyword:'||p_keyword||':'||gen_random_uuid(),now(),false) returning id into batch;
  insert into public.bidding_visibility_jobs(batch_id,keyword_id) values(batch,p_keyword) returning id into pending_job;
 end if;
 update public.bidding_visibility_batches set priority_at=now() where id=batch;
 return jsonb_build_object('state','queued','jobId',pending_job,'retryAt',waiting_until);
end $$;
revoke all on function public.request_keyword_ranking(uuid,uuid) from public,anon;
grant execute on function public.request_keyword_ranking(uuid,uuid) to authenticated;

-- Only the server may release a reservation after a typed local policy refusal.
-- Network failures, timeouts and partially read searches keep their charge.
create or replace function public.defer_bidding_ranking(p_run uuid,p_job uuid,p_reason text)
returns timestamptz language plpgsql security invoker set search_path=public as $$
declare r public.bidding_ranking_runs;waiting_until timestamptz;note text;begin
 if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501';end if;
 if p_reason is null or p_reason not in ('daily_budget_exhausted','circuit_open','not_connected') then raise exception 'Invalid local pause';end if;
 select * into r from public.bidding_ranking_runs where id=p_run for update;
 if not found or r.kind<>'ranking' or r.status<>'running' or r.checked_count<>0
 or exists(select 1 from public.bidding_ranking_results where run_id=p_run)
 then raise exception 'Only an unstarted search may be deferred';end if;
 if not exists(select 1 from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id
 where j.id=p_job and j.status='running' and j.keyword_id=r.keyword_id and b.profile_id=r.reference_profile_id)
 then raise exception 'Ranking job does not match';end if;
 waiting_until:=case p_reason when 'daily_budget_exhausted' then date_trunc('day',now())+interval '1 day'
 when 'circuit_open' then greatest(now()+interval '1 minute',coalesce((select circuit_open_until from public.upwork_profiles where id=r.reference_profile_id),now()+interval '5 minutes'))
 else now()+interval '15 minutes' end;
 note:=case p_reason when 'daily_budget_exhausted' then 'Background request budget paused. Automatic retry after the daily reset.'
 when 'circuit_open' then 'Search account is temporarily paused after errors. Automatic retry is queued.'
 else 'Search account connection needs attention. Saved results are retained.' end;
 update public.bidding_ranking_runs set status='failed',local_refusal=true,error=note,finished_at=now() where id=p_run;
 update public.bidding_visibility_jobs set status='queued',started_at=null,finished_at=null,retry_at=waiting_until,error=note where id=p_job;
 return waiting_until;
end $$;
revoke all on function public.defer_bidding_ranking(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.defer_bidding_ranking(uuid,uuid,text) to service_role;

create or replace function public.start_bidding_ranking(p_keyword uuid,p_reference uuid,p_kind text,p_force boolean default false)
returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid; end_at timestamptz;
begin
 if not exists(select 1 from public.app_users where id=auth.uid() and is_active) or
  (not public.is_owner() and (p_kind is distinct from 'ranking' or not public.can_manage_profile_keywords(p_reference)
   or not exists(select 1 from public.bidding_profile_keywords where profile_id=p_reference and keyword_id=p_keyword)))
 then raise exception 'Only an owner or this profile’s bidding manager can run its keyword checks' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-ranking-check'));
 if p_kind is null or p_kind not in ('ranking','demand') or not exists(select 1 from public.bidding_ranking_keywords where id=p_keyword and ((p_kind='demand' and active and is_default) or (p_kind='ranking' and exists(select 1 from public.bidding_profile_keywords where keyword_id=p_keyword)))) or not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null) then raise exception 'Choose an active keyword and connected search account' using errcode='22023'; end if;
 -- Reuse the exact keyword/account observation for seven days, including partial
 -- scans with verified results. Explicit Fetch latest may bypass freshness only.
 if p_kind='ranking' and not coalesce(p_force,false) then
  select id into result from public.bidding_ranking_runs
   where keyword_id=p_keyword and reference_profile_id=p_reference and kind='ranking'
    and status in ('complete','partial') and checked_count>0 and finished_at>now()-interval '7 days'
   order by finished_at desc limit 1;
  if result is not null then return result; end if;
 end if;
 if exists(select 1 from public.bidding_ranking_runs where status='running' and started_at>now()-interval '3 minutes') then raise exception 'Another check is running. Wait for it to finish.' using errcode='55000'; end if;
 if exists(select 1 from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '30 seconds') then raise exception 'Please wait 30 seconds between checks.' using errcode='55000'; end if;
 -- Four pages per check, no search retries: at most 8/minute, 60/hour, 240/day.
 if (select count(*) from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '1 hour')>=15 or (select count(*) from public.bidding_ranking_runs where not local_refusal and started_at>now()-interval '24 hours')>=60 then raise exception 'Check budget reached. Try later.' using errcode='55000'; end if;
 end_at := date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
 insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,window_start,window_end) values(p_keyword,p_reference,auth.uid(),p_kind,case when p_kind='demand' then end_at-interval '7 days' end,case when p_kind='demand' then end_at end) returning id into result;
 return result;
end;
$$;
revoke all on function public.start_bidding_ranking(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.start_bidding_ranking(uuid,uuid,text,boolean) to authenticated;



create or replace function public.enqueue_visibility_internal(p_profile uuid,p_actor uuid,p_cycle text) returns uuid language plpgsql security definer set search_path=public as $$
declare batch uuid;begin
 perform pg_advisory_xact_lock(hashtext('visibility-enqueue:'||p_profile));
 select b.id into batch from public.bidding_visibility_batches b where b.profile_id=p_profile and (b.cycle is null or (b.cycle not like 'comparison:%' and b.cycle not like 'keyword:%')) and
 (b.cycle=p_cycle or b.created_at>now()-interval '15 minutes' or exists(select 1 from public.bidding_visibility_jobs j where j.batch_id=b.id and j.status in ('queued','running'))) order by b.created_at desc limit 1;
 if batch is not null then return batch; end if;
 insert into public.bidding_visibility_batches(profile_id,requested_by,cycle) values(p_profile,p_actor,p_cycle) returning id into batch;
 insert into public.bidding_visibility_jobs(batch_id) values(batch);
 insert into public.bidding_visibility_jobs(batch_id,keyword_id) select batch,keyword_id from public.bidding_profile_keywords where profile_id=p_profile;
 return batch;
end $$;

create or replace function public.claim_visibility_job() returns jsonb language plpgsql security definer set search_path=public as $$
declare owner_id uuid;profile record;job record;run_id uuid;opts jsonb;due timestamptz;old_sub text;begin
 if current_setting('role',true) in ('authenticated','anon') then raise exception 'Server only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('visibility-worker'));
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
