begin;
-- Shared implementation for authorized UI requests and trusted connection events.
create or replace function public.enqueue_initial_ranking(p_keyword uuid,p_reference uuid,p_actor uuid,p_target uuid,p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare cached uuid;batch uuid;pending_job uuid;need_fresh boolean:=p_force;begin
 if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501';end if;
 if not exists(select 1 from public.app_users where id=p_actor and is_active)
 or not exists(select 1 from public.upwork_profiles where id=p_reference and revoked_at is null)
 or not exists(select 1 from public.bidding_profile_keywords where profile_id=p_target and keyword_id=p_keyword)
 then raise exception 'Initial ranking context is unavailable';end if;
 perform pg_advisory_xact_lock(hashtext('ranking-request:'||p_reference||':'||p_keyword));
 if not p_force then
  select r.id into cached from public.bidding_ranking_runs r where r.keyword_id=p_keyword and r.reference_profile_id=p_reference
  and r.kind='ranking' and r.status in ('complete','partial') and r.checked_count>0 and r.finished_at>now()-interval '7 days'
  and exists(select 1 from public.bidding_ranking_results v where v.run_id=r.id and v.profile_id=p_target and v.status<>'identity_missing')
  order by r.finished_at desc limit 1;
  if cached is not null then return jsonb_build_object('state','saved','runId',cached);end if;
  -- A search made before this profile's identity was known cannot answer its rank.
  need_fresh:=exists(select 1 from public.bidding_ranking_runs where keyword_id=p_keyword and reference_profile_id=p_reference
   and kind='ranking' and status in ('complete','partial') and checked_count>0 and finished_at>now()-interval '7 days');
 end if;
 select j.id,j.batch_id into pending_job,batch from public.bidding_visibility_jobs j join public.bidding_visibility_batches b on b.id=j.batch_id
 where b.profile_id=p_reference and j.keyword_id=p_keyword and j.status in ('queued','running')
 and (not need_fresh or (j.status='queued' and (b.force_refresh or b.cycle like 'keyword:%')))
 order by b.created_at desc limit 1;
 if pending_job is null then
  insert into public.bidding_visibility_batches(profile_id,requested_by,cycle,priority_at,force_refresh)
  values(p_reference,p_actor,'keyword:'||p_keyword||':'||gen_random_uuid(),now(),need_fresh) returning id into batch;
  insert into public.bidding_visibility_jobs(batch_id,keyword_id) values(batch,p_keyword) returning id into pending_job;
 else
  update public.bidding_visibility_batches set priority_at=now(),force_refresh=force_refresh or need_fresh where id=batch;
 end if;
 return jsonb_build_object('state','queued','jobId',pending_job);
end $$;
revoke all on function public.enqueue_initial_ranking(uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.enqueue_initial_ranking(uuid,uuid,uuid,uuid,boolean) to service_role;

-- Saving and requesting the initial search are one transaction. Priority-only
-- edits and deletes never request a new search.
create or replace function public.manage_profile_keyword_and_queue(p_profile uuid,p_action text,p_keyword uuid default null,p_query text default null,p_priority text default null,p_reference uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare target uuid;reference_id uuid:=coalesce(p_reference,p_profile);queued jsonb;begin
 target:=public.manage_profile_keyword(p_profile,p_action,p_keyword,p_query,p_priority);
 if p_action='delete' then return jsonb_build_object('id',target,'state','deleted');end if;
 if p_action='edit' and target=p_keyword then return jsonb_build_object('id',target,'state','unchanged');end if;
 if not public.is_owner() and (reference_id<>p_profile or not public.can_manage_profile_keywords(reference_id))
 then raise exception 'Your manager can check only this assigned profile''s search account' using errcode='42501';end if;
 if not exists(select 1 from public.upwork_profiles where id=p_profile and revoked_at is null and public_profile_url ~ '^https://(www\.)?upwork\.com/freelancers/~[a-zA-Z0-9]+/?$')
 then return jsonb_build_object('id',target,'state','waiting_connection');end if;
 queued:=public.enqueue_initial_ranking(target,reference_id,auth.uid(),p_profile,false);
 return queued||jsonb_build_object('id',target);
end $$;
revoke all on function public.manage_profile_keyword_and_queue(uuid,text,uuid,text,text,uuid) from public,anon;
grant execute on function public.manage_profile_keyword_and_queue(uuid,text,uuid,text,text,uuid) to authenticated;

create or replace function public.queue_linked_profile_rankings() returns trigger
language plpgsql security definer set search_path=public as $$
declare actor uuid;reference_id uuid;target record;begin
 if new.revoked_at is not null or new.public_profile_url is null
 or new.public_profile_url !~ '^https://(www\.)?upwork\.com/freelancers/~[a-zA-Z0-9]+/?$' then return new;end if;
 if tg_op='UPDATE' and old.public_profile_url is not distinct from new.public_profile_url and old.revoked_at is not distinct from new.revoked_at then return new;end if;
 select id into actor from public.app_users where role='owner' and is_active order by created_at limit 1;
 if actor is null then return new;end if;
 -- Match the management dashboard's deterministic connected-account default.
 select id into reference_id from public.upwork_profiles where revoked_at is null order by label,id limit 1;
 for target in select keyword_id from public.bidding_profile_keywords where profile_id=new.id loop
  perform public.enqueue_initial_ranking(target.keyword_id,reference_id,actor,new.id,true);
 end loop;
 return new;
end $$;
revoke all on function public.queue_linked_profile_rankings() from public,anon,authenticated;
drop trigger if exists zz_queue_linked_profile_rankings on public.upwork_profiles;
create trigger zz_queue_linked_profile_rankings after insert or update of public_profile_url,revoked_at on public.upwork_profiles
for each row execute function public.queue_linked_profile_rankings();
notify pgrst,'reload schema';
commit;
