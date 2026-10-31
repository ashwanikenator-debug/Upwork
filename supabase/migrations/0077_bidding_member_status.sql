-- Suspend portal access without deleting history, grants or assignments.
create or replace function public.set_bidding_member_active(p_user_id uuid,p_active boolean,p_expected_active boolean)
returns void language plpgsql security definer set search_path=public as $$
declare previous_active boolean; target_role public.app_role;
begin
 if not public.is_owner() then raise exception 'Only active portal owners can change account status' using errcode='42501'; end if;
 if p_user_id=auth.uid() then raise exception 'You cannot change your own account status here'; end if;
 if p_active is null or p_expected_active is null then raise exception 'Choose a valid account status'; end if;
 perform pg_advisory_xact_lock(hashtext('bidding_reporting'));
 select u.is_active,u.role into previous_active,target_role from public.app_users u
   where u.id=p_user_id and exists(select 1 from public.bidding_members m where m.user_id=u.id) for update;
 if not found then raise exception 'Choose an existing bidding team member'; end if;
 if target_role='owner' then raise exception 'Owner accounts cannot be changed from the bidding team'; end if;
 if previous_active is distinct from p_expected_active then raise exception 'Account status changed. Refresh before trying again'; end if;
 if previous_active=p_active then return; end if;
 update public.app_users set is_active=p_active where id=p_user_id;
 insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
 values(auth.uid(),case when p_active then 'bidding.member_activated' else 'bidding.member_deactivated' end,'user',p_user_id::text,
   jsonb_build_object('previous_active',previous_active,'active',p_active,'history_preserved',true),true);
end;
$$;
revoke all on function public.set_bidding_member_active(uuid,boolean,boolean) from public,anon;
grant execute on function public.set_bidding_member_active(uuid,boolean,boolean) to authenticated;
notify pgrst,'reload schema';
