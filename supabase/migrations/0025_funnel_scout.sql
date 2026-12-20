-- Where the league scout ad leaks (2026-12-16, issue #778). scout-test-1
-- sent 106 visits and 0 accounts, and the funnel stopped counting at the
-- username field, so nobody could say whether visitors left before the
-- lookup or after seeing their league.
--
-- Adds two client events:
--   scout_submit       a Sleeper username was sent from /my-league or /offseason
--   scout_result_view  the result page rendered a scouted league (the email ask is on it)
--
-- Privacy: no username, email or IP on the row, same as every funnel event.
-- Additive only: the check constraint widens; no row changes.

alter table public.funnel_events drop constraint if exists funnel_events_event_check;
alter table public.funnel_events
  add constraint funnel_events_event_check
  check (event in (
    'landing_view', 'landing_engaged', 'lookup_click',
    'signup_form_start', 'signup_submit', 'signup_result',
    'scout_submit', 'scout_result_view'
  ));
