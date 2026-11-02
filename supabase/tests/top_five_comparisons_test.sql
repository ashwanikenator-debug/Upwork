begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table top5_batch as select request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001') id;
with b as (insert into bidding_visibility_batches(profile_id,cycle,created_at) values('aaaaaaaa-0000-0000-0000-000000000001','comparison:test',now()+interval '1 second') returning id)
insert into bidding_visibility_jobs(batch_id,benchmark_key) select id,'~test' from b;
select pg_temp.check('comparison-only batch does not swallow Fetch latest',request_visibility_refresh('aaaaaaaa-0000-0000-0000-000000000001')::text,(select id::text from top5_batch));
select pg_temp.check('manual refresh gains priority',(select priority_at is not null from bidding_visibility_batches where id=(select id from top5_batch)),true);
select pg_temp.check('manual profile is claimed first',(claim_visibility_job()->>'profileId'),'aaaaaaaa-0000-0000-0000-000000000001');
with run as (insert into bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,status) select id,'aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','ranking','complete' from bidding_ranking_keywords limit 1 returning *)
insert into bidding_benchmarks(run_id,profile_id,keyword_id,items) select id,reference_profile_id,keyword_id,'[]' from run;
select pg_temp.check('owner sees stored benchmark',(select count(*) from bidding_benchmarks),1::bigint);
insert into bidding_public_snapshots(profile_key,content,fetched_at) values('~publicsample','{"name":"Public Sample","sections":{"title":"SEO"}}',now());
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select pg_temp.check('raw public cache is not a browser data source',(select count(*) from bidding_public_snapshots),0::bigint);
select pg_temp.check('unassigned user cannot read benchmark',(select count(*) from bidding_benchmarks),0::bigint);
reset role;
rollback;
