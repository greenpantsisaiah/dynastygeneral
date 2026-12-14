-- Product usage events (issue #365, decision #101 approved by Isaiah 2026-12-03).
-- Answers activation (a first useful read within 24h of signup) and week-2
-- return (any event on days 8 to 14 after signup), per signup source.
--
-- Privacy: no email, no IP, no Sleeper username, no chat text. user_id is
-- the auth account; anon_id is the random per-tab visit id the signup funnel
-- already uses (nullable, not tied to a person). Rows are kept 400 days:
-- the daily growth report (/api/ops/funnel/daily) deletes older rows
-- (purgeProductEvents in src/lib/growth/product-events.ts).
--
-- Written and read with the service role only: RLS is on with no policies,
-- so anon and authenticated roles see nothing. Same posture as 0020.

create table if not exists public.product_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  anon_id text,
  event text not null
    check (event in ('home_view', 'league_view', 'coach_turn', 'email_open_click')),
  league_id text,
  source text
    check (source is null or source in ('email_brief', 'email_game_day', 'email_welcome', 'direct'))
);

create index if not exists product_events_created_at on public.product_events (created_at desc);
create index if not exists product_events_user_created on public.product_events (user_id, created_at);

alter table public.product_events enable row level security;
