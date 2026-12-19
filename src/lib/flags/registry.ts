/**
 * The ONE list of feature flags and experiments. Canonical: see
 * CANONICAL_SOURCES.md "Feature flags and experiments".
 *
 * Adding a flag:
 *   1. Add an entry below. The first variant is the control and MUST be
 *      the behavior users have today (flags add behavior, they never
 *      hide a feature users rely on by default).
 *   2. Start dark (`rollout: [0]`), verify on a preview deploy with
 *      `FLAG_OVERRIDES=<key>=on`, then raise the rollout.
 *   3. Read it server-side with `flagVariant(key, unitId)` /
 *      `flagOn(key, unitId)` from `@/lib/flags/server`.
 *   4. Set `expires`. CI fails once it passes, forcing cleanup.
 *
 * Kill switch: set `FLAG_OVERRIDES=<key>=off` in Vercel env and
 * redeploy (no code change). Overrides win over rollout.
 *
 */

import type { FlagDefinition } from "./evaluate";

export const FLAGS = {
  league_goal_control: {
    description:
      "League page goal question (\"What do you want from the rest of this season?\", issue #833 slices 2 and 3) AND the out-of-race stakes every surface reads (OR38). Dark: asking a question that changes nothing is a contradiction, so one flag gates the control and the behavior. Flag off is today's behavior exactly (the brief, /home, plan card and lineup rows are byte-identical on the real-league snapshot). Flag on: the stakes object (strategy/out-of-race/stakes.ts) drives the waiver claims (a drop judged on next-season value), the lineup row, the plan card's lineup note and Coach's out_of_race field. Preconditions now MET (slice 3): the plan card note, the lineup call and the waiver claims read the stored goal; redraft and best-ball out-of-race renders exist; a detected draft rule renders (synthetic rule results, labelled, until the draft-order history fixture lands in #848). Still owed before turning on: migration 0026 applied in production (Isaiah), Isaiah's sign-off on the OR13 carve-out and on the unconfirmed-rule default (no loss recommended), a Coach test-set score that beats the previous one, and the brief/Game Day template version bump after the Tue Dec 22 send.",
    owner: "engineer",
    created: "2026-12-19",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [0],
  },
  welcome_wr_research: {
    description:
      "Welcome email research cards on receivers: the WR peak-age strip (claim C-071) and WR top-12 rates by NFL round (C-072). Isaiah approved both 2026-12-19 (decision card), so it is on; FLAG_OVERRIDES=welcome_wr_research=off is the kill switch. Delete the flag and PENDING_RESEARCH once the lines have run clean for a week.",
    owner: "claims-steward",
    created: "2026-12-19",
    expires: "2027-02-28",
    variants: ["off", "on"],
    rollout: [100],
  },
  weekly_brief_email: {
    description:
      "Tuesday brief email to every account: contend-or-sell verdict per league; Pro adds who to sell to. Bulk send is red tier: Isaiah approves the first send.",
    owner: "growth",
    created: "2026-11-24",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  aar_ready_email: {
    description:
      "Post-draft \"AAR ready\" email from /api/cron/aar-notifications. The cron never sent (wrong profiles columns) until #117; once it works it would email every user with any completed draft, a bulk send. Dark until Isaiah approves; needs unsubscribe + postal address before it goes on.",
    owner: "growth",
    created: "2026-11-24",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [0],
  },
  multi_league_home: {
    description:
      "Logged-in /home: one decisions feed across all leagues, built from the same DecisionItem builder as the weekly email so every email button lands on its matching item. On for everyone (Isaiah 2026-11-26: \"just ship\"); set FLAG_OVERRIDES=multi_league_home=off to send users back to /leagues.",
    owner: "product steward",
    created: "2026-11-26",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  product_events: {
    description:
      "Measurement only (issue #365, decision #101): writes product_events rows for signed-in home_view, league_view, coach_turn and email_open_click, read on /admin/growth as activation and week-2 return. No user-visible change. Kill switch: FLAG_OVERRIDES=product_events=off.",
    owner: "product-steward",
    created: "2026-12-07",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  contend_or_sell_verdict: {
    description:
      "Coach mirror of the contend-or-sell verdict (prompt section + context field). Dark until a Coach test-set run clears it. The hub card moved to contend_or_sell_card.",
    owner: "trade advisor",
    created: "2026-11-24",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [0],
  },
  contend_or_sell_card: {
    description:
      "The keep-or-sell card on the in-season league hub (playoff and league-win chances, sell package, buyers, three voices). On for everyone: /home and the weekly email already show the same calls (coordinator, 2026-11-26, under Isaiah's \"just ship\"). Split from contend_or_sell_verdict, which still gates the Coach prompt section until a Coach test-set run.",
    owner: "product steward",
    created: "2026-11-26",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  brief_pro_split: {
    description:
      "Free vs Pro split in the weekly brief (locked offer panel, /pricing links, blurred for-you labels). Off = beta: every account gets the full brief, matching the site's beta price line (PRICE_LINES.beta). Turn on only after Isaiah makes the free/Pro call and billing is live.",
    owner: "product steward",
    created: "2026-11-26",
    expires: "2027-06-30",
    variants: ["off", "on"],
    rollout: [0],
  },
  coach_state_cache: {
    description:
      "Coach prompt-cache layout: the <current_state> snapshot rides in a cached system block, with a [STATE] recency pointer in the user turn. Cuts repeat-turn input cost. Off = original layout.",
    owner: "engineer",
    created: "2026-11-24",
    expires: "2027-03-31",
    variants: ["off", "on"],
    // Dark first. Raise only when BOTH hold: (1) a Coach test-set run by
    // the coach-quality agent scores the "on" layout at or above the
    // previous score (recency: answers still cite the live pick label and
    // standing call), and (2) a production [coach:usage] log line with
    // FLAG_OVERRIDES=coach_state_cache=on shows cache_read > 0 on a
    // follow-up turn. Then raise rollout to 100.
    rollout: [0],
  },
  meta_pixel: {
    description:
      "Meta pixel 978477101809251 on public pages only (AD_TRACKED_PATHS in src/lib/ads/meta-pixel.ts): PageView plus CompleteRegistration on a new account, no parameters, automatic configuration off, opt-out cookie and Global Privacy Control honored. Builds the website-visitor retargeting audience and lets ads optimize for signups. Isaiah decision card 2026-12-11 ('Add the Meta pixel to the public site now?' Yes). Kill switch: FLAG_OVERRIDES=meta_pixel=off.",
    owner: "growth",
    created: "2026-12-11",
    expires: "2027-06-30",
    variants: ["off", "on"],
    rollout: [100],
  },
  founder_pro_offer: {
    description:
      "/pricing shows the Founder Pro offer ($10 a month or $90 a year, first 100 accounts, price locked; Isaiah decision card 2026-12-02) in place of 'Paid plan: Coming'. Turn on (rollout 100, or FLAG_OVERRIDES=founder_pro_offer=on plus a redeploy) the day Founder Pro checkout is live, never before: the page must not offer a plan nobody can buy. Claim rows C-028 / C-029 must be approved first (evals/marketing-claims.test.ts enforces it).",
    owner: "marketing lead",
    created: "2026-12-03",
    expires: "2027-03-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  landing_hero_short_sub: {
    description:
      "Homepage hero at phone width: 'on' replaces the 7-line subhead with one short line ('Advice on picks, trades and lineups for every Sleeper league you're in. Type your username to see yours.') so the sample team tile starts closer to the fold. Desktop unchanged. Qualitative test EXP-M1 (docs/team/ledger/experiments.md): council 5-second test on a preview with FLAG_OVERRIDES=landing_hero_short_sub=on. The page is statically rendered, so rollout is all or nothing (unit 'homepage'). Rolled to 100 for issue #487: on the default hero the signup button sat below a 390x664 phone screen (bottom at 716px) and paid visitors started the form 6 times with 0 submits.",
    owner: "marketing lead",
    created: "2026-12-03",
    expires: "2027-01-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  ad_message_test: {
    description:
      "Homepage message test (bet 1, approved by Isaiah 2026-12-08). 'on' lets a visit from one of the test's ads (utm_campaign=msg-test-1, utm_content=arm-a, arm-b, arm-c or arm-d) see that arm: A, B and C swap the headline and subhead (src/lib/landing/message-test.ts) with the form right under them; D is the founder story page (src/lib/landing/founder-story.ts, added 2026-12-09). Visits without that tag always get the default hero. Read per arm in the daily growth report. Kill switch: FLAG_OVERRIDES=ad_message_test=off.",
    owner: "marketing lead",
    created: "2026-12-08",
    expires: "2027-01-31",
    variants: ["off", "on"],
    rollout: [100],
  },
  // example_experiment: {
  //   description: "Lead the first-run Team Card with the verdict line.",
  //   owner: "product steward",
  //   created: "2026-11-21",
  //   expires: "2027-01-31",
  //   variants: ["off", "on"],
  //   rollout: [0],
  // },
} as const satisfies Record<string, FlagDefinition>;

export type FlagKey = keyof typeof FLAGS;
