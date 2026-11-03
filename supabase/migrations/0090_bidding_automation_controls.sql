begin;
create table if not exists public.bidding_automations(
 key text primary key check(key in ('rankings','profile_content','first_rankings','competitor_content')),
 enabled boolean not null default true,
 cadence text not null check(cadence in ('daily','2_days','3_days','weekly','15_days','monthly','event')),
 local_time time not null default '06:00',anchor_day integer not null default 1 check(anchor_day between 1 and 31),
 next_run_at timestamptz,last_queued_at timestamptz,last_note text,
 revision integer not null default 1,updated_at timestamptz not null default now(),updated_by uuid references public.app_users(id),
 check((key='first_rankings' and cadence='event') or (key<>'first_rankings' and cadence<>'event'))
);
create table if not exists public.bidding_automation_runs(
 id uuid primary key default gen_random_uuid(),automation_key text not null references public.bidding_automations(key),
 due_at timestamptz not null,queued_at timestamptz not null default now(),unique(automation_key,due_at)
);
alter table public.bidding_visibility_jobs add column if not exists automation_key text references public.bidding_automations(key);
alter table public.bidding_visibility_jobs add column if not exists automation_run_id uuid references public.bidding_automation_runs(id);
create index if not exists visibility_automatic_jobs on public.bidding_visibility_jobs(automation_key,status);
alter table public.bidding_automations enable row level security;
alter table public.bidding_automation_runs enable row level security;
drop policy if exists automation_owner_read on public.bidding_automations;
create policy automation_owner_read on public.bidding_automations for select to authenticated using(public.is_owner());
drop policy if exists automation_run_owner_read on public.bidding_automation_runs;
create policy automation_run_owner_read on public.bidding_automation_runs for select to authenticated using(public.is_owner());
revoke all on public.bidding_automations,public.bidding_automation_runs from public,anon,authenticated;
grant select on public.bidding_automations,public.bidding_automation_runs to authenticated;
grant all on public.bidding_automations,public.bidding_automation_runs to service_role;

-- Calendar calculations use India time. Monthly dates retain the chosen day,
-- clamping only months without that day (31 Jan -> 28 Feb -> 31 Mar).
create or replace function public.bidding_automation_next(p_cadence text,p_after timestamptz,p_time time,p_day integer default 1)
returns timestamptz language plpgsql immutable set search_path=public as $$
declare local_date date:=(p_after at time zone 'Asia/Kolkata')::date;result timestamp;month_start date;begin
 if p_cadence='weekly' then
  result:=(local_date+((8-extract(isodow from local_date)::integer)%7))+p_time;
  if result<=p_after at time zone 'Asia/Kolkata' then result:=result+interval '7 days';end if;
 elsif p_cadence='monthly' then
  month_start:=(date_trunc('month',local_date)+interval '1 month')::date;
  result:=month_start+(least(p_day,extract(day from month_start+interval '1 month - 1 day')::integer)-1)+p_time;
 elsif p_cadence in ('daily','2_days','3_days','15_days') then
  result:=local_date+case p_cadence when 'daily' then 1 when '2_days' then 2 when '3_days' then 3 else 15 end+p_time;
 else raise exception 'Unsupported frequency' using errcode='22023';end if;
 return result at time zone 'Asia/Kolkata';
end $$;
revoke all on function public.bidding_automation_next(text,timestamptz,time,integer) from public,anon,authenticated;
grant execute on function public.bidding_automation_next(text,timestamptz,time,integer) to service_role;

insert into public.bidding_automations(key,cadence,next_run_at,anchor_day)
select k,'weekly',public.bidding_automation_next('weekly',now(),'06:00',1),extract(day from now() at time zone 'Asia/Kolkata')::integer
from unnest(array['rankings','profile_content']) k on conflict(key) do nothing;
insert into public.bidding_automations(key,cadence) values('first_rankings','event'),('competitor_content','weekly') on conflict(key) do nothing;

do $$ begin
 if not exists(select 1 from public.activity_log where action='bidding.automations_migrated') then
-- Existing unambiguously scheduled jobs belong to the corresponding control.
-- Explicit fresh requests and manually prioritized batches remain independent.
update public.bidding_visibility_jobs j set automation_key=case when j.keyword_id is not null then 'rankings' when j.benchmark_key is not null then 'competitor_content' else 'profile_content' end
from public.bidding_visibility_batches b where b.id=j.batch_id and b.cycle like 'weekly:%'
and not b.force_refresh and b.priority_at is null and j.automation_key is null;
update public.bidding_visibility_jobs j set automation_key='first_rankings'
where cardinality(j.initial_target_ids)>0 and j.automation_key is null;

 update public.bidding_visibility_jobs set automation_key='competitor_content' where benchmark_key is not null and automation_key is null;
 insert into public.activity_log(action,succeeded) values('bidding.automations_migrated',true);
 end if;
end $$;

create or replace function public.save_bidding_automation(p_key text,p_enabled boolean,p_cadence text,p_time time,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare prior public.bidding_automations;next_due timestamptz;chosen_day integer;begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_enabled is null or p_time is null or p_expected_revision is null then raise exception 'Complete the schedule settings' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('bidding-automation-settings'));
 select * into prior from public.bidding_automations where key=p_key for update;
 if not found then raise exception 'Unknown task' using errcode='22023';end if;
 if prior.revision<>p_expected_revision then raise exception 'Settings changed in another window. Refresh before saving.' using errcode='40001';end if;
 if (p_key='first_rankings' and p_cadence is distinct from 'event') or (p_key<>'first_rankings' and (p_cadence is null or p_cadence not in ('daily','2_days','3_days','weekly','15_days','monthly'))) then raise exception 'Choose a supported frequency' using errcode='22023';end if;
 chosen_day:=case when p_cadence<>prior.cadence then extract(day from now() at time zone 'Asia/Kolkata')::integer else prior.anchor_day end;
 next_due:=prior.next_run_at;
 if p_key in ('rankings','profile_content') and (p_cadence<>prior.cadence or p_time<>prior.local_time or (p_enabled and not prior.enabled) or next_due is null) then
  next_due:=public.bidding_automation_next(p_cadence,now(),p_time,chosen_day);
 end if;
 update public.bidding_automations set enabled=p_enabled,cadence=p_cadence,local_time=p_time,anchor_day=chosen_day,next_run_at=next_due,
 revision=revision+1,updated_at=now(),updated_by=auth.uid() where key=p_key;
 insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
 values(auth.uid(),'bidding.automation_saved','bidding_automation',p_key,jsonb_build_object('before',to_jsonb(prior),'enabled',p_enabled,'cadence',p_cadence,'localTime',p_time,'nextRun',next_due),true);
 return jsonb_build_object('ok',true,'nextRun',case when p_enabled then next_due else null end);
end $$;
revoke all on function public.save_bidding_automation(text,boolean,text,time,integer) from public,anon;
grant execute on function public.save_bidding_automation(text,boolean,text,time,integer) to authenticated;

create or replace function public.bidding_automation_dashboard() returns jsonb
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Owner access required' using errcode='42501';end if;
 return jsonb_build_object('tasks',(select jsonb_agg(to_jsonb(a)||jsonb_build_object(
  'queued',coalesce(q.queued,0),'running',coalesce(q.running,0),'partial',coalesce(q.partial,0),'failed',coalesce(q.failed,0),
  'last_started_at',q.last_started,'last_finished_at',q.last_finished,'retry_at',q.retry_at) order by a.key)
 from public.bidding_automations a left join lateral(select count(*) filter(where j.status='queued') as queued,count(*) filter(where j.status='running') as running,
 count(*) filter(where j.status='partial') as partial,count(*) filter(where j.status='failed') as failed,max(j.started_at) as last_started,max(j.finished_at) as last_finished,
 min(j.retry_at) filter(where j.status='queued' and j.retry_at>now()) as retry_at from public.bidding_visibility_jobs j where j.automation_key=a.key) q on true),
 'runs',coalesce((select jsonb_agg(to_jsonb(history)) from (select r.id,r.automation_key,r.due_at,r.queued_at,
 count(j.id) as total,count(j.id) filter(where j.status in ('queued','running')) as pending,count(j.id) filter(where j.status='complete') as complete,
 count(j.id) filter(where j.status in ('partial','failed')) as incomplete from public.bidding_automation_runs r left join public.bidding_visibility_jobs j on j.automation_run_id=r.id
 group by r.id order by r.queued_at desc limit 10) history),'[]'::jsonb));
end $$;
revoke all on function public.bidding_automation_dashboard() from public,anon;
grant execute on function public.bidding_automation_dashboard() to authenticated;

create or replace function public.bidding_automation_schedule(p_profile uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
begin
 if not public.can_view_bidding_profile_content(p_profile) then raise exception 'Profile access required' using errcode='42501';end if;
 return(select jsonb_agg(jsonb_build_object('key',key,'enabled',enabled,'cadence',cadence,'local_time',local_time,'next_run_at',case when enabled then next_run_at else null end)) from public.bidding_automations);
end $$;
revoke all on function public.bidding_automation_schedule(uuid) from public,anon;
grant execute on function public.bidding_automation_schedule(uuid) to authenticated;

-- Queue only the due category. Existing jobs prevent overlapping cycles; missed
-- dates advance to the next future date instead of producing catch-up bursts.
create or replace function public.queue_due_bidding_automations() returns integer
language plpgsql security definer set search_path=public as $$
declare task public.bidding_automations;actor uuid;profile record;cycle_run uuid;batch uuid;next_due timestamptz;queued integer:=0;begin
 if current_setting('role',true) in ('authenticated','anon') then raise exception 'Server only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('bidding-automation-settings'));
 select id into actor from public.app_users where role='owner' and is_active order by created_at limit 1;
 if actor is null then return 0;end if;
 for task in select * from public.bidding_automations where enabled and key in ('rankings','profile_content') and next_run_at<=now() order by key for update loop
  next_due:=task.next_run_at;
  loop
   next_due:=public.bidding_automation_next(task.cadence,next_due,task.local_time,task.anchor_day);
   exit when next_due>now();
  end loop;
  if exists(select 1 from public.bidding_visibility_jobs where automation_key=task.key and status in ('queued','running')) then
   update public.bidding_automations set next_run_at=next_due,last_note='Earlier automatic work is still pending; no duplicate cycle was created.' where key=task.key;
   continue;
  end if;
  insert into public.bidding_automation_runs(automation_key,due_at) values(task.key,task.next_run_at) on conflict do nothing returning id into cycle_run;
  if cycle_run is null then update public.bidding_automations set next_run_at=next_due where key=task.key;continue;end if;
  for profile in select id from public.upwork_profiles where revoked_at is null order by id loop
   insert into public.bidding_visibility_batches(profile_id,requested_by,cycle,force_refresh)
   values(profile.id,actor,'schedule:'||task.key||':'||task.next_run_at::text,task.key='rankings') returning id into batch;
   if task.key='profile_content' then
    insert into public.bidding_visibility_jobs(batch_id,automation_key,automation_run_id) select batch,task.key,cycle_run where not exists(select 1 from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.profile_id=profile.id and j.keyword_id is null and j.benchmark_key is null and j.status in ('queued','running') and (j.automation_key is null or exists(select 1 from public.bidding_automations a where a.key=j.automation_key and a.enabled)));
   else
    insert into public.bidding_visibility_jobs(batch_id,keyword_id,automation_key,automation_run_id)
    select batch,pk.keyword_id,task.key,cycle_run from public.bidding_profile_keywords pk where pk.profile_id=profile.id and not exists(select 1 from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.profile_id=profile.id and j.keyword_id=pk.keyword_id and j.status in ('queued','running') and (j.automation_key is null or exists(select 1 from public.bidding_automations a where a.key=j.automation_key and a.enabled)));
   end if;
  end loop;
  update public.bidding_automations set last_queued_at=now(),next_run_at=next_due,last_note=null where key=task.key;
  queued:=queued+1;
 end loop;
 return queued;
end $$;
revoke all on function public.queue_due_bidding_automations() from public,anon,authenticated;
grant execute on function public.queue_due_bidding_automations() to service_role;

-- Function replacements below preserve the existing authorization, cache and
-- request ceilings; they only connect automatic jobs to their saved controls.
create or replace function public.enqueue_initial_ranking(p_keyword uuid,p_reference uuid,p_actor uuid,p_target uuid,p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare cached uuid;batch uuid;pending_job uuid;need_fresh boolean:=p_force;begin
 if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501';end if;
 if not exists(select 1 from public.app_users where id=p_actor and is_active)
 or not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null)
 or not exists(select 1 from public.bidding_profile_keywords where profile_id=p_target and keyword_id=p_keyword)
 then raise exception 'Initial ranking context is unavailable';end if;
 perform pg_advisory_xact_lock(hashtext('ranking-request:'||p_reference||':'||p_keyword));
 if not p_force then
  select r.id into cached from public.bidding_ranking_runs r where r.keyword_id=p_keyword and r.reference_profile_id=p_reference
  and r.kind='ranking' and r.status in ('complete','partial') and r.checked_count>0 and r.finished_at>now()-interval '7 days'
  and exists(select 1 from public.bidding_ranking_results v where v.run_id=r.id and v.profile_id=p_target and v.status<>'identity_missing')
  order by r.finished_at desc limit 1;
  if cached is not null then return jsonb_build_object('state','saved','runId',cached);end if;
  -- A search made before this profile's identity was known cannot answer its rank.
  need_fresh:=exists(select 1 from public.bidding_ranking_runs where keyword_id=p_keyword and reference_profile_id=p_reference
   and kind='ranking' and status in ('complete','partial') and checked_count>0 and finished_at>now()-interval '7 days');
 end if;
 if not coalesce((select enabled from public.bidding_automations where key='first_rankings'),false) then return jsonb_build_object('state','automation_off');end if;
 select j.id,j.batch_id into pending_job,batch from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id
 where b.profile_id=p_reference and j.keyword_id=p_keyword and j.status in ('queued','running')
 and (not need_fresh or (j.status='queued' and (b.force_refresh or b.cycle like 'keyword:%')))
 order by b.created_at desc limit 1;
 if pending_job is null then
  insert into public.bidding_visibility_batches(profile_id,requested_by,cycle,priority_at,force_refresh)
  values(p_reference,p_actor,'keyword:'||p_keyword||':'||gen_random_uuid(),now(),need_fresh) returning id into batch;
  insert into public.bidding_visibility_jobs(batch_id,keyword_id,automation_key) values(batch,p_keyword,'first_rankings') returning id into pending_job;
 else
  update public.bidding_visibility_batches set priority_at=now(),force_refresh=force_refresh or need_fresh where id=batch;
 end if;
 update public.bidding_visibility_jobs set initial_target_ids=array(select distinct unnest(initial_target_ids||array[p_target])) where id=pending_job;
 return jsonb_build_object('state','queued','jobId',pending_job);
end $$;
revoke all on function public.enqueue_initial_ranking(uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.enqueue_initial_ranking(uuid,uuid,uuid,uuid,boolean) to service_role;

create or replace function public.enqueue_visibility_internal(p_profile uuid,p_actor uuid,p_cycle text) returns uuid language plpgsql security definer set search_path=public as $$
declare batch uuid;begin
 perform pg_advisory_xact_lock(hashtext('visibility-enqueue:'||p_profile));
 select b.id into batch from public.bidding_visibility_batches b where b.profile_id=p_profile and (b.cycle is null or (b.cycle not like 'comparison:%' and b.cycle not like 'keyword:%' and b.cycle not like 'schedule:%')) and
 (b.cycle=p_cycle or b.created_at>now()-interval '15 minutes' or exists(select 1 from public.bidding_visibility_jobs j where j.batch_id=b.id and j.status in ('queued','running'))) order by b.created_at desc limit 1;
 if batch is not null then return batch; end if;
 insert into public.bidding_visibility_batches(profile_id,requested_by,cycle) values(p_profile,p_actor,p_cycle) returning id into batch;
 insert into public.bidding_visibility_jobs(batch_id) values(batch);
 insert into public.bidding_visibility_jobs(batch_id,keyword_id) select batch,keyword_id from public.bidding_profile_keywords where profile_id=p_profile;
 return batch;
end $$;

create or replace function public.request_visibility_refresh(p_profile uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare batch uuid;begin
 if not public.can_manage_profile_keywords(p_profile) or not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Your bidding manager or owner can refresh this connected profile' using errcode='42501';end if;
 batch:=public.enqueue_visibility_internal(p_profile,auth.uid(),null);
 update public.bidding_visibility_jobs set automation_key=null where batch_id=batch;
 update public.bidding_visibility_batches set priority_at=now(),force_refresh=true where id=batch;
 return batch;
end $$;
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
 update public.bidding_visibility_jobs set automation_key=null where id=pending_job;
 update public.bidding_visibility_batches set priority_at=now() where id=batch;
 return jsonb_build_object('state','queued','jobId',pending_job,'retryAt',waiting_until);
end $$;
revoke all on function public.request_keyword_ranking(uuid,uuid) from public,anon;
grant execute on function public.request_keyword_ranking(uuid,uuid) to authenticated;

create or replace function public.claim_visibility_job() returns jsonb language plpgsql security definer set search_path=public as $$
declare owner_id uuid;profile record;job record;run_id uuid;opts jsonb;due timestamptz;old_sub text;begin
 if current_setting('role',true) in ('authenticated','anon') then raise exception 'Server only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('visibility-worker'));
 if public.settle_cached_ranking_jobs()>0 then return null;end if;
 select id into owner_id from public.app_users where role='owner' and is_active order by created_at limit 1;
 if owner_id is null then return null;end if;
 old_sub:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.queue_due_bidding_automations();
 update public.bidding_visibility_jobs set status='queued',started_at=null,finished_at=null,retry_at=now()+interval '1 minute',
  error='Previous check was interrupted. Automatic retry is queued; saved positions are retained.'
  where status='running' and keyword_id is not null and started_at<now()-interval '10 minutes';
 update public.bidding_visibility_jobs set status='failed',finished_at=now(),error='Update interrupted. Saved results retained; request latest to retry.'
  where status='running' and keyword_id is null and started_at<now()-interval '10 minutes';
 if exists(select 1 from public.bidding_visibility_jobs where status='running') then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 -- Skip disconnected profiles and keywords removed after queueing.
 update public.bidding_visibility_jobs j set status='cancelled',finished_at=now() from public.bidding_visibility_batches b where b.id=j.batch_id and j.status='queued' and
 (not exists(select 1 from public.upwork_profiles p where p.id=b.profile_id and p.revoked_at is null) or (j.keyword_id is not null and not exists(select 1 from public.bidding_profile_keywords pk where pk.keyword_id=j.keyword_id and (pk.profile_id=b.profile_id or pk.profile_id=any(j.initial_target_ids)) and exists(select 1 from public.upwork_profiles target where target.id=pk.profile_id and target.revoked_at is null))));
 select j.*,b.profile_id,b.force_refresh into job from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.status='queued' and (j.automation_key is null or exists(select 1 from public.bidding_automations a where a.key=j.automation_key and a.enabled)) and (j.retry_at is null or j.retry_at<=now()) order by b.priority_at desc nulls last,(j.keyword_id is not null),(j.benchmark_key is not null),b.created_at,j.id limit 1 for update of j skip locked;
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
