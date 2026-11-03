begin;
reset role;
select id as keyword_id from public.bidding_ranking_keywords where query='SEO Expert' \gset
insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,status,checked_count,organic_checked,started_at,finished_at)
values(:'keyword_id','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','ranking','partial',25,25,now()-interval '2 minutes',now()-interval '1 minute');
insert into public.bidding_visibility_batches(profile_id,cycle,force_refresh,priority_at) values
('aaaaaaaa-0000-0000-0000-000000000001','settle-normal',false,now()),
('aaaaaaaa-0000-0000-0000-000000000001','settle-fresh-pending',true,now()),
('aaaaaaaa-0000-0000-0000-000000000001','settle-fresh-satisfied',true,now()-interval '3 minutes'),
('aaaaaaaa-0000-0000-0000-000000000002','settle-other-context',false,now());
insert into public.bidding_visibility_jobs(batch_id,keyword_id,retry_at,error)
select id,:'keyword_id',now()-interval '1 hour','Old paused message' from public.bidding_visibility_batches where cycle like 'settle-%';
select count(*) as before_runs from public.bidding_ranking_runs \gset
select pg_temp.check('cache settles normal and already-fresh duplicate jobs in one pass',public.settle_cached_ranking_jobs(),2);
select pg_temp.check('cache cleanup creates no new search',(select count(*) from public.bidding_ranking_runs),:'before_runs'::bigint);
select pg_temp.check('old pause text and retry time are cleared',(select count(*) from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.cycle in ('settle-normal','settle-fresh-satisfied') and j.status='complete' and j.retry_at is null and j.error is null),2::bigint);
select pg_temp.check('new explicit latest request remains queued',(select j.status from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.cycle='settle-fresh-pending'),'queued'::text);
select pg_temp.check('another reference account is not silently satisfied',(select j.status from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.cycle='settle-other-context'),'queued'::text);
select pg_temp.check('settling repeats are idempotent',public.settle_cached_ranking_jobs(),0);
set local role authenticated;
do $$ begin
 perform public.settle_cached_ranking_jobs();raise exception 'FAIL browser closed queued requests';
exception when insufficient_privilege then raise notice 'PASS cached queue settlement is server only';end $$;
rollback;
