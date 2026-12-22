# Canonical sources: Growth, billing, spend and operations

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

### Site origin (www, never the apex)

- **Canonical**: `SITE_ORIGIN`, `siteOrigin()`, `siteUrl(path)` and `normalizeOrigin(raw)` in `src/lib/site-url.ts`.
- **Returns**: `https://www.dynastygeneral.app`, the origin Vercel serves (the apex 307s to it). A `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` value naming the apex or http is normalized to www; previews and localhost pass through.
- **Consumers**: metadata base, sitemap, robots, JSON-LD, email links (brief, Game Day, welcome, AAR, sign-in link, feedback, money alert), share URLs, checkout and billing-portal return URLs, the Stripe webhook check.
- **Monitor**: the hourly incident watch opens an incident when any URL the homepage, robots or sitemap advertises answers 3xx (`scripts/ops/redirect-check.mjs`).
- **Anti-pattern**: a literal `https://dynastygeneral.app` or a raw `process.env.NEXT_PUBLIC_APP_URL ?? ...` fallback. `evals/site-url.test.ts` fails on either.
- **Bug class avoided**: issue 169 (HEALTH_TOKEN dropped across the apex redirect), the Dec 8 to 11 Stripe webhook failures, and on Dec 11 a live canonical tag, sitemap and every email link pointing at a redirecting URL.

### Stripe webhook delivery (inbound webhooks never redirect)

- **Canonical**: `canonicalWebhookUrl`, `endpointIssues`, `judgeProbe`, `undelivered`, `unsyncedSubscriptions` in `src/lib/stripe/webhook-health.ts`; the one subscription write path `upsertSubscription` in `src/lib/billing/subscription-sync.ts` (webhook and reconcile both); the check and repair `/api/ops/stripe-webhook` (HEALTH_TOKEN; GET reports, POST repairs), called hourly by the incident watch.
- **Rule**: an inbound webhook URL is the final origin (`https://www.dynastygeneral.app`), never a URL that redirects or sits behind auth or deployment protection. The watch points a drifted Stripe endpoint back at www, resends undelivered events (the webhook dedups by event id and sends the money alert), writes any paid subscription the webhook missed, and opens an incident if still unhealthy. A failed webhook handler releases its dedup row so Stripe's retry runs again.
- **Anti-pattern**: a webhook endpoint on the apex host, a proxy matcher or redirect over `/api`, a second subscription writer, or a dedup that turns a retry of a failed event into a 200.
- **Bug class avoided**: 2026-12-11 Stripe email: endpoint "Dynasty Copilot Production" on the apex failed 11 times since Dec 8 (307 to www, which Stripe does not follow); Stripe was the only detector. Same root as issue 169 (#291). Locked by `evals/stripe-webhook-health.test.ts`.

### Production incident log

- **Canonical**: `recordIncident` / `recordIncidentSoon` / `withCronIncidents` in `src/lib/ops/incidents.ts`; read by `/api/ops/incidents` and the hourly incident watch. Contract: `docs/team/INCIDENTS.md`.
- **Rule**: production faults are recorded here, deduped by fingerprint. Tagged `console.error("[stage]", ...)` lines are captured automatically; crons are wrapped; severe integrity issues record per kind.
- **Anti-pattern**: a surface-specific alert path, an unwrapped cron, an untagged silent catch, or showing raw engine diagnostics to users instead of recording them.

### Signup source attribution (which channel sent a signup)

- **Canonical**: `parseSignupSource(input)` and `signupSourceFromLanding({ search, referrer, ownHost })` in `src/lib/growth/signup-source.ts`
- **Returns**: `SignupSource | null` (lowercased `utm_source` / `utm_medium` / `utm_campaign` / `utm_content` / `ref` / `referrer_host`, each `[a-z0-9_.-]`, max 64 chars; null when nothing usable)
- **Inputs**: the landing URL query string + `document.referrer` (client), or the untrusted `source` body field (server). Stored on the account as `user_metadata.signup_utm` by `/api/brief-signup`.
- **Rule**: attribution never blocks a signup; parse per field (same salvage discipline as `parseCoachRequest`).
- **Anti-pattern**: reading `utm_*` params inline in another signup surface, or putting `source` inside the strict body schema so a bad tag 400s the signup.
- **Bug class avoided**: 2026-11-26 traffic plan had no way to count signups per channel (league chats, Reddit, podcasters, paid tests). Locked by `evals/signup-source.test.ts`.

### Signup funnel events (visits to accounts, per channel)

- **Canonical**: `src/lib/growth/funnel.ts` (`outcomeForBranch`, `buildFunnelRow`, `parseClientFunnelEvent`, `recordFunnelEvent`, `summarizeFunnel`, THE step count `tallyFunnel`, which `summarizeFunnel`, the weekly report and the daily report's form steps and per-campaign table all count through, issue #461, and THE submit-to-account rate `submitToAccount`: real `landing_brief` accounts over submits minus the team's own form signups, because a funnel row carries no email, issue #535), table `funnel_events` (migration 0020), client beacon `POST /api/funnel`, server `signup_result` written inside `/api/brief-signup`, read at `/admin/growth`.
- **Returns**: per UTC day and channel (utm_source, else referrer_host, else direct): distinct visits, form starts, submits, results by outcome (ok / existing / bad_username / invalid / rate_limited / sleeper_down / server_error), and accounts (auth users with `signup_source: landing_brief`, grouped by `signup_utm`).
- **Rule**: writes are fire-and-forget and never throw; a failed insert is logged (message + stack) and dropped, so measurement can never fail a signup. Source fields reuse `signup-source.ts`. No email, IP or Sleeper username is stored; service role only (RLS on, no policies).
- **Clean cutoff (#639)**: every report counts `funnel_events` only from `FUNNEL_CLEAN_SINCE` through `cleanFunnelEvents` (`src/lib/growth/clean-since.ts`): before it our own browser journeys were stored as visits. A day or week before it prints "not clean". A second cutoff (the message-test arms once had their own while the visits line had none: 1,083 "visits" in 7 days, mostly ours) is the anti-pattern; `evals/daily-funnel.test.ts` locks it.
- **Anti-pattern**: counting signups from GTM only, a second outcome mapping inside a route, storing PII on a funnel row, or a submit-to-account rate built from raw `ok` results (they include journey tests and reviewer logins: 7 ok vs 1 real account, week of 2026-11-30).
- **Bug class avoided**: 2026-11-29 nobody on the team could read GTM/GA, so channel conversion was unmeasurable before any ad spend (issue #231). Locked by `evals/funnel.test.ts`.

### Product usage events (activation and week-2 return)

- **Canonical**: `recordPageView(args)` / `recordProductEvents(rows)` / `buildProductEventRow(args)` (write) and `summarizeProductEvents(events, accounts, nowMs)` (read) in `src/lib/growth/product-events.ts`; table `product_events` (migration 0022); flag `product_events`.
- **Returns**: per signup week (Central Monday) and per signup source (`channelOf`): accounts, activated (a home or league view within `ACTIVATION_HOURS` of signup), opened a brief or welcome link, week-2 returned (any event on days `WEEK2_FROM_DAY` to `WEEK2_TO_DAY`), Coach users. Shown on `/admin/growth`; printed by `scripts/report-product-events.ts`.
- **Rule**: signed-in events only, written server-side (`home_view` on /home, `league_view` on the league page, `coach_turn` after a Coach reply, `email_open_click` when the landing URL carries `src=email_brief|email_game_day|email_welcome`; the Game Day lineup page and the Coach page write only the click through `recordEmailClick`). Every email link into our pages gets its `src` from ONE pass over the finished body, `tagEmailLinks(body, appUrl, source, { html })` in `src/lib/email/link-source.ts` (skips `/api/` links and other sites), called by the brief, Game Day and welcome composers; `untaggedAppLinks` is the test check. Anti-pattern: a `src=` hand-added in one link builder. Writes never throw and never block a render or a reply; failures log `[product-events]`; a missing table is silent. No email, IP, Sleeper username or chat text on a row. Kept `PRODUCT_EVENTS_RETENTION_DAYS` (400), purged by the daily growth report, which also logs `[product-events:silent]` when the activity sets saw signed-in accounts but no rows were written.
- **Anti-pattern**: a second usage counter per surface, a client beacon for a signed-in view the server already knows, or counting activation from `chat_history` or the activity sets directly.
- **Bug class avoided**: decision #101 (2026-12-03). `funnel_events` stops at `signup_result`, so nobody could tell whether a paid-test signup ever opened /home or came back in week 2. Locked by `evals/product-events.test.ts`.

### Weekly growth funnel (visits, signups, usage, email, paid)

- **Canonical**: `buildWeeklyFunnel(input)` + `renderFunnelMarkdown(f)` + `isInternalAccount(email, excluded)` in `src/lib/growth/weekly-funnel.ts`; rows loaded by `GET /api/ops/funnel` (Bearer `HEALTH_TOKEN`); weekly active sets written by `recordActiveUser` / `recordActivePreview` in `src/lib/growth/activity.ts`. Contract and seat ownership: `docs/team/FUNNEL.md`.
- **Returns**: per Central week (Monday start) counts for the five stages plus named gaps (`notes`). Counts only, never an email or id.
- **Rule**: every team number about users (the Monday brief, seat reports, growth claims) comes from this one count, with test, agent and team accounts excluded by `isInternalAccount`.
- **Anti-pattern**: a seat counting users by hand from auth, a second test-account filter, or a report that pastes emails.
- **Bug class avoided**: 2026-11-30 nobody on the team could answer "how many new users this week". Locked by `evals/weekly-funnel.test.ts`.

### Paid count (paying vs free trial, both growth reports)

- **Canonical**: `customerPaidRows`, `summarizePaid`, `paidStarts`, `payingNowLine` in `src/lib/growth/paid.ts`; rows from `loadStripePaid` (`funnel-load.ts`).
- **Returns**: per real account, paying (`active`, `past_due`), trialing (`trialing`), monthly revenue from paying only, would-be trial revenue apart, Pro starts in a window, and the one "Now:" sentence.
- **Consumers**: the daily report (`daily-funnel.ts`) and the weekly funnel stage 5 (`weekly-funnel.ts`, `/api/ops/funnel`).
- **Anti-pattern**: counting a free trial as paying, reading paid from the `subscriptions` table, or a second status set in a report.
- **Bug class avoided**: #505 (2026-12-07). Daily said "Paying now: 2, $28 a month"; weekly said "Paid: 0, 3 trialing", for the same accounts. Locked by `evals/funnel-paid.test.ts`.

### Daily growth stats (Isaiah's morning report)

- **Canonical**: `buildDailyFunnel(input)` + `renderDailyMarkdown(f)` in `src/lib/growth/daily-funnel.ts`; rows loaded by `GET /api/ops/funnel/daily` through the shared loaders in `src/lib/growth/funnel-load.ts`; Resend tracking kept on by `readResendTracking({ ensure: true })` in `src/lib/growth/resend-tracking.ts` (`POST /api/ops/email-tracking`).
- **Returns**: per Central day signups, visits, paid (from Stripe), checkouts, active accounts, Coach questions, sends per email type; 7-day opens and clicks per email type; paying total and monthly revenue; named gaps.
- **Rule**: paid conversions come from Stripe, never `subscriptions.created_at` (the signup time). Opens and clicks are attributed to an email type by matching each Resend email to the send ledger row for the same recipient within `MATCH_WINDOW_MS`; unverified tracking prints "not tracked", never 0%. Same internal-account filter as the weekly count.
- **Anti-pattern**: counting purchases from the `subscriptions` row's creation time, a second open-rate calculation per surface, or turning tracking on by hand in a dashboard.
- **Bug class avoided**: 2026-12-05 Isaiah asked for daily stats the night Founder Pro went live; the weekly count would have dated every purchase to the buyer's signup day. Locked by `evals/daily-funnel.test.ts`.

### Feature flags and experiments

- **Canonical**: the registry `FLAGS` in `src/lib/flags/registry.ts`, evaluated by `variantFor` / `isEnabled` in `src/lib/flags/evaluate.ts`, read server-side via `flagVariant(key, unitId)` / `flagOn(key, unitId)` in `src/lib/flags/server.ts`.
- **Returns**: the variant string (first variant = control = today's shipped behavior) or a boolean for on/off flags.
- **Inputs**: a registered flag key and a stable unit id (Sleeper username, league id, or user id). `FLAG_OVERRIDES` env is the kill switch and beats rollout; an override naming an unknown variant is ignored.
- **Rules**: control first and equal to current behavior (a flag never hides a feature users rely on by default); deterministic FNV-1a bucketing salted by flag key; every flag carries `owner` + `expires`, and `evals/flags.test.ts` fails CI on an expired flag.
- **Anti-pattern**: an ad-hoc `process.env.SOMETHING_ENABLED` toggle, a `Math.random()` split, or a client-only experiment assignment that can flicker between renders. Register the flag instead.
- **Bug class avoided**: experiments that cannot be turned off without a revert, users flipping between arms, and stale experiments piling up.

### Founder Pro price (every surface that prints or charges a Pro price)

- **Canonical**: `FOUNDER_PRO`, `founderProPrice(plan)`, `stripePriceMismatch(plan, price)`, `founderProFull(n)` and `FOUNDER_PRO_FLAG_UNIT` in `src/lib/billing/founder-pro.ts`
- **Returns**: the decided offer ($10 a month, $90 a year, 100 seats; Isaiah decision card 2026-12-02), button labels, and the reason a Stripe price does not charge exactly that.
- **Rule**: /account buttons, /pricing (C-028 text) and `/api/checkout` read these numbers and the one flag `founder_pro_offer` (unit "pricing"), so every surface flips together. Checkout refuses a closed offer (403) and a full set of seats (409). The Stripe price is resolved by `ensureFounderProPrice(stripe, plan)` in `src/lib/billing/founder-pro-stripe.ts`: the active price under lookup key `founder_pro_{monthly,annual}_v1` that passes `stripePriceMismatch`, else the env price if it passes, else a new price created on the Pro product with that key. The webhook knows these prices by `isFounderProLookupKey`. `/api/ops/stripe-prices` (HEALTH_TOKEN; GET reports, POST ensures) is called hourly by the incident watch, which opens an incident when the prices are not ready or the key is in test mode.
- **Seats**: `founderProSeatsTaken()` / `founderProSoldOut()` in `src/lib/billing/founder-pro-seats.ts` is the one seat count; /api/checkout gates on it; once it is full /pricing and /account print `FOUNDER_PRO_SOLD_OUT` instead of buttons (the /pricing ticker says sold out) and the /home strip hides entirely. A signed-out buyer is sent to sign in with `next` set to `GET /api/checkout?plan=...` (`checkoutLoginPath`), so sign-in lands in Stripe; a new account's `dg_signup` flag rides through Stripe's return URLs so GA4 `sign_up` still fires.
- **Anti-pattern**: a literal Pro price in a page, email or tracking event, a checkout that trusts the Stripe price id without checking the amount, or a price made by hand in the Stripe dashboard.
- **Bug class avoided**: 2026-12-04 funnel audit. /account offered "$99/yr" and "$14" while the decided offer was $90 / $10. Locked by `evals/founder-pro-price.test.ts`.

### Model spend accounting (cost per call, per user)

- **Canonical**: `costUsd(args)` and `recordSpend(args)` in `src/lib/budget.ts`; per-user month total via `getUserMonthSpend(userId)`.
- **Returns**: USD for one Anthropic response: uncached input at the model rate, cache reads at 0.1x, cache writes at 1.25x, output at the output rate, plus web-search fees. `recordSpend` adds it to the daily global budget and, when `userId` is passed, to the user's UTC-month total.
- **Consumers**: every Anthropic call site (`coach` route, `engine/anthropic.ts`, `scout/verdict.ts`); the free-tier spend ceiling in `consumption/track.ts` (`checkCap`).
- **Anti-pattern**: pricing tokens inline, or recording spend from `input_tokens` alone once prompt caching is on (cache reads and writes are reported separately and would vanish from the budget).
- **Bug class avoided**: 2026-11-24 cost review. The global counter could not answer "what does one user cost," and cached tokens were invisible to the budget.

### Spend pace (month to date against each approved cap)

- **Canonical**: `SPEND_CAPS`, `buildSpendReport(reads, nowMs)`, `renderSpendMarkdown`, `alertSpendPace` in `src/lib/growth/spend-pace.ts`; Anthropic month to date from `readMonthSpend()` in `src/lib/budget.ts` (key `dg:spend:month:YYYY-MM`, written by `recordSpend`, with a `:since` marker for a partial first month).
- **Returns**: per approved item (Meta ads, Anthropic production, Anthropic CI, Mako) month to date, its cap scaled to the month, and the straight-line pace to month end; all read items against the $700 monthly ceiling. An item with no source prints "not read (reason)", never $0. Pace at 80% of the cap or more logs `[spend:pace]` once per item per UTC day.
- **Consumers**: the daily growth report (`/api/ops/funnel/daily`, markdown and JSON `spend`).
- **Anti-pattern**: a cap or ceiling number written in a report or seat prompt, or an unread source printed as $0.
- **Bug class avoided**: issue #703 (2026-12-16). Spend was checked weekly from a hand-kept ledger while three things spend daily; 16 paid Coach-eval CI runs (Dec 4 to 11) spent about $310 against $80 approved, and Isaiah found it on his card first (#595). Locked by `evals/spend-pace.test.ts`.

### Daily model budget pause (what users see, who hears)

- **Canonical**: `checkBudget()`, `budgetPausedBody(feature)`, `budgetPausedMessage(feature)`, `budgetReopensLabel()` in `src/lib/budget.ts`.
- **Returns**: when the day's Anthropic spend reaches `ANTHROPIC_DAILY_USD_CAP`, every LLM route answers 503 with `budgetPausedBody`: `error` is the sentence a person reads ("Coach is paused until 6:00 PM CT. Today's analysis budget is used up."), `code` is `budget_exceeded`. The reopen time is the next UTC midnight printed in Central time. The cap writes one tagged `[budget:cap-reached]` line per instance per 10 minutes, which the incident log records as one incident for on-call; it never emails the owner.
- **Rule**: no automated check spends model budget on a deployment. Browser journeys stub every Coach POST unless `JOURNEY_MODEL_CALLS=1` (nightly and manual dispatch only).
- **Anti-pattern**: a route that writes its own "capacity reached" line or puts the code in `error`; "Try again tomorrow" (the cap resets at 6 PM CT); `alertOps` for a condition that is not an outage of enforcement itself; a journey or CI step that asks production Coach a real question per deployment.
- **Bug class avoided**: 2026-12-15. About 100 deployments a day each ran a journey that asked production Coach a real question; the $30 cap was spent by 10:14 AM CT, Coach printed "budget_exceeded", and Isaiah got three "budget_cap_reached" emails in ten minutes (one per warm server). Locked by `evals/budget-paused.test.ts`, `evals/journeys-workflow.test.ts` and journey `coach-budget-paused`.
