# Growth funnel: the five numbers the team grows against

Set 2026-11-30 by Isaiah: "the team should be counting users, because these are the goals to do growth marketing against and map customer journeys then optimize them." Every seat that touches growth or the customer journey owns one of these numbers, reports it every week, and is graded on reporting it.

## The five stages

| # | Stage | The number | Source |
|---|---|---|---|
| 1 | Visits | Unique homepage visits per week, plus form starts and submits | `funnel_events` (migration 0020), written by `/api/funnel` and `/api/brief-signup` |
| 2 | Signups | Real accounts created per week (homepage and other), and how many carry a Sleeper username | Supabase auth users + `profiles` |
| 3 | Usage | Weekly active accounts (any signed-in page load or Coach question), share of all accounts, week-2 return, signed-out preview visitors, Coach questions | Upstash daily sets `active:u:<day>` / `active:p:<day>` (`src/lib/growth/activity.ts`) + `chat_history` |
| 4 | Email activity | Tuesday briefs, game-day and welcome emails sent to real accounts, failures, open rate, click rate | `notifications` (send log) + Resend email events |
| 5 | Paid | Paying Pro accounts, free trials counted apart, Pro starts this week | Stripe subscriptions + Checkout sessions, counted for BOTH reports by `src/lib/growth/paid.ts` (#505). Founder Pro checkout is live since 2026-12-05 |

Weeks run Monday 00:00 to Sunday 23:59 America/Chicago.

**Counts only.** The report never contains an email, id, username, or league. Test, agent, and team accounts are excluded everywhere: reserved test domains (`example.com`, `resend.dev`, `.test`), `dg-reviewer`/`dg-test`/`dg-agent` logins, plus addresses with an agent tag (`+dg`, `+dgtest`, `+test`, `+qa`, `+reviewer`, `+agent`, `+e2e`) or whose base address is on the list, `ADMIN_EMAILS`, and anything in the optional `FUNNEL_EXCLUDE_EMAILS` Vercel env var. Any other plus address is a real customer and counts. Canonical: `isInternalAccount` in `src/lib/growth/weekly-funnel.ts`.

## How agents read it (no database key)

- **Weekly:** the `Funnel weekly` GitHub workflow runs Mondays at 3:00 PM Central, reads `GET /api/ops/funnel?format=md` with `HEALTH_TOKEN`, and comments the report on the pinned issue **"Growth funnel (weekly)"** (label `funnel`). Every seat reads the latest comment there at the start of its Monday run.
- **On demand:** any agent can run the workflow (Actions > Funnel weekly > Run workflow), or call `actions_run_trigger` on `funnel-weekly.yml`, and read the new comment a minute later.
- **JSON:** `GET /api/ops/funnel?weeks=6` with `Authorization: Bearer <HEALTH_TOKEN>` returns the same counts as JSON. Only the workflow and Vercel hold that token.

Code: `src/lib/growth/weekly-funnel.ts` (pure counting + the report), `src/app/api/ops/funnel/route.ts` (loads rows), `scripts/ops/funnel-report.mjs` (posts it). Locked by `evals/weekly-funnel.test.ts`.

## Daily stats (Isaiah's morning report, from 2026-12-06)

Isaiah asked (2026-12-05) for daily stats: new signups, conversions, visits, and email opens and clicks per email type.

- `GET /api/ops/funnel/daily?days=8&format=md` (Bearer `HEALTH_TOKEN`): yesterday (Central) against the day before, a 7-day trend, and email performance per type over the last 7 days. Counted by `buildDailyFunnel` in `src/lib/growth/daily-funnel.ts` with the same `isInternalAccount` filter as the weekly count.
- **Paid** is read from Stripe (subscriptions created per day, monthly vs yearly, checkouts opened). Never from `subscriptions.created_at`: a free row is inserted at signup, so that column is the signup time, not the purchase time. Paying means Stripe status `active` or `past_due`. A subscription in the 14-day free trial (`trialing`) is never paying and adds nothing to monthly revenue; both reports print it on its own ("2 on a free trial, $17.50 a month more if they convert"). The daily and weekly reports read the same rows through the same functions (`customerPaidRows`, `summarizePaid`, `paidStarts`, `payingNowLine`), locked by `evals/funnel-paid.test.ts`. Before #505 the daily report counted trials as paying ("Paying now: 2, $28 a month") while the weekly report read the `subscriptions` table ("Paid: 0, 3 trialing").
- **Email opens and clicks per type**: Resend's email list carries no kind, so each Resend email is matched to the `notifications` row written for the same recipient within 10 minutes. Opens and clicks print "not tracked" (never 0%) until the Resend tracking subdomain is verified; the report names the DNS record still missing.
- **Tracking is kept on by the platform**: `POST /api/ops/email-tracking` switches Resend open and click tracking on for the sending domain (idempotent) and re-checks the tracking CNAME. The `Funnel daily` workflow calls it before every report, so tracking stays on without anyone opening a dashboard. Opens and clicks print "not tracked" until the tracking CNAME Resend names is added in Cloudflare and verifies. The privacy page discloses the tracking under "When you get our emails". Any change to this call ships after a send day, not during one.
- **Visits are people, never automation (2026-12-11)**: `/api/funnel` drops a beacon when the page reports `navigator.webdriver` (every Playwright, Puppeteer and Selenium browser) or the user agent is a headless browser, crawler or link previewer (`isAutomatedVisit` in `src/lib/growth/funnel.ts`). The browser journeys answer `/api/funnel` inside the browser and never send it, and they fail if the homepage or any message-test arm stops sending `landing_view` or `signup_form_start`. Before this, the journeys opened all four arm URLs on every preview build and nightly: arm D read 55 visits while Meta had delivered its ad 0 times, and the arms read 308 visits against Meta's 40 landing page views, all with 0 form starts. Every visit count counts only from `FUNNEL_CLEAN_SINCE` (Sat Dec 12, midnight CT; `cleanFunnelEvents` in `src/lib/growth/clean-since.ts`, re-exported by `funnel.ts`; `MESSAGE_TEST_CLEAN_SINCE` is the same moment): the daily visits line, its form steps, the 7-day trend, the campaign table, the message-test arms and the weekly Visits row (#639). A day or week before it prints "not clean", never a number; the 7-day line says how many clean days it covers ("7 days (clean since Sat Dec 12, 2 days)"); a day with 0 visits says no ad or campaign traffic reached the page, so it reads as a stalled bet. `evals/daily-funnel.test.ts` fails if either report counts `funnel_events` without the shared cutoff. Any new script that opens our pages in a browser against production must leave `navigator.webdriver` on or route `/api/funnel` away.
- **Schedule**: the `Funnel daily` workflow runs at 5:45 AM CT and comments on the pinned issue "Growth stats (daily)" (label `funnel-daily`); the project's 7 AM CT task relays the latest comment to Isaiah. It also runs once on merge when the daily pipeline changes.

## Trend alarm

A number reported twice going the wrong way with nobody on it is a failure of the report (rearchitecture principles, "The backlog interaction", 2026-12-19). So the `Trend alarm` workflow (`.github/workflows/trend-alarm.yml`, daily after this report) reads real signups and accounts that used the app per full Central day (`/api/ops/funnel/daily`) and the open `ready` issue count per day (GitHub). When one moves the wrong way two full days running, it opens one issue labelled `ready`, `priority:1`, `trend-alarm`, `alarm:<metric>`, naming the owning seat (table below), a 24-hour deadline, the numbers and the first moves. It comments on an open alarm each day (still sliding, or recovered); the owner closes it. Engineer lanes take `trend-alarm` issues first (`engineer.md`, queue step 1). Rules and owners: `src/lib/ops/trend-alarm.ts` (`TREND_SPECS`); locked by `evals/trend-alarm.test.ts`.

## Seat ownership and targets

Targets come from `docs/team/BUSINESS_PLAN.md` ("Targets by checkpoint"), the one source for funnel targets; this file names the owner and the metric, and the table below shows the first checkpoint for reference. When the plan changes, the plan wins. Until the plan file is on main, seats use the first-checkpoint numbers below and say they are draft.

| Stage | Owner | Metric the seat reports | Target (provisional) |
|---|---|---|---|
| 1 Visits | marketing lead (with growth-paid for paid channels) | unique visits; visit to form-start rate | 250 visits/week; visit to signup 10% |
| 2 Signups | marketing lead (with growth-partnerships for creator and community channels) | real signups; submit to account rate (real form accounts over real submits, `submitToAccount`) | 25 real signups/week (with Sleeper); 80% of submits become accounts |
| 3 Usage | product steward | weekly active share of accounts; week-2 return | 50 weekly active accounts; 40% week-2 return; 60% activation in 7 days |
| 4 Email | marketing lead (lifecycle email) | open rate and click rate on sends to real accounts; failed sends | 50% brief opens, 0 failed sends |
| 5 Paid | product steward (Free vs Pro map) | paying + trialing; billing status | 0 by design until launch; plan targets from April (Day Passes, Pro subscribers, revenue) |
| Data integrity | stats steward | the funnel counts match a manual spot check; exclusions hold | 0 test accounts in counts |
| Scorecard | chief of staff | the scorecard in the Monday brief | every row filled every week |

Ad spend stays gated on the marketer + product manager readiness signoff (2026-11-29). Owning visits does not unlock spend.

### The line every owning seat writes

Every weekly report from an owning seat starts with this line, copied from the latest funnel issue comment:

```
Funnel: <metric> <this week> (<last week>), target <target>. Moved because: <one reason>. Next: <the one thing this seat does this week to move it>.
```

If the number is not tracked yet, the seat writes `Funnel: <metric> not tracked (<the gap>)` and names who closes the gap. "Not tracked" two weeks running is an interrupt to the chief of staff.

### Evaluator rule

A seat that owns a funnel metric **fails its weekly run** when its report lacks the `Funnel:` line, cites a number that does not match the funnel issue for that week, or leaves out the "Next" action. The evaluator checks each report against the funnel issue comment for the same week. A repeat failure counts as a repeat of Isaiah's 2026-11-30 feedback.

## Monday brief scorecard (chief of staff)

The brief opens its Scoreboard with this table, copied from the funnel issue:

```
## Funnel scorecard (week of <Monday>)
| Stage | This week | Last week | Target | Owner | On track? |
|---|---|---|---|---|---|
| 1 Visits | | | 250 | marketing lead | |
| 2 Signups (real) | | | 25 | marketing lead | |
| 3 Weekly active accounts | | | 50 | product steward | |
| 3 Week-2 return | | | 40% | product steward | |
| 4 Email open rate | | | 50% | marketing lead | |
| 5 Paid | | | per BUSINESS_PLAN.md | product steward | |
Biggest drop this week: <stage to stage, with the rate>. Owner and fix: <seat, action>.
```

## Customer journey map (first version, 2026-11-30)

What a new manager goes through, what we measure at each step, and where people are most likely to drop today.

| Step | What happens | Measured by | Known leak |
|---|---|---|---|
| Find us | League chat, Reddit, podcast, ad | `utm_source` / referrer on the visit | No traffic push yet; ads gated |
| Land | Homepage | `landing_view` | Not collecting until migration 0020 runs |
| Start | Types email + Sleeper username | `signup_form_start` | Same |
| Submit | `/api/brief-signup` | `signup_submit`, `signup_result` | Wrong Sleeper username or Sleeper down shows as `bad_username` / `sleeper_down` |
| Account | Account created, 24h view-only /home preview cookie | auth user, `active:p` preview count | Preview ends after 24 hours; returning needs the sign-in link |
| Welcome email | Welcome brief sent after signup | `notifications` kind `welcome_brief` | Held as a preview to Isaiah whenever the approved welcome version in Vercel does not match the code (it did not match on 11-29), so new signups may get nothing |
| Come back | Signs in from an email link | `active:u` weekly active, week-2 return | Sign-in link depends on the Supabase SMTP path |
| Weekly emails | Tuesday brief, Sunday game day | `notifications` sends, Resend opens/clicks | Same approved-version gate; opens not tracked until Resend tracking is on |
| Use | /home, league pages, Coach | weekly active, Coach questions | None measured yet |
| Pay | Pro trial and subscription | `subscriptions` | Billing off until the 2027 rookie-draft launch |

The first two weeks of numbers fill in the rates between steps; the report's "Where people drop" line computes them each week. The biggest leak becomes the product steward's and marketing lead's first item in the next brief.

## Money alerts (2026-12-08)

Every paying change emails the owner the moment Stripe reports it: a new paid plan, a Day Pass, a plan set to cancel, a cancel taken back, a failed payment, a plan that ended. Source: the Stripe webhook (`src/app/api/stripe/webhook/route.ts`) through `src/lib/billing/money-alert.ts`. Recipients: `MONEY_ALERT_TO`, else `FEEDBACK_NOTIFY_TO`, else the first `ADMIN_EMAILS` entry. The daily report opens with paying customers (total, monthly revenue, yesterday's changes, one line each); names and emails stay on /admin/growth and in the alert email.
