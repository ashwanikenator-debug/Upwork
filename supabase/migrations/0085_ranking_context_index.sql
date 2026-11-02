begin;
-- Saved ranking pages load one reference account at a time, newest history first.
create index if not exists ranking_context_history on public.bidding_ranking_runs(reference_profile_id,kind,started_at desc);
notify pgrst,'reload schema';
commit;
