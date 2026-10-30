-- Private request fingerprints only: never store emails, passwords or reset tokens.
create table if not exists public.password_recovery_requests (
  id bigint generated always as identity primary key,
  subject_hash text not null,
  source_hash text not null,
  kind text not null check(kind in ('request','redeem')),
  created_at timestamptz not null default now()
);
create index if not exists password_recovery_recent on public.password_recovery_requests(created_at);
alter table public.password_recovery_requests enable row level security;
revoke all on public.password_recovery_requests from anon,authenticated;
grant all on public.password_recovery_requests to service_role;
grant usage,select on sequence public.password_recovery_requests_id_seq to service_role;
create or replace function public.reserve_password_recovery(p_subject text,p_source text,p_kind text)
returns boolean language plpgsql security invoker set search_path=public as $$
begin
  if current_user not in ('service_role','postgres') then raise exception 'Server only' using errcode='42501'; end if;
  if p_subject is null or p_source is null or p_kind is null or p_subject !~ '^[a-f0-9]{64}$' or p_source !~ '^[a-f0-9]{64}$' or p_kind not in ('request','redeem') then return false; end if;
  perform pg_advisory_xact_lock(hashtext('password_recovery_limits'));
  if (select count(*) from public.password_recovery_requests where created_at>now()-interval '1 hour' and kind=p_kind)>=200
    or (select count(*) from public.password_recovery_requests where created_at>now()-interval '1 hour' and source_hash=p_source and kind=p_kind)>=20
    or (select count(*) from public.password_recovery_requests where created_at>now()-interval '1 hour' and subject_hash=p_subject and kind=p_kind)>=(case when p_kind='request' then 3 else 5 end)
    then return false; end if;
  insert into public.password_recovery_requests(subject_hash,source_hash,kind) values(p_subject,p_source,p_kind);
  delete from public.password_recovery_requests where created_at<now()-interval '2 days';
  return true;
end;
$$;
revoke all on function public.reserve_password_recovery(text,text,text) from public;
grant execute on function public.reserve_password_recovery(text,text,text) to service_role;
notify pgrst,'reload schema';
