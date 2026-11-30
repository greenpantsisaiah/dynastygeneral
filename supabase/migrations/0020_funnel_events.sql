-- First-party signup funnel (issue #231): landing_view, signup_form_start,
-- signup_submit, signup_result. Lets the team read visits -> accounts per
-- channel without GTM/GA access.
--
-- Privacy: no email, no IP, no Sleeper username. The visit id is a random
-- per-tab token (sessionStorage), not tied to a person. Source fields come
-- from signupSourceFromLanding (src/lib/growth/signup-source.ts).
--
-- Written and read with the service role only: RLS is on with no policies,
-- so anon and authenticated roles see nothing.

create table if not exists public.funnel_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event text not null
    check (event in ('landing_view', 'signup_form_start', 'signup_submit', 'signup_result')),
  outcome text
    check (outcome is null or outcome in
      ('ok', 'bad_username', 'rate_limited', 'invalid', 'sleeper_down', 'server_error', 'existing')),
  visit_id text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  ref text,
  referrer_host text
);

create index if not exists funnel_events_created_at on public.funnel_events (created_at desc);

alter table public.funnel_events enable row level security;
