begin;
alter table public.bidding_visibility_batches add column if not exists force_refresh boolean not null default false;
-- Preserve explicit latest requests already queued before this migration.
update public.bidding_visibility_batches set force_refresh=true where priority_at is not null and (cycle is null or cycle not like 'comparison:%');
drop function if exists public.start_bidding_ranking(uuid,uuid,text);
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
 if exists(select 1 from public.bidding_ranking_runs where started_at>now()-interval '30 seconds') then raise exception 'Please wait 30 seconds between checks.' using errcode='55000'; end if;
 -- Four pages per check, no search retries: at most 8/minute, 60/hour, 240/day.
 if (select count(*) from public.bidding_ranking_runs where started_at>now()-interval '1 hour')>=15 or (select count(*) from public.bidding_ranking_runs where started_at>now()-interval '24 hours')>=60 then raise exception 'Check budget reached. Try later.' using errcode='55000'; end if;
 end_at := date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
 insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,window_start,window_end) values(p_keyword,p_reference,auth.uid(),p_kind,case when p_kind='demand' then end_at-interval '7 days' end,case when p_kind='demand' then end_at end) returning id into result;
 return result;
end;
$$;
revoke all on function public.start_bidding_ranking(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.start_bidding_ranking(uuid,uuid,text,boolean) to authenticated;


create or replace function public.request_visibility_refresh(p_profile uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare batch uuid;begin
 if not public.can_manage_profile_keywords(p_profile) or not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Your bidding manager or owner can refresh this connected profile' using errcode='42501';end if;
 batch:=public.enqueue_visibility_internal(p_profile,auth.uid(),null);
 update public.bidding_visibility_batches set priority_at=now(),force_refresh=true where id=batch;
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
 update public.bidding_visibility_jobs set status='failed',finished_at=now(),error='Update interrupted. Saved results retained; request latest to retry.' where status='running' and started_at<now()-interval '10 minutes';
 if exists(select 1 from public.bidding_visibility_jobs where status='running') then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 -- Skip disconnected profiles and keywords removed after queueing.
 update public.bidding_visibility_jobs j set status='cancelled',finished_at=now() from public.bidding_visibility_batches b where b.id=j.batch_id and j.status='queued' and
 (not exists(select 1 from public.upwork_profiles p where p.id=b.profile_id and p.revoked_at is null) or (j.keyword_id is not null and not exists(select 1 from public.bidding_profile_keywords pk where pk.profile_id=b.profile_id and pk.keyword_id=j.keyword_id)));
 select j.*,b.profile_id,b.force_refresh into job from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.status='queued' order by b.priority_at desc nulls last,(j.keyword_id is not null),(j.benchmark_key is not null),b.created_at,j.id limit 1 for update of j skip locked;
 if job.id is null then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 if job.keyword_id is not null then
  begin run_id:=public.start_bidding_ranking(job.keyword_id,job.profile_id,'ranking',job.force_refresh);
  exception when sqlstate '55000' then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end;
  if exists(select 1 from public.bidding_ranking_runs where id=run_id and status<>'running') then
   update public.bidding_visibility_jobs set status='complete',finished_at=now(),error=null where id=job.id;
   perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
   return null;
  end if;
 end if;
 opts:=public.bidding_tracker_options();
 update public.bidding_visibility_jobs set status='running',started_at=now() where id=job.id;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return jsonb_build_object('id',job.id,'profileId',job.profile_id,'ownerId',owner_id,'keywordId',job.keyword_id,'runId',run_id,'query',(select query from public.bidding_ranking_keywords where id=job.keyword_id),'profiles',opts->'profiles','benchmarkKey',job.benchmark_key,'benchmarkRunId',job.benchmark_run_id);
end $$;
notify pgrst,'reload schema';
commit;
