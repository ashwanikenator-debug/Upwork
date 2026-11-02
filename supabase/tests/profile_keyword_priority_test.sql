begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.check('existing keyword targets have no invented Primary focus',(select count(*) from public.bidding_profile_keywords where priority='primary'),0::bigint);
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Priority Local SEO','primary') as first_key \gset
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Priority Shopify SEO','primary') as second_key \gset
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Priority Technical SEO','primary') as third_key \gset
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000002','add',null,'Priority Local SEO') as other_key \gset
select pg_temp.check('shared query has independent profile priority',(select priority from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000002' and keyword_id=:'other_key'),'secondary'::text);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Fourth primary','primary');
 raise exception 'FAIL fourth Primary accepted';
exception when invalid_parameter_value then raise notice 'PASS fourth Primary rejected'; end $$;
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',(select keyword_id from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' and priority='primary' limit 1),'Sneaky fourth','primary');
 raise exception 'FAIL add excluded existing Primary from cap';
exception when invalid_parameter_value then raise notice 'PASS add cannot bypass focus cap'; end $$;
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','edit',:'first_key','Priority Local SEO renamed') as renamed \gset
select pg_temp.check('renaming at limit preserves focus',(select priority from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' and keyword_id=:'renamed'),'primary'::text);
select pg_temp.check('original search query retained',(select query from public.bidding_ranking_keywords where id=:'first_key'),'Priority Local SEO'::text);
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','edit',:'renamed','Priority Local SEO renamed','secondary');
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Replacement focus','primary');
select pg_temp.check('demotion frees one Primary slot',(select count(*) from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000001' and priority='primary'),3::bigint);
do $$ begin
 perform public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','add',null,'Invalid focus','urgent');
 raise exception 'FAIL invalid focus accepted';
exception when invalid_parameter_value then raise notice 'PASS invalid focus rejected'; end $$;
select public.manage_profile_keyword('aaaaaaaa-0000-0000-0000-000000000001','delete',:'second_key',null);
select pg_temp.check('removal leaves other profile intact',(select priority from public.bidding_profile_keywords where profile_id='aaaaaaaa-0000-0000-0000-000000000002' and keyword_id=:'other_key'),'secondary'::text);
rollback;
