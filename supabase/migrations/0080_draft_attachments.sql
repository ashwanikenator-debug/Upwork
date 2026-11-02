begin;
alter table public.outbound_drafts add column if not exists attachments jsonb not null default '[]'::jsonb
 check(jsonb_typeof(attachments)='array' and jsonb_array_length(attachments)<=5);
-- File bytes never ride along with inbox or approvals list queries.
create table if not exists public.outbound_draft_files (
 id uuid primary key, draft_id uuid not null references public.outbound_drafts(id),
 name text not null, type text not null, size integer not null check(size between 1 and 7340032),
 sha256 text not null check(length(sha256)=64), base64 text not null
);
create index if not exists outbound_draft_files_draft on public.outbound_draft_files(draft_id);
alter table public.outbound_draft_files enable row level security;
revoke all on public.outbound_draft_files from public,anon,authenticated;
grant select,insert on public.outbound_draft_files to service_role;

create or replace function public.guard_draft_attachment_identity() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.attachments is distinct from old.attachments or
  (jsonb_array_length(old.attachments)>0 and (new.room_id is distinct from old.room_id or new.author_id is distinct from old.author_id or new.owner_id is distinct from old.owner_id))
 then raise exception 'Submitted attachments and their recipients cannot be changed. Withdraw and create a new draft.' using errcode='42501'; end if;
 return new;
end $$;
drop trigger if exists draft_attachment_identity on public.outbound_drafts;
create trigger draft_attachment_identity before update on public.outbound_drafts
 for each row execute function public.guard_draft_attachment_identity();

-- The Server Action checks current room access and approver send authority.
-- Only the service role can call this atomic storage operation.
create or replace function public.store_draft_with_files(p_id uuid,p_actor uuid,p_room text,p_owner uuid,p_body text,p_note text,p_files jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare item jsonb; manifest jsonb; bytes bytea; total integer:=0;
begin
 if current_setting('role',true) in ('anon','authenticated') then raise exception 'Server only operation' using errcode='42501'; end if;
 if not exists(select 1 from public.app_users where id=p_actor and is_active and role='team_member') then
  raise exception 'Active team member required' using errcode='42501'; end if;
 if not exists(select 1 from public.app_users where id=p_owner and is_active and role in ('team_lead','manager','owner')) then
  raise exception 'Active approver required' using errcode='42501'; end if;
 if public.secondary_chat_only(p_room,p_actor) then raise exception 'Secondary access is view-only' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('draft-create:'||p_actor));
 if exists(select 1 from public.outbound_drafts where id=p_id) then
  if exists(select 1 from public.outbound_drafts where id=p_id and author_id=p_actor and room_id=p_room and owner_id=p_owner and body=p_body and note is not distinct from p_note
   and (select coalesce(jsonb_agg(v-'id'),'[]') from jsonb_array_elements(attachments) v) = (select coalesce(jsonb_agg(v-'id'-'base64'),'[]') from jsonb_array_elements(p_files) v)) then return p_id; end if;
  raise exception 'This draft was already submitted with different content. Refresh to review or withdraw it before creating another.' using errcode='42501';
 end if;
 if p_files is null or jsonb_typeof(p_files)<>'array' or jsonb_array_length(p_files)>5 then raise exception 'Up to five files allowed'; end if;
 for item in select value from jsonb_array_elements(p_files) loop
  if length(item->>'base64')>9786712 or coalesce(length(item->>'name'),0) not between 1 and 200 then raise exception 'Invalid attachment'; end if;
  bytes:=decode(item->>'base64','base64');
  if bytes is null or octet_length(bytes) not between 1 and 7340032 or octet_length(bytes) is distinct from (item->>'size')::integer
    or encode(digest(bytes,'sha256'),'hex') is distinct from item->>'sha256' then raise exception 'Invalid file content'; end if;
  total:=total+octet_length(bytes);
 end loop;
 if total>10485760 then raise exception 'Draft attachments exceed 10 MB'; end if;
 select coalesce(jsonb_agg(value-'base64'),'[]'::jsonb) into manifest from jsonb_array_elements(p_files);
 insert into public.outbound_drafts(id,room_id,author_id,owner_id,body,note,attachments)
 values(p_id,p_room,p_actor,p_owner,p_body,p_note,manifest);
 insert into public.outbound_draft_files(id,draft_id,name,type,size,sha256,base64)
 select (value->>'id')::uuid,p_id,value->>'name',value->>'type',(value->>'size')::integer,value->>'sha256',value->>'base64' from jsonb_array_elements(p_files);
 return p_id;
end $$;
revoke all on function public.store_draft_with_files(uuid,uuid,text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.store_draft_with_files(uuid,uuid,text,uuid,text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
