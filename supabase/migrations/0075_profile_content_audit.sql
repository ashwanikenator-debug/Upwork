begin;
create or replace function public.can_view_bidding_profile_content(p_profile uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.app_users where id=auth.uid() and is_active) and (
  public.can_view_bidding_import(p_profile) or exists(select 1 from public.bidding_profile_assignments a where a.profile_id=p_profile and a.ends_at is null and public.can_view_bidding_assignment(a.id))
 );
$$;
revoke all on function public.can_view_bidding_profile_content(uuid) from public,anon;
grant execute on function public.can_view_bidding_profile_content(uuid) to authenticated;
create table if not exists public.bidding_profile_content (
 profile_id uuid primary key references public.upwork_profiles(id),
 title text,description text,skills text[] not null default '{}',
 fetched_at timestamptz,last_attempt_at timestamptz,
 portfolio_text text check(length(portfolio_text)<=30000),portfolio_updated_at timestamptz
);
alter table public.bidding_profile_content enable row level security;
drop policy if exists profile_content_owner_read on public.bidding_profile_content;
create policy profile_content_owner_read on public.bidding_profile_content for select to authenticated using(public.can_view_bidding_profile_content(profile_id));
grant select on public.bidding_profile_content to authenticated;
grant all on public.bidding_profile_content to service_role;
create or replace function public.claim_bidding_profile_content(p_profile uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Owner access required' using errcode='42501'; end if;
 if not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Connected profile required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('profile-content:'||p_profile));
 insert into public.bidding_profile_content(profile_id) values(p_profile) on conflict do nothing;
 if exists(select 1 from public.bidding_profile_content where profile_id=p_profile and (fetched_at>now()-interval '24 hours' or last_attempt_at>now()-interval '5 minutes')) then return false; end if;
 update public.bidding_profile_content set last_attempt_at=now() where profile_id=p_profile;
 return true;
end $$;
revoke all on function public.claim_bidding_profile_content(uuid) from public,anon;
grant execute on function public.claim_bidding_profile_content(uuid) to authenticated;
commit;
