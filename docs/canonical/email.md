# Canonical sources: Email

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

### Deliverable recipient (can this address get mail)

- **Canonical**: `isDeliverableAddress(email)` in `src/lib/email/recipient.ts`
- **Returns**: `boolean`. False for reserved names that never deliver (RFC 2606 / 6761): `example.com` / `.net` / `.org` and their subdomains, anything under `.example`, `.test`, `.invalid`, `.localhost`, and malformed addresses. Resend's test inbox (`delivered+label@resend.dev`) stays deliverable.
- **Consumers**: every send to a user's own address: the weekly brief and game-day crons (counted as `undeliverable`, no error), the welcome (`no_account`), the sign-in link, the AAR notice.
- **Anti-pattern**: a new `emails.send(` to a user address without the check. `evals/email-recipient.test.ts` fails any file that calls `emails.send(` and is not classified as a user send (checked) or an admin send (exempt).
- **Bug class avoided**: incident #445 (2026-12-06). An account signed up with an example.com address; Resend refused it with a validation_error, which logged as a failed game-day send and opened an incident on every broadcast.

### Email list subscriptions (who gets which email)

- **Canonical**: `LISTS`, `optOutKinds(list)`, `optedOutUsers(rows, list)`, `isSubscribed(kinds, list)`, `preferences(kinds)`, `sendAllowed(...)`, `setListPreference`, `recordOptOut` and `parseUnsubscribeLink` in `src/lib/email/subscriptions.ts`; links from `unsubscribeUrl(appUrl, userId, list)` in `src/lib/email/unsubscribe.ts`.
- **Returns**: per list (`weekly_brief`, `game_day`, `welcome`; channel, legal class, default) whether a user gets it. Storage is `notifications` rows (league "*"): `optout_<list>` turns one list off; `weekly_brief_optout` (`STOP_ALL_KIND`, the pre-#371 kind) stops every marketing list, so earlier opt-outs carry over.
- **Rule**: every sender reads its own list through this module and calls `sendAllowed` before the send (logs `[subscriptions:sent-to-opted-out]`, opens an incident). An unsubscribe link stops its own list (`v=2`); its confirm page also offers "Stop all emails"; a link sent before #371 (no `v`) stops everything, as it promised. /account toggles each list (`EmailLists`). Sign-in links never read list state. A new email or channel is a `LISTS` entry.
- **Anti-pattern**: `OPT_OUT.kind(...)` read inline in a sender. Lint "no inline email opt-out kind" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: issue #371 (Isaiah, 2026-12-03). One opt-out row stopped both the brief and Game Day, and no email had its own control. Locked by `evals/subscriptions.test.tsx`.

### Email audience (test account or customer, one copy per person)

- **Canonical**: `audienceFor(email, cfg)`, `planAudience(rows, cfg)` and `markForAudience(email, audience)` in `src/lib/email/audience.ts`; `loadAudiencePlan(admin, profiles)` in `src/lib/email/audience-load.ts` loads every auth email once per run.
- **Returns**: per account `{ audience: "customer" | "test", skip: "test" | "duplicate" | null, duplicateOf }`. Test = `isInternalAccount` over the team list (ADMIN_EMAILS, FUNNEL_EXCLUDE_EMAILS, EMAIL_PREVIEW_TO, EMAIL_REPLY_TO, plus the journey account's inbox), except an exact team address, which is that person's real account. Duplicate = same inbox (plus tag and Gmail dots ignored) and same Sleeper user as an account already sending. The founder's own Sleeper user (`FOUNDER_SLEEPER_USERS`) is one person across every inbox: the copy goes to the account already sent, else one that can receive it, else a team account, else the latest sign-in.
- **Rule**: a broadcast sends to nobody with a `skip`: test accounts and duplicates get no copy. A preview or welcome to a test account still starts "[Test]" with a banner naming the account and Sleeper user. Different inboxes on any other Sleeper user all send, because Sleeper names are not verified and could be two people. Consumers: weekly brief and game-day crons (skip + mark), welcome send (mark).
- **Anti-pattern**: a content send that uses the rendered subject directly, or a second test-account filter. `evals/email-audience.test.ts` checks the three content sends.
- **Bug class avoided**: 2026-12-08 Week 13 brief. Isaiah got six briefs in a minute, four to test aliases under customer subjects, and could not tell whether anything was wrong. 2026-12-26 Game Day: he got five at 10:00, three tests plus copies of his own at different inboxes.

### Email render drift (preview notice vs broadcast)

- **Canonical**: `renderFingerprint` / `renderFingerprints` in `scripts/lib/render-fingerprint.cjs` (stamped at build by `next.config.ts` as `EMAIL_RENDER_FP_WEEKLY_BRIEF`, `EMAIL_RENDER_FP_GAME_DAY`, `EMAIL_RENDER_SHA`); `recordRenderStamp`, `checkRenderDrift`, `judgeRenderDrift` in `src/lib/email/render-drift.ts`.
- **Returns**: a 16-hex hash of every local source file the email's cron route imports. A notice stores it per admin (`email_render:<email>:<version>:<slot>`). The broadcast compares and reports `render_drift` in the send report.
- **Rule**: a different fingerprint logs `[email:render-drift]` (opens an incident) with the version, both stamps and the GitHub compare page, and the send still goes. A missing stamp in production logs `[email:render-stamp]`. Data never moves the fingerprint; only code does.
- **Anti-pattern**: trusting the hand-set template version to say what rendered, or hashing the rendered HTML (scores and odds change between notice and send, so it would drift every week).
- **Bug class avoided**: #696 (Tue Dec 15 brief). Seven render-changing PRs merged after the preview, under the same version, and nobody could tell. Locked by `evals/render-drift.test.ts`.

### Email send slots by season (which notices are due, Game Day off after the regular season)

- **Canonical**: `approvalSlots(now, nfl)` in `src/lib/email/approval-slots.ts`; `gameDayRuns(nfl)` and `GAME_DAY_OFF_SEASON_NOTE` in `src/lib/email/game-day/season.ts`.
- **Returns**: the send slots the approvals check expects a notice for. The weekly brief slot carries `OFFSEASON_BRIEF_TEMPLATE_VERSION` when Sleeper's season type is post or off; the Game Day slot has no next send outside the regular season (`gameDayOff`), so `/api/ops/email-approvals` marks it `standing_down` and the incident watch skips it. A null NFL state keeps the in-season check.
- **Rule**: the Game Day cron, the approvals check, the incident watch and Send now all read the same season test.
- **Anti-pattern**: a surface that decides "Game Day runs this week" from its own season check, or an approvals slot that assumes the in-season brief version in the offseason.
- **Bug class avoided**: issue #264 slice 2 (2026-12-20). After the regular season the watch would alert every Saturday for a Game Day notice that can never be sent, look for the offseason brief's notice under the wrong version, and Send now printed "refused (unknown)". Locked by `evals/game-day-stand-down.test.ts` (real-league snapshot, post and off).

### Weekly brief send time (next brief day)

- **Canonical**: `nextBriefSend(now)` / `nextBriefDayLabel(now)` in `src/lib/email/brief-schedule.ts` (`BRIEF_CRON`)
- **Returns**: the next Tuesday 13:00 UTC send, and its Central-time label ("Tue Dec 1").
- **Use**: any copy that says when the next brief reprices something (the /home closed-trade note).
- **Anti-pattern**: hardcoding "Tuesday" or a date in copy. `evals/decision-home.test.tsx` fails if `BRIEF_CRON` drifts from the `vercel.json` cron.

### Offseason brief (after the NFL regular season)

- **Canonical**: `offseasonFacts(args)` in `src/lib/email/build-brief.ts` (sets `DeskLeague.offseason` when `isOffseasonType(seasonType)`), `offseasonLeagueRead(league)` and `composeOffseasonBrief(args)` in `src/lib/email/offseason-brief.ts`.
- **Returns**: per league the final record and place (`calcStanding`), the champion (the winners bracket's p 1 game, `managerLabel`), the veterans to shop (`offseasonDrops`), trades open (`tradeWindow` with no NFL week) and the user's own next 1st with its slot (`projectedDraftSlots`); the read adds the plan (`planJob`, `ranksLine`), the next draft's 1sts held (`PlanRead.nextFirsts`) and the move or hold (`eliminatedRead`).
- **Rule**: the weekly brief cron sends this when Sleeper's season type is "post" or "off" (issue #264), under `OFFSEASON_BRIEF_TEMPLATE_VERSION` with the same notice and Hold flow. Dynasty and keeper readers get it every Tuesday; a reader whose leagues all reset gets it once a season. Game Day exits before its send gate outside the regular season. Slots always say "by final record".
- **Anti-pattern**: a cron that exits silently outside the regular season, or offseason copy that computes its own standings, slots or sells.
- **Bug class avoided**: issue #264 (gap review 2026-11-30): both email crons exited on any season type but "regular", so every account went silent from mid-January to September. Locked by `evals/offseason-brief.test.ts` (real-league snapshot, post and off).
