begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select id as keyword_id from public.bidding_ranking_keywords where query='SEO Expert' \gset
select public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking') as original_run \gset
reset role;
select public.finish_bidding_ranking(:'original_run','complete',25,25,null,null,'[{"profile_id":"aaaaaaaa-0000-0000-0000-000000000001","organic_position":4,"result_position":4,"boosted_position":null,"status":"found"}]');
set local role authenticated;
select pg_temp.check('default check reuses same saved run',public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking'),:'original_run'::uuid);
select pg_temp.check('cache hit creates no new run',(select count(*) from public.bidding_ranking_runs),1::bigint);
reset role;
update public.bidding_ranking_runs set started_at=now()-interval '8 days',finished_at=now()-interval '6 days' where id=:'original_run';
set local role authenticated;
select pg_temp.check('six day ranking remains cached',public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking'),:'original_run'::uuid);
reset role;
update public.bidding_ranking_runs set finished_at=now()-interval '7 days' where id=:'original_run';
set local role authenticated;
select public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking') as expired_run \gset
select pg_temp.check('seven day expiry permits fresh run',:'expired_run'::uuid<>:'original_run'::uuid,true);
reset role;
select public.finish_bidding_ranking(:'expired_run','partial',25,25,'Pagination incomplete',null,'[{"profile_id":"aaaaaaaa-0000-0000-0000-000000000001","organic_position":6,"result_position":6,"boosted_position":null,"status":"found"}]');
set local role authenticated;
select pg_temp.check('verified partial scan is cached without pretending complete',public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking'),:'expired_run'::uuid);
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='SEO Expert'),'aaaaaaaa-0000-0000-0000-000000000001','ranking',true);
 raise exception 'FAIL force bypassed cooldown';
exception when object_not_in_prerequisite_state then raise notice 'PASS explicit latest still respects cooldown';end $$;
reset role;
update public.bidding_ranking_runs set started_at=now()-interval '2 minutes' where id=:'expired_run';
set local role authenticated;
select public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','ranking',true) as forced_run \gset
select pg_temp.check('explicit latest bypasses seven day cache',:'forced_run'::uuid<>:'expired_run'::uuid,true);
reset role;
select public.finish_bidding_ranking(:'forced_run','complete',25,25,null,null,'[{"profile_id":"aaaaaaaa-0000-0000-0000-000000000001","organic_position":3,"result_position":3,"boosted_position":null,"status":"found"}]');
update public.bidding_ranking_runs set started_at=now()-interval '2 minutes' where id=:'forced_run';
set local role authenticated;
select public.start_bidding_ranking(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000002','ranking') as other_context \gset
select pg_temp.check('different account cannot borrow cached ranking',:'other_context'::uuid<>:'forced_run'::uuid,true);
reset role;
select public.finish_bidding_ranking(:'other_context','failed',0,0,'No data',null,'[]');
update public.bidding_ranking_runs set started_at=now()-interval '2 minutes' where id=:'other_context';
set local role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='SEO Expert'),'aaaaaaaa-0000-0000-0000-000000000001','ranking');
 raise exception 'FAIL cache leaked to unauthorized user';
exception when insufficient_privilege then raise notice 'PASS cache requires existing permissions';end $$;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.enqueue_visibility_internal('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','cache-test') as cached_batch \gset
update public.bidding_visibility_batches set priority_at=now()+interval '1 day' where id=:'cached_batch';
update public.bidding_visibility_jobs set status='cancelled' where batch_id=:'cached_batch' and keyword_id is distinct from :'keyword_id'::uuid;
select count(*) as before_count from public.bidding_ranking_runs \gset
select public.claim_visibility_job();
select pg_temp.check('scheduled cache hit creates no ranking run',(select count(*) from public.bidding_ranking_runs),:'before_count'::bigint);
select pg_temp.check('cached queue job completes without API work',(select status from public.bidding_visibility_jobs where batch_id=:'cached_batch' and keyword_id=:'keyword_id'),'complete'::text);
update public.bidding_visibility_batches set created_at=now()-interval '16 minutes' where id=:'cached_batch';
select public.request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001') as manual_batch \gset
select pg_temp.check('Fetch latest marks force freshness',(select force_refresh from public.bidding_visibility_batches where id=:'manual_batch'),true);
update public.bidding_visibility_jobs set status='cancelled' where batch_id=:'manual_batch' and keyword_id is distinct from :'keyword_id'::uuid;
select public.claim_visibility_job() as fresh_claim \gset
select pg_temp.check('explicit latest worker starts fresh run',(:'fresh_claim'::jsonb->>'runId')::uuid<>:'forced_run'::uuid,true);
select pg_temp.check('fresh queue claim adds one run',(select count(*) from public.bidding_ranking_runs),:'before_count'::bigint+1);
select pg_temp.check('old observed rank retained',(select organic_position from public.bidding_ranking_results where run_id=:'original_run' and profile_id='aaaaaaaa-0000-0000-0000-000000000001'),4);
rollback;
