begin;
-- A room list may omit contractStatus even though the exact linked contract
-- has a known status. Keep the source so later contract refreshes can update
-- inferred values without overriding an explicit status from the room API.
alter table public.up_rooms add column if not exists contract_status_inferred boolean not null default false;

create or replace function public.fill_room_contract_status() returns trigger
language plpgsql security definer set search_path=public as $$
declare known_status text;
begin
 if new.contract_status_inferred or nullif(trim(new.contract_status),'') is null then
  select nullif(upper(trim(c.status)),'') into known_status from public.up_contracts c
   where c.contract_id=new.contract_id and c.org_uid=new.org_uid;
  new.contract_status:=known_status;
  new.contract_status_inferred:=known_status is not null;
 end if;
 return new;
end $$;
drop trigger if exists room_contract_status_fallback on public.up_rooms;
create trigger room_contract_status_fallback before insert or update of contract_id,org_uid,contract_status,contract_status_inferred
 on public.up_rooms for each row execute function public.fill_room_contract_status();

create or replace function public.refresh_inferred_room_contract_status() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 update public.up_rooms r set contract_status=nullif(upper(trim(new.status)),''),
   contract_status_inferred=nullif(trim(new.status),'') is not null
 where r.contract_id=new.contract_id and r.org_uid=new.org_uid
   and (r.contract_status_inferred or nullif(trim(r.contract_status),'') is null)
   and (r.contract_status is distinct from nullif(upper(trim(new.status)),'')
     or r.contract_status_inferred is distinct from (nullif(trim(new.status),'') is not null));
 return new;
end $$;
drop trigger if exists contract_refresh_room_status on public.up_contracts;
create trigger contract_refresh_room_status after insert or update of status,org_uid,contract_id
 on public.up_contracts for each row execute function public.refresh_inferred_room_contract_status();

update public.up_rooms r set contract_status=upper(trim(c.status)),contract_status_inferred=true
 from public.up_contracts c where c.contract_id=r.contract_id and c.org_uid=r.org_uid
 and nullif(trim(r.contract_status),'') is null and nullif(trim(c.status),'') is not null;

revoke all on function public.fill_room_contract_status() from public,anon,authenticated;
revoke all on function public.refresh_inferred_room_contract_status() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
