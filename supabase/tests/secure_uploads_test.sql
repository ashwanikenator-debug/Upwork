begin;
reset role;
insert into auth.users(id,email) values('98100000-0000-0000-0000-000000000001','secure-upload@test.example');
update public.app_users set role='team_member' where id='98100000-0000-0000-0000-000000000001';
insert into public.up_rooms(room_id,org_uid) values('secure_upload_test','org1');
insert into public.outbound_upload_sessions(id,actor_id,room_id,profile_id,status,expires_at,upload_url)
select '98100000-0000-0000-0000-000000000002','98100000-0000-0000-0000-000000000001','secure_upload_test',id,'open',now()+interval '1 minute','https://mcp.upwork.com/test-private'
from public.upwork_profiles limit 1;
select pg_temp.check('secure session seeded',(select count(*) from public.outbound_upload_sessions where room_id='secure_upload_test'),1::bigint);
set role authenticated;
set request.jwt.claim.sub='98100000-0000-0000-0000-000000000001';
select pg_temp.check('browser cannot read secure bearer URLs',(select count(*) from public.outbound_upload_sessions),0::bigint);
with changed as (update public.outbound_upload_sessions set status='sent' where room_id='secure_upload_test' returning *)
select pg_temp.check('browser cannot claim or mark uploads sent',(select count(*) from changed),0::bigint);
reset role;
with claimed as(update public.outbound_upload_sessions set status='claimed' where id='98100000-0000-0000-0000-000000000002' and status='open' returning *)
select pg_temp.check('first sender reserves the upload',(select count(*) from claimed),1::bigint);
with claimed as(update public.outbound_upload_sessions set status='claimed' where id='98100000-0000-0000-0000-000000000002' and status='open' returning *)
select pg_temp.check('second sender cannot reuse the upload',(select count(*) from claimed),0::bigint);

-- Exercise the real byte checks at the five-file boundary in a rollback only.
do $$
declare bytes bytea:=convert_to(repeat('x',7*1024*1024),'UTF8'); files jsonb;
begin
 select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'name','proof-'||i||'.txt','type','text/plain',
   'size',octet_length(bytes),'base64',replace(encode(bytes,'base64'),E'\n',''),'sha256',encode(digest(bytes,'sha256'),'hex')))
 into files from generate_series(1,5) i;
 perform public.store_draft_with_files('98100000-0000-0000-0000-000000000003','98100000-0000-0000-0000-000000000001','secure_upload_test',
   '11111111-1111-1111-1111-111111111111','Five reviewed files',null,files);
 if (select count(*) from public.outbound_draft_files where draft_id='98100000-0000-0000-0000-000000000003')<>5 then raise exception 'FAIL five files not stored'; end if;
 raise notice 'PASS five 7 MB draft files saved atomically (35 MB total)';
 begin
  perform public.store_draft_with_files('98100000-0000-0000-0000-000000000004','98100000-0000-0000-0000-000000000001','secure_upload_test',
   '11111111-1111-1111-1111-111111111111','Too many',null,files||jsonb_build_array(files->0));
  raise exception 'FAIL sixth file accepted';
 exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS six-file draft rejected'; end;
 if exists(select 1 from public.outbound_drafts where id='98100000-0000-0000-0000-000000000004') then raise exception 'FAIL rejected draft partially stored'; end if;
end $$;
rollback;
