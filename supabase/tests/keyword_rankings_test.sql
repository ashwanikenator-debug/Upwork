begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='SEO Expert'),'aaaaaaaa-0000-0000-0000-000000000001','ranking') as ranking_run \gset
select pg_temp.check('owner sees ranking run',(select count(*) from public.bidding_ranking_runs),1::bigint);
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='Technical SEO'),'aaaaaaaa-0000-0000-0000-000000000001','ranking');
 raise exception 'FAIL overlapping ranking check allowed';
exception when object_not_in_prerequisite_state then raise notice 'PASS overlap check refused'; end $$;
reset role;
select public.finish_bidding_ranking(:'ranking_run','complete',25,23,null,null,'[{"profile_id":"aaaaaaaa-0000-0000-0000-000000000001","organic_position":3,"result_position":5,"boosted_position":1,"status":"found"}]');
set local role authenticated;
select pg_temp.check('owner sees own-profile observation',(select count(*) from public.bidding_ranking_results),1::bigint);
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords where query='Technical SEO'),'aaaaaaaa-0000-0000-0000-000000000001','demand');
 raise exception 'FAIL search cooldown missing';
exception when object_not_in_prerequisite_state then raise notice 'PASS search cooldown'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select pg_temp.check('non-owner cannot read management runs',(select count(*) from public.bidding_ranking_runs),0::bigint);
select pg_temp.check('non-owner cannot read management results',(select count(*) from public.bidding_ranking_results),0::bigint);
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords limit 1),'aaaaaaaa-0000-0000-0000-000000000001','ranking');
 raise exception 'FAIL manager spent search budget';
exception when insufficient_privilege then raise notice 'PASS owner-only checks'; end $$;
do $$ begin
 perform public.finish_bidding_ranking('00000000-0000-0000-0000-000000000001','complete',0,0,null,null,'[]');
 raise exception 'FAIL browser could forge positions';
exception when insufficient_privilege then raise notice 'PASS observations server-only'; end $$;
reset role;
update public.app_users set is_active=false where id='11111111-1111-1111-1111-111111111111';
set local role authenticated;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select pg_temp.check('inactive owner cannot read ranks',(select count(*) from public.bidding_ranking_results),0::bigint);
set local role anon;
select pg_temp.check('anonymous cannot read ranks',(select count(*) from public.bidding_ranking_results),0::bigint);
rollback;
