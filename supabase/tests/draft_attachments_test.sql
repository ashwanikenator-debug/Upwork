begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email) values ('98000000-0000-0000-0000-000000000001','draft-author@test.example');
update public.app_users set role='team_member' where id='98000000-0000-0000-0000-000000000001';
insert into public.up_rooms(room_id,org_uid) values('draft_file_test','org1');
create function pg_temp.submit_file(p_id uuid,p_bad boolean default false) returns uuid language sql as $$
 select public.store_draft_with_files(p_id,'98000000-0000-0000-0000-000000000001','draft_file_test','11111111-1111-1111-1111-111111111111','Please review',null,
 jsonb_build_array(jsonb_build_object('id','98000000-0000-0000-0000-000000000003','name','proof.txt','type','text/plain','size',case when p_bad then 100 else 5 end,'base64','aGVsbG8=','sha256',encode(digest('hello','sha256'),'hex'))));
$$;
select pg_temp.submit_file('98000000-0000-0000-0000-000000000002');
select pg_temp.submit_file('98000000-0000-0000-0000-000000000002');
select pg_temp.check('draft retry creates one draft',(select count(*) from public.outbound_drafts where room_id='draft_file_test'),1::bigint);
select pg_temp.check('draft retry creates one file',(select count(*) from public.outbound_draft_files where draft_id='98000000-0000-0000-0000-000000000002'),1::bigint);
select pg_temp.check('draft metadata excludes file bytes',(select attachments->0 ? 'base64' from public.outbound_drafts where id='98000000-0000-0000-0000-000000000002'),false);
do $$ begin
 perform pg_temp.submit_file('98000000-0000-0000-0000-000000000004',true);
 raise exception 'FAIL bad bytes saved';
exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS invalid file fails atomically'; end $$;
select pg_temp.check('failed file leaves no draft',(select count(*) from public.outbound_drafts where id='98000000-0000-0000-0000-000000000004'),0::bigint);
do $$ begin
 update public.outbound_drafts set attachments='[]' where id='98000000-0000-0000-0000-000000000002';
 raise exception 'FAIL attachments replaced';
exception when insufficient_privilege then raise notice 'PASS submitted file manifest immutable'; end $$;
do $$ begin
 update public.outbound_drafts set room_id='other' where id='98000000-0000-0000-0000-000000000002';
 raise exception 'FAIL attachment moved to other room';
exception when insufficient_privilege then raise notice 'PASS submitted file cannot change conversation'; end $$;
set role authenticated;
set request.jwt.claim.sub='98000000-0000-0000-0000-000000000001';
select pg_temp.check('file bytes unavailable to direct browser query',(select count(*) from public.outbound_draft_files),0::bigint);
do $$ begin
 perform public.store_draft_with_files('98000000-0000-0000-0000-000000000005',auth.uid(),'draft_file_test','11111111-1111-1111-1111-111111111111','forged',null,'[]');
 raise exception 'FAIL browser calls service operation';
exception when insufficient_privilege then raise notice 'PASS draft storage server only even with default grant'; end $$;
reset role;
update public.app_users set is_active=false where id='98000000-0000-0000-0000-000000000001';
do $$ begin
 perform pg_temp.submit_file('98000000-0000-0000-0000-000000000005');
 raise exception 'FAIL inactive author saved draft';
exception when insufficient_privilege then raise notice 'PASS inactive draft author denied'; end $$;
rollback;
