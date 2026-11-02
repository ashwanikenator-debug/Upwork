begin;
alter table public.bidding_profile_content add column if not exists employment_text text;
create table if not exists public.bidding_visibility_batches(
 id uuid primary key default gen_random_uuid(),profile_id uuid not null references public.upwork_profiles(id),
 requested_by uuid references public.app_users(id),cycle text,created_at timestamptz not null default now(),unique(profile_id,cycle)
);
create table if not exists public.bidding_visibility_jobs(
 id uuid primary key default gen_random_uuid(),batch_id uuid not null references public.bidding_visibility_batches(id),
 keyword_id uuid references public.bidding_ranking_keywords(id),status text not null default 'queued' check(status in ('queued','running','complete','partial','failed','cancelled')),
 started_at timestamptz,finished_at timestamptz,error text
);
alter table public.bidding_visibility_batches enable row level security;
alter table public.bidding_visibility_jobs enable row level security;
drop policy if exists visibility_batch_read on public.bidding_visibility_batches;
create policy visibility_batch_read on public.bidding_visibility_batches for select to authenticated using(public.can_view_bidding_profile_content(profile_id));
drop policy if exists visibility_job_read on public.bidding_visibility_jobs;
create policy visibility_job_read on public.bidding_visibility_jobs for select to authenticated using(exists(select 1 from public.bidding_visibility_batches b where b.id=batch_id and public.can_view_bidding_profile_content(b.profile_id)));
grant select on public.bidding_visibility_batches,public.bidding_visibility_jobs to authenticated;
grant all on public.bidding_visibility_batches,public.bidding_visibility_jobs to service_role;
create index if not exists visibility_jobs_queue on public.bidding_visibility_jobs(status,started_at);
create or replace function public.enqueue_visibility_internal(p_profile uuid,p_actor uuid,p_cycle text) returns uuid language plpgsql security definer set search_path=public as $$
declare batch uuid;begin
 perform pg_advisory_xact_lock(hashtext('visibility-enqueue:'||p_profile));
 select b.id into batch from public.bidding_visibility_batches b where b.profile_id=p_profile and
 (b.cycle=p_cycle or b.created_at>now()-interval '15 minutes' or exists(select 1 from public.bidding_visibility_jobs j where j.batch_id=b.id and j.status in ('queued','running'))) order by b.created_at desc limit 1;
 if batch is not null then return batch; end if;
 insert into public.bidding_visibility_batches(profile_id,requested_by,cycle) values(p_profile,p_actor,p_cycle) returning id into batch;
 insert into public.bidding_visibility_jobs(batch_id) values(batch);
 insert into public.bidding_visibility_jobs(batch_id,keyword_id) select batch,keyword_id from public.bidding_profile_keywords where profile_id=p_profile;
 return batch;
end $$;
revoke all on function public.enqueue_visibility_internal(uuid,uuid,text) from public,anon,authenticated;
create or replace function public.request_visibility_refresh(p_profile uuid) returns uuid language plpgsql security definer set search_path=public as $$
begin
 if not public.can_manage_profile_keywords(p_profile) or not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null) then raise exception 'Your bidding manager or owner can refresh this connected profile' using errcode='42501';end if;
 return public.enqueue_visibility_internal(p_profile,auth.uid(),null);
end $$;
revoke all on function public.request_visibility_refresh(uuid) from public,anon;
grant execute on function public.request_visibility_refresh(uuid) to authenticated;
create or replace function public.claim_visibility_job() returns jsonb language plpgsql security definer set search_path=public as $$
declare owner_id uuid;profile record;job record;run_id uuid;opts jsonb;due timestamptz;old_sub text;begin
 if current_setting('role',true) in ('authenticated','anon') then raise exception 'Server only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('visibility-worker'));
 select id into owner_id from public.app_users where role='owner' and is_active order by created_at limit 1;
 if owner_id is null then return null;end if;
 old_sub:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 due:=(date_trunc('week',now() at time zone 'Asia/Kolkata')+interval '6 hours') at time zone 'Asia/Kolkata';
 if now()>=due then
  for profile in select id from public.upwork_profiles where revoked_at is null loop
   perform public.enqueue_visibility_internal(profile.id,owner_id,'weekly:'||due::text);
  end loop;
 end if;
 update public.bidding_visibility_jobs set status='failed',finished_at=now(),error='Update interrupted. Saved results retained; request latest to retry.' where status='running' and started_at<now()-interval '10 minutes';
 if exists(select 1 from public.bidding_visibility_jobs where status='running') then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 -- Skip disconnected profiles and keywords removed after queueing.
 update public.bidding_visibility_jobs j set status='cancelled',finished_at=now() from public.bidding_visibility_batches b where b.id=j.batch_id and j.status='queued' and
 (not exists(select 1 from public.upwork_profiles p where p.id=b.profile_id and p.revoked_at is null) or (j.keyword_id is not null and not exists(select 1 from public.bidding_profile_keywords pk where pk.profile_id=b.profile_id and pk.keyword_id=j.keyword_id)));
 select j.*,b.profile_id into job from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id where j.status='queued' order by (j.keyword_id is not null),b.created_at,j.id limit 1 for update of j skip locked;
 if job.id is null then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end if;
 if job.keyword_id is not null then
  begin run_id:=public.start_bidding_ranking(job.keyword_id,job.profile_id,'ranking');
  exception when sqlstate '55000' then perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);return null;end;
 end if;
 opts:=public.bidding_tracker_options();
 update public.bidding_visibility_jobs set status='running',started_at=now() where id=job.id;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return jsonb_build_object('id',job.id,'profileId',job.profile_id,'ownerId',owner_id,'keywordId',job.keyword_id,'runId',run_id,'query',(select query from public.bidding_ranking_keywords where id=job.keyword_id),'profiles',opts->'profiles');
end $$;
revoke all on function public.claim_visibility_job() from public,anon,authenticated;
grant execute on function public.claim_visibility_job() to service_role;
notify pgrst,'reload schema';
commit;
