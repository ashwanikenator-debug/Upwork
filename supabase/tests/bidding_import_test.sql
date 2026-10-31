begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('9e000000-0000-0000-0000-000000000001','import-manager1@test.example','{"workspace":"bidding"}'),
('9e000000-0000-0000-0000-000000000002','import-manager2@test.example','{"workspace":"bidding"}'),
('9e000000-0000-0000-0000-000000000003','import-bidder@test.example','{"workspace":"bidding"}'),
('9e000000-0000-0000-0000-000000000004','import-handler@test.example','{"workspace":"bidding"}');
select public.onboard_bidding_member('9e000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('9e000000-0000-0000-0000-000000000002','manager',null,null);
select public.onboard_bidding_member('9e000000-0000-0000-0000-000000000003','bidder','9e000000-0000-0000-0000-000000000001',null);
select public.onboard_bidding_member('9e000000-0000-0000-0000-000000000004','bidder','9e000000-0000-0000-0000-000000000002',null);
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9e000000-0000-0000-0000-000000000003',array['9e000000-0000-0000-0000-000000000004']::uuid[]);
insert into public.bidding_upwork_items(profile_id,entity_key,source,source_kind,source_id,occurred_at,date_basis,source_evidence,source_verified) values
('aaaaaaaa-0000-0000-0000-000000000001','p1','bid','proposal','p1','2026-09-30 18:30:00+00','proposal_created','proposal',false),
('aaaaaaaa-0000-0000-0000-000000000001','old','bid','proposal','old','2026-09-30 18:29:59+00','proposal_created','proposal',false),
('aaaaaaaa-0000-0000-0000-000000000001','i1','invitation','invitation','i1',null,'unavailable','received',true),
('aaaaaaaa-0000-0000-0000-000000000001','p2','invitation','proposal','p2','2026-10-10 00:00:00+00','proposal_created','activated',true),
('aaaaaaaa-0000-0000-0000-000000000001','r1','direct_enquiry','direct_message','r1','2026-10-15 00:00:00+00','conversation_started','client started',true);
insert into public.bidding_import_coverage(profile_id,period_start,period_end,proposals_complete,direct_complete) values('aaaaaaaa-0000-0000-0000-000000000001','2026-10-01','2026-10-30',true,true);
insert into public.bidding_connects_daily values('aaaaaaaa-0000-0000-0000-000000000001','2026-10-01',20,20,4,8);
insert into public.bidding_connects_coverage values('aaaaaaaa-0000-0000-0000-000000000001','2026-10-01','2026-10-30',true,'{}',now(),now());
insert into public.bidding_contracts(profile_id,contract_id,started_at,entity_key,fetched_at) values
('aaaaaaaa-0000-0000-0000-000000000001','won-invite','2026-10-11 00:00:00+00','p2',now()),
('aaaaaaaa-0000-0000-0000-000000000001','unmatched','2026-10-15 00:00:00+00',null,now()),
('aaaaaaaa-0000-0000-0000-000000000001','before-india-month','2026-09-30 18:29:59+00',null,now());
insert into public.bidding_contract_coverage values('aaaaaaaa-0000-0000-0000-000000000001','2026-10-01','2026-10-30',true,'{}',now());
do $$ begin
 update public.bidding_upwork_items set source='direct_enquiry' where entity_key='p2';
 raise exception 'FAIL invitation was reclassified';
exception when invalid_parameter_value then raise notice 'PASS verified origin preserved'; end $$;
do $$ begin
 insert into public.bidding_upwork_items select * from public.bidding_upwork_items where entity_key='p1';
 raise exception 'FAIL duplicate import created';
exception when unique_violation then raise notice 'PASS import identity deduplicates'; end $$;
update public.bidding_upwork_items set upstream_status='Hired' where entity_key='p1';
update public.bidding_upwork_items set upstream_status='Offered' where entity_key='p2';
insert into public.bidding_profile_content(profile_id,title) values('aaaaaaaa-0000-0000-0000-000000000001','SEO Expert'),('aaaaaaaa-0000-0000-0000-000000000002','Other profile');
insert into public.bidding_proposal_connects values('aaaaaaaa-0000-0000-0000-000000000001','p1',20,20,20,20,array['Recorded debit only'],now());
set local role authenticated;
select pg_temp.check('first content update is claimed',public.claim_bidding_profile_content('aaaaaaaa-0000-0000-0000-000000000001'),true);
select pg_temp.check('duplicate content update is blocked',public.claim_bidding_profile_content('aaaaaaaa-0000-0000-0000-000000000001'),false);
select pg_temp.check('saved hire status stays with originating bid',(select (x->>'hired')::int from jsonb_array_elements(public.bidding_upwork_report('2026-10-01','2026-10-31')->'statusOutcomes') x where x->>'source'='bid'),1);
select pg_temp.check('saved offer status remains invitation',(select (x->>'offered')::int from jsonb_array_elements(public.bidding_upwork_report('2026-10-01','2026-10-31')->'statusOutcomes') x where x->>'source'='invitation'),1);
select pg_temp.check('activity row exposes its own matched Connects',(select (x->'connects'->>'spent_min')::int from jsonb_array_elements(public.bidding_upwork_report('2026-10-01','2026-10-31')->'items') x where x->>'entity_key'='p1'),20);
select pg_temp.check('projects use contract start date and India boundary',jsonb_array_length(public.bidding_conversion_report('2026-10-01','2026-10-30')->'contracts'),2);
select pg_temp.check('contract reads cannot change verified invitation source',(select source from public.bidding_upwork_items where entity_key='p2'),'invitation');
select pg_temp.check('Connects wallet spend uses requested dates',(public.bidding_connects_report('2026-10-01','2026-10-30')->'profiles'->0->>'spent_min')::int,20);
select pg_temp.check('ambiguous returns preserve upper bound',(public.bidding_connects_report('2026-10-01','2026-10-30')->'profiles'->0->>'returned_max')::int,8);
select pg_temp.check('unimported Connects range has no fake zero',jsonb_array_length(public.bidding_connects_report('2026-09-01','2026-09-30')->'profiles'),0);
select pg_temp.check('owner sees India October activity',(public.bidding_upwork_report('2026-10-01','2026-10-30')->>'itemCount')::int,3);
select pg_temp.check('undated invitations not counted as October',(public.bidding_upwork_report('2026-10-01','2026-10-30')->>'undatedInvitations')::int,1);
select pg_temp.check('invitation response has explicit date basis',(public.bidding_upwork_report('2026-10-01','2026-10-30')->'totals'->>'invitation_responses')::int,1);
select pg_temp.check('provisional sources visible',(public.bidding_upwork_report('2026-10-01','2026-10-30')->'totals'->>'provisional')::int,1);
select pg_temp.check('pagination offset works',jsonb_array_length(public.bidding_upwork_report('2026-10-01','2026-10-30',null,2)->'items'),1);
select pg_temp.check('missing import coverage is not fabricated',jsonb_array_length(public.bidding_upwork_report('2026-09-01','2026-09-30')->'coverage'),0);
select pg_temp.check('next day retains activity coverage',jsonb_array_length(public.bidding_upwork_report('2026-10-01','2026-10-31')->'coverage'),1);
select pg_temp.check('extended activity range remains incomplete',(public.bidding_upwork_report('2026-10-01','2026-10-31')->'coverage'->0->>'proposals_complete'),'false');
select pg_temp.check('extended range retains saved Connects',(public.bidding_connects_report('2026-10-01','2026-10-31')->'profiles'->0->>'spent_min')::int,20);
select pg_temp.check('extended Connects range is partial',(public.bidding_connects_report('2026-10-01','2026-10-31')->'profiles'->0->>'complete'),'false');
select pg_temp.check('partial overlap excludes out of range spend',jsonb_array_length(public.bidding_connects_report('2026-10-15','2026-11-02')->'profiles'),0);
select pg_temp.check('contained full zero Connects remains valid',(public.bidding_connects_report('2026-10-15','2026-10-20')->'profiles'->0->>'spent_min')::int,0);
select pg_temp.check('extended contract range retains coverage',jsonb_array_length(public.bidding_conversion_report('2026-10-01','2026-10-31')->'coverage'),1);
select pg_temp.check('extended contract coverage remains partial',(public.bidding_conversion_report('2026-10-01','2026-10-31')->'coverage'->0->>'complete'),'false');
select pg_temp.check('extended range does not duplicate contracts',jsonb_array_length(public.bidding_conversion_report('2026-10-01','2026-10-31')->'contracts'),2);
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000001';
select pg_temp.check('primary manager reads scoped import',(select count(*) from public.bidding_upwork_items),5::bigint);
select pg_temp.check('primary manager reads Connects for assigned profile',jsonb_array_length(public.bidding_connects_report('2026-10-01','2026-10-30')->'profiles'),1);
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000003';
select pg_temp.check('primary bidder reads assigned import',(select count(*) from public.bidding_upwork_items),5::bigint);
do $$ begin
 insert into public.bidding_upwork_items(profile_id,entity_key,source,source_kind,source_id,date_basis,source_evidence) values('aaaaaaaa-0000-0000-0000-000000000001','bad','bid','proposal','bad','unavailable','none');
 raise exception 'FAIL bidder wrote upstream facts';
exception when insufficient_privilege then raise notice 'PASS upstream facts are read only'; end $$;
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000004';
select pg_temp.check('handler sees assigned profile content only',(select count(*) from public.bidding_profile_content),1::bigint);
select pg_temp.check('enquiry handler does not inherit all profile history',(select count(*) from public.bidding_upwork_items),0::bigint);
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000002';
select pg_temp.check('other manager cannot see per-proposal costs',(select count(*) from public.bidding_proposal_connects),0::bigint);
select pg_temp.check('other manager cannot see totals',(public.bidding_upwork_report('2026-10-01','2026-10-30')->>'itemCount')::int,0);
select pg_temp.check('other manager cannot see Connects totals',jsonb_array_length(public.bidding_connects_report('2026-10-01','2026-10-30')->'profiles'),0);
select pg_temp.check('other manager cannot see overlapping coverage',jsonb_array_length(public.bidding_upwork_report('2026-10-01','2026-10-31')->'coverage'),0);
select pg_temp.check('other manager cannot see contracts',jsonb_array_length(public.bidding_conversion_report('2026-10-01','2026-10-30')->'contracts'),0);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9e000000-0000-0000-0000-000000000004','{}'::uuid[]);
set local role authenticated;
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000001';
select pg_temp.check('old manager loses content review',(select count(*) from public.bidding_profile_content),0::bigint);
select pg_temp.check('old manager loses imported profile visibility',(select count(*) from public.bidding_upwork_items),0::bigint);
select pg_temp.check('old manager loses contract visibility',(select count(*) from public.bidding_contracts),0::bigint);
reset role;
update public.app_users set is_active=false where id='9e000000-0000-0000-0000-000000000004';
set local role authenticated;
set request.jwt.claim.sub='9e000000-0000-0000-0000-000000000004';
select pg_temp.check('inactive member cannot see content',(select count(*) from public.bidding_profile_content),0::bigint);
select pg_temp.check('inactive member sees no history',(select count(*) from public.bidding_upwork_items),0::bigint);
set local role anon;
select pg_temp.check('anonymous cannot read imported activity',(select count(*) from public.bidding_upwork_items),0::bigint);
rollback;
