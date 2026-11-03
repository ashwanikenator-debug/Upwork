begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select id as reference_id from public.upwork_profiles where revoked_at is null order by label,id limit 1 \gset
update public.upwork_profiles set public_profile_url='https://www.upwork.com/freelancers/~auto1' where id='aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check('linking a profile automatically queues its tracked keywords',
 (select count(distinct j.keyword_id) from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where b.profile_id=:'reference_id' and j.status='queued'),
 (select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001'));
select count(*) as before_repeat from public.bidding_visibility_jobs \gset
update public.upwork_profiles set public_profile_url=public_profile_url where id='aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check('syncing the same public link does not create more requests',(select count(*) from public.bidding_visibility_jobs),:'before_repeat'::bigint);
set local role authenticated;
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Automatic first query','secondary',:'reference_id') as added \gset
select pg_temp.check('new keyword queues its first check automatically',:'added'::jsonb->>'state','queued'::text);
reset role;
select count(*) as before_focus from public.bidding_visibility_jobs \gset
set local role authenticated;
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','edit',(:'added'::jsonb->>'id')::uuid,'Automatic first query','primary',:'reference_id') as focus \gset
select pg_temp.check('focus-only edit does not queue another search',:'focus'::jsonb->>'state','unchanged'::text);
reset role;
select pg_temp.check('focus keeps queue size unchanged',(select count(*) from public.bidding_visibility_jobs),:'before_focus'::bigint);
-- Every matching profile's observation is saved by one shared-account search.
update public.upwork_profiles set public_profile_url='https://www.upwork.com/freelancers/~auto2' where id='aaaaaaaa-0000-0000-0000-000000000002';
insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,status,checked_count,organic_checked,started_at,finished_at)
values((:'added'::jsonb->>'id')::uuid,:'reference_id','11111111-1111-1111-1111-111111111111','ranking','partial',25,25,now()-interval '2 minutes',now()-interval '1 minute') returning id as saved_run \gset
insert into public.bidding_ranking_results(run_id,profile_id,organic_position,status) values
(:'saved_run','aaaaaaaa-0000-0000-0000-000000000001',4,'found'),(:'saved_run','aaaaaaaa-0000-0000-0000-000000000002',6,'found');
select count(*) as before_cached from public.bidding_visibility_jobs \gset
set local role authenticated;
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000002','add',null,'Automatic first query','secondary',:'reference_id') as reused \gset
select pg_temp.check('new target reuses a valid existing observation',:'reused'::jsonb->>'state','saved'::text);
reset role;
select pg_temp.check('cached auto check creates no new job',(select count(*) from public.bidding_visibility_jobs),:'before_cached'::bigint);
-- Add a truly new identity after an older cached search: a fresh observation is required.
insert into public.upwork_profiles(id,label,public_profile_url,access_token_ct,access_token_iv,access_token_tag,refresh_token_ct,refresh_token_iv,refresh_token_tag)
values('9e000000-0000-0000-0000-000000000088','New automatically linked profile','https://www.upwork.com/freelancers/~auto88','test','test','test','test','test','test');
select pg_temp.check('new linked profile receives defaults before automatic queueing',
 (select count(*) from public.bidding_profile_keywords where profile_id='9e000000-0000-0000-0000-000000000088'),
 (select count(*) from public.bidding_ranking_keywords where active and is_default));
set local role authenticated;
select public.manage_profile_keyword_and_queue('9e000000-0000-0000-0000-000000000088','add',null,'Automatic first query','secondary',:'reference_id') as new_identity \gset
select pg_temp.check('old cache cannot pretend to know a newly linked identity',:'new_identity'::jsonb->>'state','queued'::text);
reset role;
select pg_temp.check('new identity request bypasses only stale identity cache',
 (select b.force_refresh from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.id=(:'new_identity'::jsonb->>'jobId')::uuid),true);
set local role authenticated;
do $$ begin
 perform public.enqueue_initial_ranking(gen_random_uuid(),gen_random_uuid(),auth.uid(),gen_random_uuid(),true);
 raise exception 'FAIL browser called trusted initial queue';
exception when insufficient_privilege then raise notice 'PASS trusted initial queue is server only';end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Unauthorized automatic query','secondary','aaaaaaaa-0000-0000-0000-000000000001');
 raise exception 'FAIL unrelated bidder queued a keyword';
exception when insufficient_privilege then raise notice 'PASS auto check preserves keyword permissions';end $$;
rollback;

-- Exercise the worker, not just enqueueing: this keyword belongs only to a
-- target profile, while the search account has a different keyword list.
begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select id as shared_reference from public.upwork_profiles where revoked_at is null order by label,id limit 1 \gset
update public.upwork_profiles set public_profile_url='https://www.upwork.com/freelancers/~scope2' where id='aaaaaaaa-0000-0000-0000-000000000002';
update public.bidding_visibility_jobs set status='cancelled' where status in ('queued','running');
set local role authenticated;
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000002','add',null,'Target exclusive keyword','secondary',:'shared_reference') as exclusive \gset
reset role;
select pg_temp.check('search account does not inherit target keywords',
 exists(select 1 from public.bidding_profile_keywords where profile_id=:'shared_reference' and keyword_id=(:'exclusive'::jsonb->>'id')::uuid),false);
select public.claim_visibility_job() as initial_claim \gset
select pg_temp.check('worker runs a new keyword belonging only to another target',
 (:'initial_claim'::jsonb->>'id')::uuid,(:'exclusive'::jsonb->>'jobId')::uuid);
select public.finish_bidding_ranking((:'initial_claim'::jsonb->>'runId')::uuid,'partial',25,25,null,null,
 jsonb_build_array(jsonb_build_object('profile_id','aaaaaaaa-0000-0000-0000-000000000002','organic_position',8,'status','found')));
update public.bidding_visibility_jobs set status='queued' where id=(:'exclusive'::jsonb->>'jobId')::uuid;
select pg_temp.check('target scoped job can settle from its shared account cache',public.settle_cached_ranking_jobs(),1);
-- Removing all requesting targets cancels their stale request, without changing
-- the reference account's own tracking list.
update public.bidding_visibility_jobs set status='queued' where id=(:'exclusive'::jsonb->>'jobId')::uuid;
delete from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000002' and keyword_id=(:'exclusive'::jsonb->>'id')::uuid;
select public.claim_visibility_job();
select pg_temp.check('removed target keyword cancels the automatic request',
 (select status from public.bidding_visibility_jobs where id=(:'exclusive'::jsonb->>'jobId')::uuid),'cancelled'::text);
rollback;
