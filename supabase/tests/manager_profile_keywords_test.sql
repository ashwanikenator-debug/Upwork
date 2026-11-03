begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('9a000000-0000-0000-0000-000000000001','tracker-manager1@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000002','tracker-manager2@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000003','tracker-bidder1@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000004','tracker-bidder2@test.example','{"workspace":"bidding"}');
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000002','manager',null,null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000003','bidder','9a000000-0000-0000-0000-000000000001',null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000004','bidder','9a000000-0000-0000-0000-000000000002',null);
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000003',array['9a000000-0000-0000-0000-000000000004']::uuid[]);
update public.upwork_profiles set public_profile_url='https://www.upwork.com/freelancers/~managerauto' where id='aaaaaaaa-0000-0000-0000-000000000001';

set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select pg_temp.check('primary manager can manage targets',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),true);
select public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Manager automatic query','secondary','aaaaaaaa-0000-0000-0000-000000000001') as auto_request \gset
select pg_temp.check('manager automatically queues within assigned search context',:'auto_request'::jsonb->>'state','queued'::text);
do $$ begin
 perform public.manage_profile_keyword_and_queue('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Manager foreign reference','secondary','aaaaaaaa-0000-0000-0000-000000000002');
 raise exception 'FAIL manager selected foreign search account';
exception when insufficient_privilege then raise notice 'PASS manager cannot queue through another search account';end $$;
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Manager test keyword','primary') as keyword_id \gset
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','edit',:'keyword_id','Manager edited keyword') as edited_id \gset
select pg_temp.check('manager rename preserves Primary focus',(select priority from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' and keyword_id=:'edited_id'),'primary'::text);
select public.start_bidding_ranking(:'edited_id','aaaaaaaa-0000-0000-0000-000000000001','ranking') as run_id \gset
select pg_temp.check('manager reads own check',(select count(*) from public.bidding_ranking_runs where id=:'run_id'),1::bigint);
select pg_temp.check('no OAuth exposure',(select count(*) from public.upwork_profiles),0::bigint);
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','delete',:'edited_id',null);
select pg_temp.check('keyword history preserved',(select count(*) from public.bidding_ranking_runs where id=:'run_id'),1::bigint);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000002','add',null,'Wrong team','primary');
 raise exception 'FAIL other team changed';
exception when insufficient_privilege then raise notice 'PASS other profile blocked'; end $$;
do $$ begin
 perform public.start_bidding_ranking((select id from public.bidding_ranking_keywords limit 1),'aaaaaaaa-0000-0000-0000-000000000001','demand');
 raise exception 'FAIL manager demand allowed';
exception when insufficient_privilege then raise notice 'PASS demand remains owner only'; end $$;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000002';
select pg_temp.check('handler manager cannot edit primary targets',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),false);
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000003';
select pg_temp.check('bidder remains read only',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),false);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Bidder unauthorized','primary');
 raise exception 'FAIL bidder changed targets';
exception when insufficient_privilege then raise notice 'PASS bidder mutation blocked'; end $$;
reset role;
update public.app_users set is_active=false where id='9a000000-0000-0000-0000-000000000001';
set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select pg_temp.check('inactive manager cannot manage',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),false);
reset role;
update public.app_users set is_active=true where id='9a000000-0000-0000-0000-000000000001';
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000004','{}'::uuid[]);
set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select pg_temp.check('old manager loses keyword access',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),false);
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000002';
select pg_temp.check('new manager gains scoped access',public.can_manage_profile_keywords('aaaaaaaa-0000-0000-0000-000000000001'),true);
rollback;
