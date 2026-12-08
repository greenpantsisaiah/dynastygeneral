-- Mark the accounts behind the two test subscriptions as team accounts.
--
-- Isaiah 2026-12-08: both paying subscriptions in Stripe were test purchases
-- by Minhaj (Green Pants Studio) checking ad conversion tracking. They are
-- not customers. Every subscription row that existed before this date is one
-- of those two (Founder Pro went live 2026-12-06 with no real purchase since).
-- Marking the accounts `dg_team` takes them out of paid counts, revenue and
-- signups in the daily and weekly reports and on /admin/growth
-- (excludedEmails in src/lib/growth/weekly-funnel.ts). Money alerts still fire
-- for them, labeled as team.
--
-- Data only: no table is created. Idempotent.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"dg_team": true}'::jsonb
where id in (
  select user_id
  from public.subscriptions
  where stripe_subscription_id is not null
    and created_at < '2026-12-08T14:00:00Z'
);
