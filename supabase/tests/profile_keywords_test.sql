begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.check('profile defaults seeded',(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001'),(select count(*) from public.bidding_ranking_keywords where is_default and active));
select id as original from public.bidding_ranking_keywords where query='SEO Expert' \gset
select public.start_bidding_ranking(:'original','aaaaaaaa-0000-0000-0000-000000000001','ranking') as saved_run \gset
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','edit',:'original','  Ecommerce   SEO  ') as edited \gset
select pg_temp.check('local edit normalized',(select query from public.bidding_ranking_keywords where id=:'edited'),'Ecommerce SEO'::text);
select pg_temp.check('local edit removed original selection',(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' and keyword_id=:'original'),0::bigint);
select pg_temp.check('other profile original retained',(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000002' and keyword_id=:'original'),1::bigint);
select pg_temp.check('custom keyword not default',(select is_default from public.bidding_ranking_keywords where id=:'edited'),false);
select pg_temp.check('history query unchanged',(select k.query from public.bidding_ranking_runs r join public.bidding_ranking_keywords k on k.id=r.keyword_id where r.id=:'saved_run'),'SEO Expert'::text);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'ECOMMERCE SEO');
 raise exception 'FAIL duplicate accepted';
exception when unique_violation then raise notice 'PASS per-profile duplicate refused'; end $$;
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000002','add',null,'Ecommerce SEO') as shared \gset
select pg_temp.check('identical search reused across profiles',:'shared'::uuid,:'edited'::uuid);
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','delete',:'edited',null);
select pg_temp.check('delete does not affect second profile',(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000002' and keyword_id=:'shared'),1::bigint);
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Ecommerce SEO') as restored \gset
select pg_temp.check('readd retains search identity',:'restored'::uuid,:'edited'::uuid);
reset role;
-- A new profile gets defaults, not another profile's custom targets.
insert into public.upwork_profiles(id,label,access_token_ct,access_token_iv,access_token_tag,refresh_token_ct,refresh_token_iv,refresh_token_tag)
values ('9e000000-0000-0000-0000-000000000099','Keyword defaults test','test','test','test','test','test','test');
select pg_temp.check('new profile gets default targets',(select count(*) from public.bidding_profile_keywords where profile_id='9e000000-0000-0000-0000-000000000099'),(select count(*) from public.bidding_ranking_keywords where active and is_default));
select pg_temp.check('new profile excludes custom targets',(select count(*) from public.bidding_profile_keywords where profile_id='9e000000-0000-0000-0000-000000000099' and keyword_id=:'edited'),0::bigint);
set local role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Not authorized');
 raise exception 'FAIL non-owner mutated targets';
exception when insufficient_privilege then raise notice 'PASS targets owner-only'; end $$;
reset role;
update public.app_users set is_active=false where id='11111111-1111-1111-1111-111111111111';
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.check('inactive session cannot read targets',(select count(*) from public.bidding_profile_keywords),0::bigint);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','delete',(select id from public.bidding_ranking_keywords limit 1),null);
 raise exception 'FAIL inactive owner mutated targets';
exception when insufficient_privilege then raise notice 'PASS inactive owner mutation blocked'; end $$;
rollback;
