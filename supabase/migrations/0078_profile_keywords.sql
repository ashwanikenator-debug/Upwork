begin;
alter table public.bidding_ranking_keywords add column if not exists is_default boolean not null default true;
alter table public.bidding_ranking_keywords alter column is_default set default false;
create table if not exists public.bidding_profile_keyword_sets (
 profile_id uuid primary key references public.upwork_profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.bidding_profile_keywords (
 profile_id uuid not null references public.bidding_profile_keyword_sets(profile_id),
 keyword_id uuid not null references public.bidding_ranking_keywords(id),
 primary key(profile_id,keyword_id)
);
create index if not exists bidding_profile_keywords_keyword on public.bidding_profile_keywords(keyword_id);
alter table public.bidding_profile_keyword_sets enable row level security;
alter table public.bidding_profile_keywords enable row level security;
drop policy if exists profile_keyword_sets_read on public.bidding_profile_keyword_sets;
create policy profile_keyword_sets_read on public.bidding_profile_keyword_sets for select to authenticated using(public.can_view_bidding_profile_content(profile_id));
drop policy if exists profile_keywords_read on public.bidding_profile_keywords;
create policy profile_keywords_read on public.bidding_profile_keywords for select to authenticated using(public.can_view_bidding_profile_content(profile_id));
grant select on public.bidding_profile_keyword_sets,public.bidding_profile_keywords to authenticated;
grant all on public.bidding_profile_keyword_sets,public.bidding_profile_keywords to service_role;
-- Seed only newly initialized profiles. Replaying migrations must not restore removed targets.
with added as (
 insert into public.bidding_profile_keyword_sets(profile_id) select id from public.upwork_profiles on conflict do nothing returning profile_id
)
insert into public.bidding_profile_keywords(profile_id,keyword_id)
select a.profile_id,k.id from added a cross join public.bidding_ranking_keywords k where k.is_default and k.active on conflict do nothing;
create or replace function public.initialize_profile_keywords() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.bidding_profile_keyword_sets(profile_id) values(new.id) on conflict do nothing;
 insert into public.bidding_profile_keywords(profile_id,keyword_id) select new.id,id from public.bidding_ranking_keywords where is_default and active on conflict do nothing;
 return new;
end $$;
revoke all on function public.initialize_profile_keywords() from public,anon,authenticated;
drop trigger if exists initialize_profile_keywords on public.upwork_profiles;
create trigger initialize_profile_keywords after insert on public.upwork_profiles for each row execute function public.initialize_profile_keywords();
create or replace function public.manage_profile_keyword(p_profile uuid,p_action text,p_keyword uuid default null,p_query text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare cleaned text; target uuid; old_query text;
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then
  raise exception 'Only active portal owners can manage keywords' using errcode='42501';
 end if;
 if p_action is null or p_action not in ('add','edit','delete') then raise exception 'Invalid action' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-keyword-management'));
 perform 1 from public.bidding_profile_keyword_sets where profile_id=p_profile for update;
 if not found then raise exception 'Profile unavailable. Refresh and try again.' using errcode='22023'; end if;
 if p_action in ('edit','delete') then
  select k.query into old_query from public.bidding_profile_keywords pk join public.bidding_ranking_keywords k on k.id=pk.keyword_id where pk.profile_id=p_profile and pk.keyword_id=p_keyword;
  if not found then raise exception 'Keyword is no longer tracked for this profile. Refresh and try again.' using errcode='22023'; end if;
 end if;
 if p_action='delete' then delete from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=p_keyword; return p_keyword; end if;
 cleaned=btrim(regexp_replace(p_query,'\s+',' ','g'));
 if cleaned is null or length(cleaned) not between 2 and 80 then raise exception 'Enter a keyword between 2 and 80 characters.' using errcode='22023'; end if;
 if p_action='edit' and lower(cleaned)=lower(old_query) then return p_keyword; end if;
 select id into target from public.bidding_ranking_keywords where lower(btrim(query))=lower(cleaned);
 if target is null then insert into public.bidding_ranking_keywords(query,active,is_default) values(cleaned,true,false) returning id into target; end if;
 if exists(select 1 from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=target) then raise exception 'This keyword is already tracked for this profile.' using errcode='23505'; end if;
 insert into public.bidding_profile_keywords(profile_id,keyword_id) values(p_profile,target);
 if p_action='edit' then delete from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=p_keyword; end if;
 return target;
end $$;
revoke all on function public.manage_profile_keyword(uuid,text,uuid,text) from public,anon;
grant execute on function public.manage_profile_keyword(uuid,text,uuid,text) to authenticated;
create or replace function public.start_bidding_ranking(p_keyword uuid,p_reference uuid,p_kind text)
returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid; end_at timestamptz;
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Only an active owner can run checks' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-ranking-check'));
 if p_kind is null or p_kind not in ('ranking','demand') or not exists(select 1 from public.bidding_ranking_keywords where id=p_keyword and ((p_kind='demand' and active and is_default) or (p_kind='ranking' and exists(select 1 from public.bidding_profile_keywords where keyword_id=p_keyword)))) or not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null) then raise exception 'Choose an active keyword and connected search account' using errcode='22023'; end if;
 if exists(select 1 from public.bidding_ranking_runs where status='running' and started_at>now()-interval '3 minutes') then raise exception 'Another check is running. Wait for it to finish.' using errcode='55000'; end if;
 if exists(select 1 from public.bidding_ranking_runs where started_at>now()-interval '30 seconds') then raise exception 'Please wait 30 seconds between checks.' using errcode='55000'; end if;
 -- Four pages per check, no search retries: at most 8/minute, 60/hour, 240/day.
 if (select count(*) from public.bidding_ranking_runs where started_at>now()-interval '1 hour')>=15 or (select count(*) from public.bidding_ranking_runs where started_at>now()-interval '24 hours')>=60 then raise exception 'Check budget reached. Try later.' using errcode='55000'; end if;
 end_at := date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
 insert into public.bidding_ranking_runs(keyword_id,reference_profile_id,started_by,kind,window_start,window_end) values(p_keyword,p_reference,auth.uid(),p_kind,case when p_kind='demand' then end_at-interval '7 days' end,case when p_kind='demand' then end_at end) returning id into result;
 return result;
end;
$$;
revoke all on function public.start_bidding_ranking(uuid,uuid,text) from public,anon;
grant execute on function public.start_bidding_ranking(uuid,uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
