-- Where a visit stops before the signup form (2026-12-12, thread "Get ad
-- visitors to create accounts"). Paid traffic showed about 1 form start in
-- 140 visits, and funnel_events could not tell a two-second bounce from a
-- visitor who read the page and left, so the team could not say whether the
-- fix is the audience or the offer.
--
-- Adds two client events and a coarse device class:
--   landing_engaged  the page was visible for 10 s, or scrolled past the first screen
--   lookup_click     tapped "Look up your leagues without one" (no-email path)
--   device           phone / tablet / desktop, derived from the user agent server-side
--   in_app           opened inside a social app's browser (Facebook, Instagram, ...)
--
-- Privacy: the user agent is read to pick the class and never stored. Still
-- no email, IP or Sleeper username. Additive only: older rows keep nulls.

alter table public.funnel_events
  add column if not exists device text
    check (device is null or device in ('phone', 'tablet', 'desktop')),
  add column if not exists in_app boolean;

alter table public.funnel_events drop constraint if exists funnel_events_event_check;
alter table public.funnel_events
  add constraint funnel_events_event_check
  check (event in (
    'landing_view', 'landing_engaged', 'lookup_click',
    'signup_form_start', 'signup_submit', 'signup_result'
  ));
