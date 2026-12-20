# Expiring flags: promote what is the product, keep kill switches (#266)

Pillar: platform. Serves: keep CI honest so fixes ship (a date must never turn every PR red).

## Problem
`evals/flags.test.ts` fails every PR on the day a flag expires. Two flags expired on 2027-01-31 and one on 2027-02-15, which is in the middle of the offseason brief build. Five more expired on 2027-03-31, the week billing launches. Nothing warned ahead of the date.

## Rule
- Promote a flag at rollout 100 that is now the product: delete the flag and its off branch, and keep the on path. This covers `landing_hero_short_sub`, `multi_league_home`, `product_events` and `contend_or_sell_card`. Production renders do not change.
- Keep a flag that is a live kill switch, and extend it with a reason on its line. `weekly_brief_email` stops every send without a deploy. `founder_pro_offer` closes checkout. `landing_season_lead` shipped today, so it keeps its switch through the offseason rollover.
- Extend an experiment with no read yet, with its reason: `ad_message_test`.
- Flags at rollout 0 stay as they are. Their owners decide by Mar 15.
- CI prints a warning for any flag within 30 days of expiry (`flagsNearExpiry`, `EXPIRY_WARN_DAYS`), so the team gets a month's notice.

## Proof
`evals/flags.test.ts` uses a fixture flag 10 days out to cover the warning window and checks that no promoted flag is still registered. Landing, message-test, signup-form, league-page-parity, product-events, decision-home and surface-parity are green.
