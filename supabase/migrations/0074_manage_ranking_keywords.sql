begin;
create or replace function public.manage_bidding_keyword(p_action text,p_keyword uuid default null,p_query text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare cleaned text; target uuid; old_query text;
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then
  raise exception 'Only active portal owners can manage keywords' using errcode='42501';
 end if;
 if p_action is null or p_action not in ('add','edit','delete') then raise exception 'Invalid action' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding-keyword-management'));
 if p_action in ('edit','delete') then
  select query into old_query from public.bidding_ranking_keywords where id=p_keyword and active for update;
  if not found then raise exception 'Keyword is no longer active. Refresh and try again.' using errcode='22023'; end if;
 end if;
 if p_action='delete' then
  update public.bidding_ranking_keywords set active=false where id=p_keyword;
  return p_keyword;
 end if;
 cleaned=btrim(regexp_replace(p_query,'\s+',' ','g'));
 if cleaned is null or length(cleaned) not between 2 and 80 then raise exception 'Enter a keyword between 2 and 80 characters.' using errcode='22023'; end if;
 if p_action='edit' and lower(cleaned)=lower(old_query) then return p_keyword; end if;
 select id into target from public.bidding_ranking_keywords where lower(btrim(query))=lower(cleaned) for update;
 if found then
  if exists(select 1 from public.bidding_ranking_keywords where id=target and active) then
   raise exception 'This keyword is already tracked.' using errcode='23505';
  end if;
  update public.bidding_ranking_keywords set active=true where id=target;
 else
  insert into public.bidding_ranking_keywords(query) values(cleaned) returning id into target;
 end if;
 -- Queries on historical checks must keep their original meaning.
 if p_action='edit' then update public.bidding_ranking_keywords set active=false where id=p_keyword; end if;
 return target;
end $$;
revoke all on function public.manage_bidding_keyword(text,uuid,text) from public,anon;
grant execute on function public.manage_bidding_keyword(text,uuid,text) to authenticated;
commit;
