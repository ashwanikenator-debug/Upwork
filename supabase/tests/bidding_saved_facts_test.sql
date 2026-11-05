begin;
reset role;
insert into public.upwork_profiles(id,label,org_uid,upwork_user_id,access_token_ct,access_token_iv,access_token_tag,refresh_token_ct,refresh_token_iv,refresh_token_tag) values
 ('9b930000-0000-0000-0000-000000000001','Saved facts test','saved-org','member','x','x','x','x','x','x'),
 ('9b930000-0000-0000-0000-000000000002','Revoked test','saved-revoked','member','x','x','x','x','x','x'),
 ('9b930000-0000-0000-0000-000000000003','Shared A','saved-shared','a','x','x','x','x','x','x'),
 ('9b930000-0000-0000-0000-000000000004','Shared B','saved-shared','b','x','x','x','x','x','x');
update public.upwork_profiles set revoked_at=now() where id='9b930000-0000-0000-0000-000000000002';
insert into public.up_proposals(proposal_id,org_uid,status,created_at_upwork,fetched_at) values
 ('saved-new','saved-org','Accepted','2026-11-01 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-invite','saved-org','Activated','2026-11-04 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-verified','saved-org','Hired','2026-11-02 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-pending','saved-org','Pending','2026-11-02 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-future','saved-org','Accepted','2026-11-10 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-undated','saved-org','Accepted',null,'2026-11-05 12:00+05:30'),
 ('saved-unknown','saved-org','Unrecognized','2026-11-02 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-revoked','saved-revoked','Accepted','2026-11-02 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-shared','saved-shared','Accepted','2026-11-02 00:00+05:30','2026-11-05 12:00+05:30');
insert into public.bidding_upwork_items(profile_id,entity_key,source,source_kind,source_id,occurred_at,date_basis,source_evidence,source_verified,fetched_at) values
 ('9b930000-0000-0000-0000-000000000001','proposal:saved-verified','invitation','proposal','saved-verified','2026-10-20 00:00+05:30','proposal_created','Verified origin',true,'2026-10-30 12:00+05:30');
insert into public.up_contracts(contract_id,org_uid,title,status,started_at,fetched_at) values
 ('saved-contract','saved-org','Saved project','ACTIVE','2026-11-03 00:00+05:30','2026-11-05 12:00+05:30'),
 ('saved-future-contract','saved-org','Future','ACTIVE','2026-12-01 00:00+05:30','2026-11-05 12:00+05:30');

set local role service_role;
select public.refresh_bidding_saved_facts();
select pg_temp.check('repeated mirror bridge does not rewrite or duplicate facts',public.refresh_bidding_saved_facts(),'{"proposals":0,"contracts":0}'::jsonb);
reset role;
select pg_temp.check('only dated submitted observations with unambiguous active profile are retained',(select count(*)::int from bidding_upwork_items where profile_id='9b930000-0000-0000-0000-000000000001'),3);
select pg_temp.check('activated proposals retain verified invitation response source',(select source||':'||date_basis from bidding_upwork_items where source_id='saved-invite'),'invitation:proposal_created');
select pg_temp.check('a previously verified origin is never replaced',(select source||':'||source_evidence from bidding_upwork_items where source_id='saved-verified'),'invitation:Verified origin');
select pg_temp.check('canonical activity date is never moved by a later observation',(select (occurred_at at time zone 'Asia/Kolkata')::date from bidding_upwork_items where source_id='saved-verified'),'2026-10-20'::date);
select pg_temp.check('ambiguous shared and revoked profiles receive no attribution',(select count(*)::int from bidding_upwork_items where profile_id in('9b930000-0000-0000-0000-000000000002','9b930000-0000-0000-0000-000000000003','9b930000-0000-0000-0000-000000000004')),0);
select pg_temp.check('contract starts remain separate and future contracts are excluded',(select count(*)::int from bidding_contracts where profile_id='9b930000-0000-0000-0000-000000000001'),1);
select pg_temp.check('observing facts never fabricates full history coverage',(select count(*)::int from bidding_import_coverage where profile_id='9b930000-0000-0000-0000-000000000001'),0);
select pg_temp.check('observing contracts never fabricates full history coverage',(select count(*)::int from bidding_contract_coverage where profile_id='9b930000-0000-0000-0000-000000000001'),0);

set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.check('owner sees saved November observations at India midnight',(bidding_upwork_report('2026-11-01','2026-11-05','9b930000-0000-0000-0000-000000000001')->>'itemCount')::int,2);
select pg_temp.check('owner sees saved project without an exhaustive history scan',jsonb_array_length(bidding_conversion_report('2026-11-01','2026-11-05','9b930000-0000-0000-0000-000000000001')->'contracts'),1);
do $$ begin
 perform refresh_bidding_saved_facts();
 raise exception 'FAIL authenticated user invoked service-only bridge';
exception when insufficient_privilege then raise notice 'PASS authenticated bridge mutation rejected'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select pg_temp.check('unassigned manager cannot read another profile saved facts',(bidding_upwork_report('2026-11-01','2026-11-05','9b930000-0000-0000-0000-000000000001')->>'itemCount')::int,0);
reset role;
rollback;
