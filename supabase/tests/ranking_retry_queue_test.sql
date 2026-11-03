begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select id as keyword_id from public.bidding_ranking_keywords where query='SEO Expert' \gset
set local role authenticated;
select public.request_keyword_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001') as requested \gset
select public.request_keyword_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001') as duplicate \gset
select pg_temp.check('repeat clicks reuse one pending keyword job',:'requested'::jsonb->>'jobId',:'duplicate'::jsonb->>'jobId');
reset role;
select pg_temp.check('requesting a check creates no ranking reservation',(select count(*) from public.bidding_ranking_runs),0::bigint);
insert into public.sync_budget(day,endpoint,request_count) values(current_date,'ranking-test',20000);
select public.claim_visibility_job() as paused \gset
select pg_temp.check('background pause creates no ranking run',(select count(*) from public.bidding_ranking_runs),0::bigint);
select pg_temp.check('paused job retains automatic retry',(select retry_at>now() and status='queued' and error like 'Background request budget paused%' from public.bidding_visibility_jobs where id=(:'requested'::jsonb->>'jobId')::uuid),true);
delete from public.sync_budget where endpoint='ranking-test';
update public.bidding_visibility_jobs set retry_at=now() where id=(:'requested'::jsonb->>'jobId')::uuid;
select public.claim_visibility_job() as claimed \gset
select pg_temp.check('due retry claims correct keyword',:'claimed'::jsonb->>'query','SEO Expert'::text);
select public.defer_bidding_ranking((:'claimed'::jsonb->>'runId')::uuid,(:'requested'::jsonb->>'jobId')::uuid,'daily_budget_exhausted');
select pg_temp.check('race-time local refusal releases reservation with history retained',(select local_refusal and status='failed' and checked_count=0 from public.bidding_ranking_runs where id=(:'claimed'::jsonb->>'runId')::uuid),true);
select pg_temp.check('local refusal requeues same job',(select status='queued' and started_at is null and retry_at>now() from public.bidding_visibility_jobs where id=(:'requested'::jsonb->>'jobId')::uuid),true);
set local role authenticated;
do $$ begin
 perform public.defer_bidding_ranking(gen_random_uuid(),gen_random_uuid(),'daily_budget_exhausted');
 raise exception 'FAIL browser released a ranking budget reservation';
exception when insufficient_privilege then raise notice 'PASS browser cannot release ranking reservations';end $$;
reset role;
-- Local-only failed records cannot exhaust the unchanged 60-search ceiling.
insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,status,local_refusal,started_at,finished_at)
select :'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','ranking','failed',true,now()-interval '5 minutes',now()-interval '4 minutes' from generate_series(1,65);
update public.bidding_visibility_jobs set retry_at=now() where id=(:'requested'::jsonb->>'jobId')::uuid;
select public.claim_visibility_job() as next_claim \gset
select pg_temp.check('65 local refusals do not block a real search',(:'next_claim'::jsonb->>'runId') is not null,true);
select public.finish_bidding_ranking((:'next_claim'::jsonb->>'runId')::uuid,'complete',25,25,null,null,'[]');
update public.bidding_visibility_jobs set status='complete',finished_at=now() where id=(:'requested'::jsonb->>'jobId')::uuid;
set local role authenticated;
select public.request_keyword_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001') as cached \gset
select pg_temp.check('normal check still reuses a seven day saved result',:'cached'::jsonb->>'state','saved'::text);
reset role;
update public.bidding_visibility_jobs set status='cancelled' where id<>(:'requested'::jsonb->>'jobId')::uuid and status='queued';
update public.bidding_visibility_jobs set status='running',started_at=now()-interval '11 minutes' where id=(:'requested'::jsonb->>'jobId')::uuid;
select public.claim_visibility_job();
select pg_temp.check('interrupted ranking recovers automatically',(select status='queued' and retry_at>now() from public.bidding_visibility_jobs where id=(:'requested'::jsonb->>'jobId')::uuid),true);
select pg_temp.check('crash recovery does not refund a real search',(select not local_refusal from public.bidding_ranking_runs where id=(:'next_claim'::jsonb->>'runId')::uuid),true);
update public.bidding_visibility_jobs set status='complete',retry_at=null where id=(:'requested'::jsonb->>'jobId')::uuid;
-- Real failed searches retain their quota charge. force refresh cannot bypass it.
update public.bidding_ranking_runs set started_at=now()-interval '5 minutes' where not local_refusal;
insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,status,started_at,finished_at)
select :'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','ranking','failed',now()-interval '5 minutes',now()-interval '4 minutes' from generate_series(1,59);
update public.bidding_ranking_runs set started_at=now()-interval '2 hours' where not local_refusal;
select pg_temp.check('next real retry slot derives from the daily window',public.ranking_retry_at()>now()+interval '21 hours',true);
set local role authenticated;
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='SEO Expert'),'aaaaaaaa-0000-0000-0000-000000000001','ranking',true);
 raise exception 'FAIL real attempt budget was bypassed';
exception when object_not_in_prerequisite_state then raise notice 'PASS real failed searches keep quota and force cannot bypass';end $$;
reset role;
-- A narrow keyword request must not swallow Fetch latest for the full profile.
select batch_id as narrow_batch from public.bidding_visibility_jobs where id=(:'requested'::jsonb->>'jobId')::uuid \gset
select public.enqueue_visibility_internal('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','whole-profile') as full_batch \gset
select pg_temp.check('Fetch latest retains full-profile scope',:'full_batch'::uuid<>:'narrow_batch'::uuid,true);
set local role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.request_keyword_ranking((select id from public.bidding_ranking_keywords where query='SEO Expert'),'aaaaaaaa-0000-0000-0000-000000000001');
 raise exception 'FAIL unauthorized user queued a check';
exception when insufficient_privilege then raise notice 'PASS keyword queue retains authorization';end $$;
rollback;
