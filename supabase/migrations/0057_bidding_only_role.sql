-- Commit the enum value before the onboarding migration uses it.
alter type public.app_role add value if not exists 'bidding_only';
