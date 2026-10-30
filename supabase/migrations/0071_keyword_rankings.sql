create table if not exists public.bidding_ranking_keywords (
 id uuid primary key default gen_random_uuid(),query text not null check(length(btrim(query)) between 2 and 80),
 active boolean not null default true,created_at timestamptz not null default now()
);
create unique index if not exists ranking_keyword_identity on public.bidding_ranking_keywords(lower(btrim(query)));
create table if not exists public.bidding_ranking_runs (
 id uuid primary key default gen_random_uuid(),keyword_id uuid not null references public.bidding_ranking_keywords(id),
 reference_profile_id uuid not null references public.upwork_profiles(id),started_by uuid not null references public.app_users(id),
 kind text not null check(kind in ('ranking','demand')),
 started_at timestamptz not null default now(),finished_at timestamptz,
 status text not null default 'running' check(status in ('running','complete','partial','failed')),
 checked_count integer not null default 0 check(checked_count between 0 and 100),
 organic_checked integer not null default 0 check(organic_checked between 0 and 100),error text,
 window_start timestamptz,window_end timestamptz,job_count integer check(job_count between 0 and 100),
 check((kind='ranking' and window_start is null and window_end is null and job_count is null) or (kind='demand' and window_start is not null and window_end>window_start))
);
create table if not exists public.bidding_ranking_results (
 run_id uuid not null references public.bidding_ranking_runs(id),profile_id uuid not null references public.upwork_profiles(id),
 organic_position integer check(organic_position between 1 and 100),result_position integer check(result_position between 1 and 100),boosted_position integer check(boosted_position between 1 and 100),
 status text not null check(status in ('found','not_found','incomplete','identity_missing')),
 primary key(run_id,profile_id)
);
create index if not exists ranking_run_history on public.bidding_ranking_runs(keyword_id,reference_profile_id,kind,started_at desc);
alter table public.bidding_ranking_keywords enable row level security;
alter table public.bidding_ranking_runs enable row level security;
alter table public.bidding_ranking_results enable row level security;
drop policy if exists ranking_keywords_read on public.bidding_ranking_keywords;
create policy ranking_keywords_read on public.bidding_ranking_keywords for select to authenticated using(exists(select 1 from public.app_users where id=auth.uid() and is_active));
drop policy if exists ranking_keywords_manage on public.bidding_ranking_keywords;
create policy ranking_keywords_manage on public.bidding_ranking_keywords for all to authenticated using(public.is_owner() and exists(select 1 from public.app_users where id=auth.uid() and is_active)) with check(public.is_owner() and exists(select 1 from public.app_users where id=auth.uid() and is_active));
drop policy if exists ranking_results_read on public.bidding_ranking_results;
create policy ranking_results_read on public.bidding_ranking_results for select to authenticated using(public.is_owner() and exists(select 1 from public.app_users where id=auth.uid() and is_active));
drop policy if exists ranking_runs_read on public.bidding_ranking_runs;
create policy ranking_runs_read on public.bidding_ranking_runs for select to authenticated using(public.is_owner() and exists(select 1 from public.app_users where id=auth.uid() and is_active));
grant select,insert on public.bidding_ranking_keywords to authenticated;
grant select on public.bidding_ranking_runs,public.bidding_ranking_results to authenticated;
grant all on public.bidding_ranking_keywords,public.bidding_ranking_runs,public.bidding_ranking_results to service_role;
insert into public.bidding_ranking_keywords(query) values('SEO Expert'),('Technical SEO'),('Local SEO'),('On-Page SEO'),('SEO Audit'),('Link Building'),('SEO Services'),('AI SEO'),('Off-Page SEO') on conflict do nothing;
create or replace function public.start_bidding_ranking(p_keyword uuid,p_reference uuid,p_kind text)
returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid; end_at timestamptz;
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Only an active owner can run checks' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-ranking-check'));
 if p_kind is null or p_kind not in ('ranking','demand') or not exists(select 1 from public.bidding_ranking_keywords where id=p_keyword and active) or not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null) then raise exception 'Choose an active keyword and connected search account' using errcode='22023'; end if;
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
create or replace function public.finish_bidding_ranking(p_run uuid,p_status text,p_checked integer,p_organic integer,p_error text,p_jobs integer,p_results jsonb)
returns void language plpgsql security invoker set search_path=public as $$
declare r public.bidding_ranking_runs;
begin
 if current_user not in ('postgres','service_role') then raise exception 'Server-only check results' using errcode='42501'; end if;
 select * into r from public.bidding_ranking_runs where id=p_run for update;
 if not found or r.status<>'running' then raise exception 'Check already finished or missing'; end if;
 if p_status is null or p_status not in ('complete','partial','failed') or p_results is null or jsonb_typeof(p_results)<>'array' then raise exception 'Invalid check result'; end if;
 if r.kind='ranking' then
  insert into public.bidding_ranking_results(run_id,profile_id,organic_position,result_position,boosted_position,status)
  select p_run,x.profile_id,x.organic_position,x.result_position,x.boosted_position,x.status from jsonb_to_recordset(p_results) as x(profile_id uuid,organic_position integer,result_position integer,boosted_position integer,status text);
 end if;
 update public.bidding_ranking_runs set status=p_status,checked_count=p_checked,organic_checked=p_organic,error=p_error,job_count=p_jobs,finished_at=now() where id=p_run;
end;
$$;
revoke all on function public.finish_bidding_ranking(uuid,text,integer,integer,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.finish_bidding_ranking(uuid,text,integer,integer,text,integer,jsonb) to service_role;
notify pgrst,'reload schema';
