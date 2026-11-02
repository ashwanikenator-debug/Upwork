begin;
-- Focus belongs to the profile selection, never the shared search identity.
alter table public.bidding_profile_keywords add column if not exists priority text not null default 'secondary' check(priority in ('primary','secondary'));
-- Leave existing targets Secondary until their manager chooses the focus.
-- Drop the earlier signature to avoid ambiguous RPC resolution with defaults.
drop function if exists public.manage_profile_keyword(uuid,text,uuid,text);
create or replace function public.manage_profile_keyword(p_profile uuid,p_action text,p_keyword uuid default null,p_query text default null,p_priority text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare cleaned text; target uuid; old_query text; old_priority text; chosen_priority text;
begin
 if not public.can_manage_profile_keywords(p_profile) then
  raise exception 'Only an active owner or this profile’s bidding manager can manage keywords' using errcode='42501';
 end if;
 if p_priority is not null and p_priority not in ('primary','secondary') then raise exception 'Choose Primary or Secondary.' using errcode='22023'; end if;
 if p_action is null or p_action not in ('add','edit','delete') then raise exception 'Invalid action' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-keyword-management'));
 perform 1 from public.bidding_profile_keyword_sets where profile_id=p_profile for update;
 if not found then raise exception 'Profile unavailable. Refresh and try again.' using errcode='22023'; end if;
 if p_action in ('edit','delete') then
  select k.query,pk.priority into old_query,old_priority from public.bidding_profile_keywords pk join public.bidding_ranking_keywords k on k.id=pk.keyword_id where pk.profile_id=p_profile and pk.keyword_id=p_keyword;
  if not found then raise exception 'Keyword is no longer tracked for this profile. Refresh and try again.' using errcode='22023'; end if;
 end if;
 if p_action='delete' then delete from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=p_keyword; return p_keyword; end if;
 cleaned=btrim(regexp_replace(p_query,'\s+',' ','g'));
 if cleaned is null or length(cleaned) not between 2 and 80 then raise exception 'Enter a keyword between 2 and 80 characters.' using errcode='22023'; end if;
 chosen_priority=coalesce(p_priority,old_priority,'secondary');
 if chosen_priority='primary' and (select count(*) from public.bidding_profile_keywords where profile_id=p_profile and priority='primary' and (p_action<>'edit' or keyword_id<>p_keyword))>=3 then
  raise exception 'Choose up to 3 Primary keywords. Change one to Secondary first.' using errcode='22023';
 end if;
 if p_action='edit' and lower(cleaned)=lower(old_query) then
  update public.bidding_profile_keywords set priority=chosen_priority where profile_id=p_profile and keyword_id=p_keyword;
  return p_keyword;
 end if;
 select id into target from public.bidding_ranking_keywords where lower(btrim(query))=lower(cleaned);
 if target is null then insert into public.bidding_ranking_keywords(query,active,is_default) values(cleaned,true,false) returning id into target; end if;
 if exists(select 1 from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=target) then raise exception 'This keyword is already tracked for this profile.' using errcode='23505'; end if;
 insert into public.bidding_profile_keywords(profile_id,keyword_id,priority) values(p_profile,target,chosen_priority);
 if p_action='edit' then delete from public.bidding_profile_keywords where profile_id=p_profile and keyword_id=p_keyword; end if;
 return target;
end $$;
revoke all on function public.manage_profile_keyword(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.manage_profile_keyword(uuid,text,uuid,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
