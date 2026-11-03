begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select pg_temp.check('weekly schedule uses Monday 6 am India time',public.bidding_automation_next('weekly','2026-11-01T12:00Z','06:00',1),'2026-11-02T00:30Z'::timestamptz);
select pg_temp.check('monthly schedule clamps February',public.bidding_automation_next('monthly','2026-01-31T00:30Z','06:00',31),'2026-02-28T00:30Z'::timestamptz);
select pg_temp.check('monthly schedule restores day 31',public.bidding_automation_next('monthly','2026-02-28T00:30Z','06:00',31),'2026-03-31T00:30Z'::timestamptz);
select count(*) as original_runs from public.bidding_ranking_runs \gset
select count(*) as original_jobs from public.bidding_visibility_jobs \gset
select revision as ranking_revision from public.bidding_automations where key='rankings' \gset
set local role authenticated;
select public.bidding_automation_dashboard();
select public.save_bidding_automation('rankings',false,'3_days','07:15',:'ranking_revision');
reset role;
select pg_temp.check('saving controls makes no ranking run',(select count(*) from public.bidding_ranking_runs),:'original_runs'::bigint);
select pg_temp.check('viewing and saving controls creates no queue jobs',(select count(*) from public.bidding_visibility_jobs),:'original_jobs'::bigint);
select pg_temp.check('turning off rankings does not turn off content',(select enabled from public.bidding_automations where key='profile_content'),true);
select pg_temp.check('cadence and time persist',(select cadence='3_days' and local_time='07:15' from public.bidding_automations where key='rankings'),true);
set local role authenticated;
do $$ begin
 perform public.save_bidding_automation('rankings',true,'daily','06:00',1);raise exception 'FAIL stale settings overwritten';
exception when serialization_failure then raise notice 'PASS stale update rejected';end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.save_bidding_automation('rankings',true,'daily','06:00',2);raise exception 'FAIL bidder changed settings';
exception when insufficient_privilege then raise notice 'PASS bidder cannot change controls';end $$;
do $$ begin
 perform public.bidding_automation_dashboard();raise exception 'FAIL bidder read owner dashboard';
exception when insufficient_privilege then raise notice 'PASS dashboard remains management only';end $$;
do $$ begin
 perform public.queue_due_bidding_automations();raise exception 'FAIL browser ran scheduler';
exception when insufficient_privilege then raise notice 'PASS browser cannot run scheduler';end $$;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
-- Only content is due. One cycle per tick; repeat ticks and a second due time
-- while earlier work remains pending must not create duplicate jobs.
update public.bidding_automations set enabled=true,next_run_at=now()-interval '1 minute' where key='profile_content';
select public.queue_due_bidding_automations();
select pg_temp.check('content schedule never enqueues keyword searches',(select count(*) from public.bidding_visibility_jobs where automation_key='profile_content' and keyword_id is not null),0::bigint);
select pg_temp.check('content schedule has work',(select count(*)>0 from public.bidding_visibility_jobs where automation_key='profile_content'),true);
select count(*) as scheduled_jobs from public.bidding_visibility_jobs \gset
select public.queue_due_bidding_automations();
select pg_temp.check('duplicate tick creates no extra jobs',(select count(*) from public.bidding_visibility_jobs),:'scheduled_jobs'::bigint);
update public.bidding_automations set next_run_at=now()-interval '1 minute' where key='profile_content';
select public.queue_due_bidding_automations();
select pg_temp.check('overdue pending cycle is coalesced',(select count(*) from public.bidding_visibility_jobs),:'scheduled_jobs'::bigint);
update public.bidding_automations set enabled=false where key='profile_content';
select public.claim_visibility_job();
select pg_temp.check('off pauses queued automatic jobs',(select count(*) from public.bidding_visibility_jobs where automation_key='profile_content' and status='running'),0::bigint);
-- Explicit manual fetch still works, and is not merged into a partial scheduled
-- category that would omit either content or keywords.
select public.request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001') as manual_batch \gset
select pg_temp.check('manual refresh independent of paused jobs',(select count(*)>0 from public.bidding_visibility_jobs where batch_id=:'manual_batch' and automation_key is null),true);
select pg_temp.check('manual request retains content',(select count(*) from public.bidding_visibility_jobs where batch_id=:'manual_batch' and keyword_id is null),1::bigint);
-- First-check toggle saves the keyword but does not spend a request.
update public.upwork_profiles set public_profile_url='https://www.upwork.com/freelancers/~autocontrol1' where id='aaaaaaaa-0000-0000-0000-000000000001';
update public.bidding_automations set enabled=false where key='first_rankings';
select count(*) as before_off_add from public.bidding_visibility_jobs \gset
set local role authenticated;
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Paused first check','secondary','aaaaaaaa-0000-0000-0000-000000000001') as paused_add \gset
reset role;
select pg_temp.check('off first check still saves keyword with clear state',:'paused_add'::jsonb->>'state','automation_off'::text);
select pg_temp.check('off first check creates no job',(select count(*) from public.bidding_visibility_jobs),:'before_off_add'::bigint);
-- Every supported scheduled interval, including re-enable, starts in the future.
do $$ declare f text;r integer;begin
 foreach f in array array['daily','2_days','3_days','weekly','15_days','monthly'] loop
  select revision into r from public.bidding_automations where key='rankings';
  perform public.save_bidding_automation('rankings',true,f,'06:00',r);
  if not exists(select 1 from public.bidding_automations where key='rankings' and next_run_at>now()) then raise exception 'FAIL future schedule %',f;end if;
 end loop;
 raise notice 'PASS every supported frequency schedules a future start';
end $$;
select pg_temp.check('settings changes preserve all saved rankings',(select count(*) from public.bidding_ranking_runs),:'original_runs'::bigint);
rollback;

begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
-- Ranking frequency must affect actual requests, not only labels. Scheduled
-- refreshes may bypass the display cache but retain normal request ceilings.
update public.bidding_automations set enabled=false where key='profile_content';
update public.bidding_automations set next_run_at=now()-interval '1 minute' where key='rankings';
select public.queue_due_bidding_automations();
select pg_temp.check('ranking schedule queues only keyword jobs',(select count(*) from public.bidding_visibility_jobs where automation_key='rankings' and keyword_id is null),0::bigint);
select pg_temp.check('scheduled rankings request actual freshness',(select bool_and(b.force_refresh) from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.automation_key='rankings'),true);
select count(*) as before_pause from public.bidding_visibility_jobs \gset
update public.bidding_automations set enabled=false where key='rankings';
select public.claim_visibility_job();
select pg_temp.check('off ranking task cannot claim an automatic search',(select count(*) from public.bidding_ranking_runs),0::bigint);
select public.request_keyword_ranking((select keyword_id from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' limit 1),'aaaaaaaa-0000-0000-0000-000000000001') as manual_keyword \gset
select pg_temp.check('manual check can reuse and unpause just its own job',(select automation_key is null from public.bidding_visibility_jobs where id=(:'manual_keyword'::jsonb->>'jobId')::uuid),true);
select pg_temp.check('manual override does not duplicate queued keyword',(select count(*) from public.bidding_visibility_jobs),:'before_pause'::bigint);
select pg_temp.check('schedule changes retain run history',(select count(*) from public.bidding_automation_runs),1::bigint);
rollback;
