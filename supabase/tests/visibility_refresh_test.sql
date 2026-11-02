begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table visibility_test_batch as select public.request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001') as id;
select pg_temp.check('refresh repeated click reuses queue',public.request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001')::text,(select id::text from visibility_test_batch));
select pg_temp.check('queue has one content job',(select count(*) from public.bidding_visibility_jobs where batch_id=(select id from visibility_test_batch) and keyword_id is null),1::bigint);
select pg_temp.check('queue captures current target list',(select count(*) from public.bidding_visibility_jobs where batch_id=(select id from visibility_test_batch) and keyword_id is not null),(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.check('worker claims one job',public.claim_visibility_job() is not null,true);
select pg_temp.check('second worker cannot overlap',public.claim_visibility_job() is null,true);
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001');raise exception 'FAIL unrelated user queued refresh';
exception when insufficient_privilege then raise notice 'PASS unrelated user cannot queue refresh';end $$;
do $$ begin
 perform public.claim_visibility_job();raise exception 'FAIL browser claimed worker';
exception when insufficient_privilege then raise notice 'PASS browser cannot claim background job';end $$;
reset role;
rollback;
