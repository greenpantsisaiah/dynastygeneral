/**
 * The purpose tree, as data. Human version: docs/purpose/PURPOSE_TREE.md.
 *
 * Every pillar has a purpose, a parent it serves, one accountable owner,
 * the code it owns (path globs), and named user journeys that prove it does
 * its job. CI reads this file:
 *   - evals/purpose-tree.test.ts checks the tree is whole (parents exist,
 *     every live journey's test file exists, owned code is not orphaned).
 *   - scripts/purpose/check-pr.ts maps a PR's changed files to pillars and
 *     fails the PR unless its body cites each pillar's purpose.
 *
 * Changing a purpose or a parent is an Isaiah decision (docs/team/decisions-log.md).
 * Adding a journey, an owner swap, or a path glob is a normal PR.
 */

export type PillarId =
  | "mission"
  | "win-the-decision"
  | "grow"
  | "earn"
  | "decision-engine"
  | "lineup-waivers"
  | "trade-advice"
  | "title-odds"
  | "weekly-brief"
  | "game-day-email"
  | "email-delivery"
  | "home"
  | "league-page"
  | "coach"
  | "marketing-site"
  | "signup-onboarding"
  | "billing";

export type JourneyStatus =
  /** Runs in CI today and fails the build when the journey breaks. */
  | "live"
  /** Partly covered: a CI test checks some of it; `gap` says what is not checked. */
  | "partial"
  /** Not checked by anything yet. `gap` says what is missing. */
  | "missing";

export interface Journey {
  id: string;
  /** Who, in what situation, wants what. Plain words. */
  story: string;
  /** What must be true at the end, stated so a test can check it. */
  passes_when: string;
  status: JourneyStatus;
  /** The CI test that runs it (required unless status is "missing"). */
  test?: string;
  /** What is not checked yet (required unless status is "live"). */
  gap?: string;
}

export interface Pillar {
  id: PillarId;
  name: string;
  /** One sentence: what this exists to do for the user or the business. */
  purpose: string;
  /** The pillar this one serves. Only "mission" has none. */
  parent: PillarId | null;
  /** How this pillar serves its parent, in one sentence. */
  serves_parent_by?: string;
  /** The one seat accountable for this pillar's journeys passing. */
  owner?: string;
  /** Code this pillar owns. Simple globs: `**` any depth, `*` within a segment. */
  paths?: string[];
  journeys?: Journey[];
  /** The ways this pillar fails users, used for pre-mortems and design notes. */
  failure_modes?: string[];
}

/**
 * Open PRs per pillar at which the purpose check prints an overlap note for
 * the reviewer. A note only, never a failure: the WIP limit was removed
 * 2026-12-07 (Isaiah: "I need it to move fast").
 */
export const WIP_LIMIT_PER_PILLAR = 2;

export const PILLARS: Pillar[] = [
  {
    id: "mission",
    name: "DynastyGeneral",
    purpose:
      "A fantasy advisor managers trust enough to come back to every week and pay for.",
    parent: null,
  },
  {
    id: "win-the-decision",
    name: "Win the decision in front of you",
    purpose:
      "Tell each manager the one right move (or an honest hold) for every league, every week, that is true, the same everywhere, and still valid when they read it. When several views are close, show the alternatives instead of hiding them.",
    parent: "mission",
    serves_parent_by: "Trust in the advice is the product; without it nobody returns or pays.",
  },
  {
    id: "grow",
    name: "Get managers in the door",
    purpose: "Turn a visit into a connected Sleeper account that gets its first useful read in under a minute.",
    parent: "mission",
    serves_parent_by: "No users, no habit, no revenue.",
  },
  {
    id: "earn",
    name: "Get paid",
    purpose: "Charge the managers who use it a lot, without taking the weekly email away from anyone.",
    parent: "mission",
    serves_parent_by: "Revenue has to cover costs before the company can grow.",
  },

  // ---------------------------------------------------------------- engine
  {
    id: "decision-engine",
    name: "Decision engine",
    purpose:
      "Decide each league's moves once or twice a week, and again when significant news lands (an injury report, a depth chart change): the action with named players and teams, why, valid until when, how sure, and how the three analysts vote. Every surface is built off that one decision, which comes from our own root data (the product's data advantage), never from an LLM reasoning over the latest web context alone.",
    parent: "win-the-decision",
    serves_parent_by: "One call computed once is the only way email, /home, the league page and Coach can agree.",
    owner: "engineer (engine lane)",
    paths: [
      "src/lib/decisions/**",
      "src/lib/strategy/**",
      "src/lib/engine/**",
      "src/lib/players/**",
      "src/lib/roster/**",
      "src/lib/sleeper/**",
      "src/lib/predictions/**",
    ],
    failure_modes: [
      "Two surfaces show different calls for the same league and week (F2).",
      "A call outlives its clock: a trade after the deadline, a lineup after kickoff (F3).",
      "Recommends a player who is out, cut, or not on the roster (F4).",
      "States an opinion with no named move (F5).",
    ],
    journeys: [
      {
        id: "engine-one-call",
        story: "Isaiah opens the email, then /home, then the league page, then asks Coach, for 12 Man. in week 13.",
        passes_when: "The drop, the add, the trade partner, the ask, the odds and the deadline are identical on all four.",
        status: "partial",
        test: "evals/surface-parity.test.ts",
        gap: "Checks email vs /home vs league page for trades and odds only. Drops, waiver adds and lineup calls are not compared, and Coach is not in the comparison at all.",
      },
      {
        id: "engine-clock",
        story: "A manager reads the brief one minute after the trade deadline, and again after Sunday kickoff.",
        passes_when: "No surface offers a trade after the deadline or a lineup change for a player whose game started.",
        status: "partial",
        test: "evals/scenario-matrix.test.ts",
        gap: "Email and /home builders are checked at several clocks; Coach is not (issue #320, Coach offered a trade after the Europa deadline).",
      },
      {
        id: "engine-real-player",
        story: "A manager with an Out, IR or bye-week starter gets lineup and waiver advice.",
        passes_when: "Nothing names an unavailable or unrostered player as a start, add, or trade piece.",
        status: "live",
        test: "evals/scenario-matrix.test.ts",
      },
    ],
  },
  {
    id: "lineup-waivers",
    name: "Lineup and waivers",
    purpose:
      "Each week, name who to start, who to add and who to drop, from who is actually playing and producing.",
    parent: "decision-engine",
    serves_parent_by: "Lineup and waiver calls are most of the weekly moves a manager can act on.",
    owner: "engineer (engine lane)",
    paths: [
      "src/lib/email/trade-desk/waivers.ts",
      "src/lib/email/trade-desk/waiver-pool.ts",
      "src/lib/email/game-day/lineup.ts",
      "src/lib/sleeper/auto-sub.ts",
      "src/app/lineup/**",
      "src/components/lineup/**",
    ],
    failure_modes: [
      "Email and Coach name different drops for the same add.",
      "Picks up a player with no role (ranked by dynasty value, not production).",
      "Tells a manager to swap in an auto-sub league.",
      "Sends a manager to Sleeper as the next step, where the phone app opens whichever league was viewed last, instead of our own deeper read of that league (Isaiah, 2026-12-04, 12 Man.).",
      "A \"Fix lineup\" button lands on more advice and more buttons instead of the change to make (Isaiah, 2026-12-05, Finders Keepers).",
      "A start/sit reason prints only Sleeper's projections, so the call reads as Sleeper repeated back instead of the engine's own read. Every start/sit reason leads with the engine's expected points and chance and names Sleeper's projection only as an input it blended (Isaiah, 2026-12-19, Imaginary Football).",
    ],
    journeys: [
      {
        id: "waiver-same-drop",
        story: "12 Man.: both TEs are out. The email names an add and a drop; Isaiah asks Coach who to drop.",
        passes_when: "Coach names the same add and drop as the email, in every turn.",
        status: "missing",
        gap: "No test compares Coach's drop to the email's. PR #319 (one drop rule) is blocked.",
      },
      {
        id: "lineup-who-is-playing",
        story: "Game-day email for a manager with a Questionable starter and a hot backup.",
        passes_when: "The call reads the matchup and recent points, never names a player with zero recent snaps.",
        status: "live",
        test: "evals/game-day.test.ts",
      },
      {
        id: "lineup-engine-reason",
        story: "Imaginary Football: Isaiah has Tyler Allgeier at FLEX and Malik Nabers benched; Sleeper projects 11.5 and 7.3. He reads the Game Day call and asks whether it is our model or Sleeper's.",
        passes_when: "The email moves row, the Moneyballer card, the /home and league-page move, and Coach lineup_call.swaps all lead with the engine's expected points and chance, and name Sleeper's projections as the input; no lineup reason opens with \"Sleeper projects\".",
        status: "live",
        test: "evals/lineup-engine-reason.test.ts",
        gap: "The engine still does not read a role change (Allgeier's 21 and 29 carries since Jeremiyah Love went on IR) or the defense matchup inside the blend; that needs a backtest before it moves a number.",
      },
      {
        id: "lineup-one-scale",
        story: "777. pays 0.2 a carry, first downs and long-play bonuses. Isaiah weighs Cam Ward, his starter (28.5 a game in 777. scoring), against Anthony Richardson, just added, before kickoff.",
        passes_when: "Both QBs' expected points are on 777.'s own scoring: each Sleeper projection is scored with the league's scoring_settings before it is blended with a season rate from 777.'s matchup points, so a new pickup is never behind by the gap between scales.",
        status: "live",
        test: "evals/league-scored-projections.test.ts",
        gap: "The captured fixture projections carry points only, so the test injects two stat lines; recapturing with CAPTURED_STAT_KEYS makes every replayed line league-scored. Position-only bonuses (bonus_rec_te) are not in a projection line and are left out.",
      },
      {
        id: "one-hole-one-player",
        story: "Europa: Quinshon Judkins is Out and the best healthy player on the bench is projected 3.9 points. Isaiah reads the lineup fix and the brief's claim for that hole.",
        passes_when: "One rule names the free agent for a hole (the Out starter's backup, then this week's projection, then recent points), and he is named over a healthy bench fit only when projected 2 or more points above it. A backup's number is labelled as the Out starter's, never printed as his own.",
        status: "live",
        test: "evals/one-free-agent-pick.test.ts",
      },
      {
        id: "lineup-page-stays-in-app",
        story: "Isaiah taps \"Check 12 Man.\" on /home, reads the lineup call, and wants more.",
        passes_when: "The lineup page's main button opens our 12 Man. league page as him, Coach opens on that lineup, and Sleeper is only a secondary link that names no league, at 390px and desktop.",
        status: "live",
        test: "evals/lineup-landing-in-app.test.ts",
        gap: "The browser journey (scripts/journeys/run.cjs, lineup-page-stays-in-app) checks 390px and desktop nightly on production (preview runs are skipped until the Vercel bypass secret is set); the eval checks the rendered page on the real-league snapshot. Neither proves a Sleeper deep link opens the right league on iOS or Android, which is why Sleeper stays secondary.",
      },
      {
        id: "fix-lands-on-fix",
        story: "Isaiah taps \"Fix Finders Keepers lineup\" in the Game Day email (start Kyle Monangai for Jadarian Price) and expects the next screen to be where he makes the change.",
        passes_when: "The lineup page lists the change as a step, checks the league name above the button, and its first and only filled button is Make the change in Sleeper; the long call paragraph and a second primary button are gone; our breakdown and Coach are secondary links. Pages with nothing to change keep our league page as the main button. At 390px and desktop.",
        status: "live",
        test: "evals/lineup-landing-in-app.test.ts",
        gap: "The browser journey (scripts/journeys/run.cjs, fix-lands-on-fix) runs on live data, so it checks the fix layout only in weeks Finders Keepers has a change; the eval pins Isaiah's Monangai-for-Price case on the real-league snapshot every run.",
      },
      {
        id: "checked-waivers-closest",
        story: "Playoff week, no claim fires in Europa (Shhhh777). The brief's \"Checked waivers\" line must say which free agent came closest to his lineup and by how much, not lead with a backup QB who has no projection, and must not tell him to keep a bench player nobody proposed cutting.",
        passes_when: "From three managers' seats on the real-league snapshot, a projected week names the free agent closest to the lineup with both numbers, never a no-projection free agent while a projected one exists, and a keep appears only as \"Keep X, the would-be drop\".",
        status: "live",
        test: "evals/waiver-hold-line.test.ts",
      },
      {
        id: "superflex-cover-not-empty",
        story: "12 Man.: one healthy QB, George Pickens (WR) in the superflex, Mason Rudolph on waivers. Isaiah reads the lineup card (no change) and the claim card under it.",
        passes_when: "No claim says a QB spot is empty or that an empty spot scores 0 while a healthy RB, WR or TE holds the superflex; in a week that counts the QB add is measured against that player by Sleeper's projection and claimed only past the 2-point edge, and that player is never the drop.",
        status: "live",
        test: "evals/superflex-cover-claims.test.ts",
      },
    ],
  },
  {
    id: "trade-advice",
    name: "Trade advice",
    purpose:
      "Give a sendable offer: the partner, the pieces each side gives, how fair it is, by when, and why it fits this roster.",
    parent: "decision-engine",
    serves_parent_by: "Trades are the decisions managers most want help with and least trust themselves on.",
    owner: "trade-advisor",
    paths: [
      "src/lib/trade/**",
      "src/lib/strategy/verdict/ask.ts",
      "src/lib/strategy/verdict/season-phase.ts",
      "src/lib/strategy/verdict/buyers.ts",
      "src/lib/email/trade-desk/deadline.ts",
      "src/app/api/decisions/trade/**",
    ],
    failure_modes: [
      "Names a partner but no return, or a return the partner cannot give.",
      "Offers an injured piece in redraft.",
      "Sells to a title rival.",
    ],
    journeys: [
      {
        id: "trade-sendable",
        story: "A contender asks what to get for Tyler Warren.",
        passes_when: "The answer names a partner, both sides' pieces, a fairness percent and a trade-by time.",
        status: "live",
        test: "evals/seller-line-offers.test.ts",
      },
    ],
  },
  {
    id: "title-odds",
    name: "Title odds and contend-or-sell",
    purpose:
      "Say honestly how likely this team is to make the playoffs and win, and whether to push or sell, with one number everywhere.",
    parent: "decision-engine",
    serves_parent_by: "Contend or sell sets the direction for every trade and waiver call.",
    owner: "stats-steward",
    paths: [
      "src/lib/strategy/verdict/season-sim.ts",
      "src/lib/strategy/verdict/from-sleeper.ts",
      "src/lib/strategy/verdict/title-race.ts",
      "src/lib/strategy/verdict/compose.ts",
      "src/lib/strategy/verdict/load.ts",
      "src/lib/strategy/verdict/bracket-sim.ts",
      "src/lib/strategy/verdict/playoff-odds.ts",
    ],
    failure_modes: [
      "Card, analyst line, /home and email print different odds (issue #255).",
      "Injured starters keep full credit.",
      "A rank word (\"2nd best\", \"not yet the favorite\") ranks raw odds while the line prints a tie (issue #531): rank on printed odds, ties shared (titleStanding).",
    ],
    journeys: [
      {
        id: "odds-one-number",
        story: "Isaiah sees 12 Man. title odds on the card, in the analyst lines, on /home and in the email.",
        passes_when: "All four print the same percent.",
        status: "partial",
        test: "evals/surface-parity.test.ts",
        gap: "Analyst lines are not compared (issue #255).",
      },
    ],
  },

  // -------------------------------------------------------------- surfaces
  {
    id: "weekly-brief",
    name: "Weekly brief email",
    purpose:
      "Every Tuesday, bring each manager back with this week's moves across all their leagues and how last week's calls did, with some fun that gets people engaged. The brief is the primary sales tool: how good it is decides how many readers come into the platform and move to paid.",
    parent: "win-the-decision",
    serves_parent_by: "The brief is the weekly habit and the main growth lever; it renders the engine's calls, it does not make its own.",
    owner: "product-steward",
    paths: [
      "src/lib/email/build-brief.ts",
      "src/lib/email/weekly-brief.ts",
      "src/lib/email/offseason-brief.ts",
      "src/lib/email/trade-desk/**",
      "src/app/api/cron/weekly-brief/**",
      "src/lib/email/sealed-read/**",
      "sealed/**",
    ],
    failure_modes: [
      "Says something the app or Coach contradicts.",
      "Leads with filler instead of the move.",
      "Shows a league the manager left, or misses one.",
      "Gives a reader with one to three leagues counts instead of a read: \"your 1 league\", a builds map with no plan, no season plan for a redraft or best-ball team.",
    ],
    journeys: [
      {
        id: "brief-one-league-season-plan",
        story: "A manager with only one redraft or best-ball league (Isaiah's 777. test account, Dec 15) opens the Tuesday brief in the regular season and in a bracket week.",
        passes_when: "The league is named, never counted; it gets a season plan (plan name, where it stands in the title race, its strongest and thinnest room, one move or one hold) and the league page prints the same plan; no age map for a one-season reader; the content lint is clean.",
        status: "live",
        test: "evals/season-plan.test.ts",
      },
      {
        id: "weekly-sealed-approval",
        story: "A new version of the Tuesday email is deployed. Isaiah gets the preview at his own address Monday, even if no account uses that address; every other account waits.",
        passes_when: "Nobody else gets anything until he taps Approve on that exact version; after it, each reader gets it once a week, an opted-out one never; any other version, or missing player data, sends nothing.",
        status: "live",
        test: "evals/sealed-weekly-send.test.ts",
      },
      {
        id: "brief-every-league",
        story: "Isaiah's Tuesday brief, all his real leagues, at 390px and 680px.",
        passes_when: "Every active league appears, each item is a move or a hold, every link opens that league, and nothing fails the content lint.",
        status: "partial",
        test: "evals/weekly-brief.test.ts",
        gap: "Renders one user's snapshot as HTML; nobody's brief is opened in a phone-width browser in CI, and only one user is covered.",
      },
      {
        id: "brief-offseason",
        story: "After the NFL regular season (Sleeper season_type post or off), Isaiah's Tuesday brief, all his real leagues.",
        passes_when: "The cron sends the offseason brief instead of exiting; every league prints how it finished and a move or an honest hold; dynasty leagues name the next draft's 1sts with slots by final record and who holds the user's own 1st; reset leagues invent no move; an unreadable NFL state opens an incident.",
        status: "partial",
        test: "evals/offseason-brief.test.ts",
        gap: "Renders the snapshot with the season type set by hand: no captured offseason Sleeper state yet, and a league renewed for the next season (0-0 records) prints no result until slice 2 reads previous_league_id.",
      },
      {
        id: "brief-look-back",
        story: "The brief grades last week's calls.",
        passes_when: "Only final scores are graded, and a tied call reads as a tie.",
        status: "live",
        test: "evals/look-back.test.ts",
      },
    ],
  },
  {
    id: "game-day-email",
    name: "Game-day email",
    purpose: "Before kickoff, tell each manager the lineup changes worth making and nothing else.",
    parent: "win-the-decision",
    serves_parent_by: "Lineup moves are time-boxed; this is the one reminder that lands in the window.",
    owner: "product-steward",
    paths: ["src/lib/email/game-day/**", "src/app/api/cron/game-day/**"],
    failure_modes: [
      "A close call reads one way in the email and another on /home or in Coach. Every surface prints the number the engine compared (a Questionable player counted at his chance to play) and the same verdict (QA 2026-12-20, 12 Man.: /home said Gordon II was ahead 10.2 to 5.5 \"(60%)\", hiding the 7.2 the engine weighed).",
    ],
    journeys: [
      {
        id: "game-day-only-real-moves",
        story: "Saturday morning, a manager with one Out starter and one optimal lineup.",
        passes_when: "One email per person per week; the Out starter gets a named replacement; the optimal league says so in one line.",
        status: "live",
        test: "evals/game-day.test.ts",
      },
    ],
  },
  {
    id: "email-delivery",
    name: "Email delivery",
    purpose:
      "Every scheduled email reaches every eligible person exactly once, on time, without Isaiah tapping, pasting, or touching settings, and reports bounces and clicks and accepts replies so readers can give feedback.",
    parent: "weekly-brief",
    serves_parent_by: "A brief that does not arrive serves nobody.",
    owner: "engineer (on call)",
    paths: [
      "src/lib/email/send-*.ts",
      "src/lib/email/sender.ts",
      "src/lib/email/recipient.ts",
      "src/lib/email/audience*.ts",
      "src/lib/email/holds.ts",
      "src/lib/email/held-ledger.ts",
      "src/lib/email/render-drift.ts",
      "src/lib/email/lint-policy.ts",
      "src/lib/email/unsubscribe.ts",
      "src/lib/email/subscriptions.ts",
      "src/lib/email/brief-schedule.ts",
      "src/lib/email/approval-slots.ts",
      "src/lib/email/mailing-address.ts",
      "src/lib/email/feedback-notify.ts",
      "src/lib/email/aar-notify.ts",
      "src/app/api/cron/aar-notifications/**",
      // The hourly watch kick (#522): the watch is what flags a missed send or notice.
      "src/app/api/cron/incident-watch/**",
      "src/app/api/email/**",
      "src/app/admin/email/**",
      "scripts/ops/email-dry-run.mjs",
      ".github/workflows/email-dry-run.yml",
    ],
    failure_modes: [
      "Sends nobody (all-or-nothing lint).",
      "Sends twice (dedupe keyed on template version).",
      "A test account's email looks like a customer's, so the owner cannot tell a test from a real send (2026-12-08).",
      "Two accounts that are one person (same inbox, same Sleeper user) each get a copy.",
      "Needs Isaiah to act to go out.",
      "A preview, with its Hold button, misses Isaiah's own inbox (previewRecipients always includes it, no env var; 2026-12-05).",
      "Bounces, clicks and replies are not reported, so nobody knows who stopped reading or what readers want changed.",
    ],
    journeys: [
      {
        id: "delivery-zero-taps",
        story: "Tuesday 7 AM CT arrives with no action from Isaiah.",
        passes_when: "Every eligible person gets exactly one brief, and a ledger records each send.",
        status: "partial",
        test: "evals/send-claim.test.ts",
        gap: "Send claim and lint tiers are tested; the stored per-week send decision and send ledger are not built yet (email rebuild plan, due Dec 7 and Dec 11).",
      },
      {
        id: "delivery-test-vs-real",
        story: "Tuesday 7 AM CT: Isaiah has several accounts on his own Sleeper name, plus team test accounts.",
        passes_when: "Isaiah gets one copy across all his accounts and test accounts get none; a second account on the same inbox and Sleeper user gets no copy; two inboxes on one customer's Sleeper name both get theirs; a preview or welcome to a test account starts [Test].",
        status: "live",
        test: "evals/email-audience.test.ts",
      },
      {
        id: "delivery-feedback-loop",
        story: "A reader's brief bounces, another clicks a trade item, a third replies with a complaint.",
        passes_when: "Each bounce, click and reply is recorded against that reader and that week's send, and shows on /admin/email.",
        status: "missing",
        gap: "No bounce, click or reply tracking exists today; replies land in the shared inbox only.",
      },
    ],
  },
  {
    id: "home",
    name: "/home",
    purpose: "Show a manager with many leagues, in one screen, which decision to make first and where, and characterize each of their teams at a glance.",
    parent: "win-the-decision",
    serves_parent_by: "Multi-league managers are the target customer; this is their front door.",
    owner: "product-steward",
    paths: ["src/app/home/**", "src/components/home/**", "src/lib/home/**"],
    failure_modes: [
      "Floating pills cover the first decision on a phone.",
      "Reads 'Week 12 ahead' on Sunday night.",
      "Disagrees with the email it was linked from.",
    ],
    journeys: [
      {
        id: "home-first-decision",
        story: "Isaiah taps an email link on his phone and lands on /home.",
        passes_when: "At 390px the first decision is fully visible, uncovered, and its button opens the named league.",
        status: "partial",
        test: "evals/decision-home.test.tsx",
        gap: "Rendered as HTML only. No browser at 390px checks layout, overlap, or tap targets.",
      },
    ],
  },
  {
    id: "league-page",
    name: "League page",
    purpose: "Characterize one team, place it against its league and give its moves, with the reasoning one tap away. Show engaging charts, strengths and weaknesses, opponent analysis, and guide the owner on which move types fit their team's strategic options over the long run.",
    parent: "win-the-decision",
    serves_parent_by: "This is where a manager checks the why behind a call before acting on it.",
    owner: "product-steward",
    paths: ["src/app/leagues/**", "src/components/league/**"],
    failure_modes: [
      "Raw engine terms on the default view.",
      "Says 'nothing to trade' with no move while /home has one.",
      "A dynasty-only read (a rookie's dynasty trade value, future capital, a multi-year plan) on a redraft or best ball page.",
    ],
    journeys: [
      {
        id: "league-page-first-move",
        story: "A league-mate taps a league link from the email on a phone, signed out.",
        passes_when: "No sideways scroll, no error text, the lead decision is not covered by floating pills, and it names a move or a hold.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "Runs nightly on production and on every PR preview once the Vercel bypass secret is set. Issue #298 (a league page leading with 'Nothing to trade this week.' while /home names a move) is fixed by the shared week build (week-decisions.ts), so the journey now fails on it outright.",
      },
      {
        id: "league-page-same-call",
        story: "After the deadline, Isaiah opens a league that /home flagged for a lineup fix.",
        passes_when: "The league page leads with the same lineup fix.",
        status: "partial",
        test: "evals/league-page-parity.test.ts",
        gap: "Offline on the real-league snapshot (evals/league-page-parity.test.ts): every league's page moves match /home's and lead before the call (#395). Signed-in browser journey `league-page-matches-home` in scripts/journeys/run.cjs checks the same against production nightly; previews run signed out.",
      },
      {
        id: "league-page-format-respected",
        story: "A redraft or best ball manager opens their league page and reads a rookie's card.",
        passes_when: "No dynasty trade value prints there; dynasty and keeper rookies keep the block (#596).",
        status: "live",
        test: "evals/rookie-value-format.test.tsx",
      },
      {
        id: "league-page-one-build-name",
        story: "Isaiah reads the brief's line for Europa (\"Prime, WR-led, stars, light at RB\"), then opens the Europa league page.",
        passes_when: "The Team identity card's build and headline use that same line, name no archetype, and print no shape-match percent.",
        status: "live",
        test: "evals/team-identity-build-name.test.ts",
      },
    ],
  },
  {
    id: "coach",
    name: "Coach chat",
    purpose:
      "Let a manager argue with the call: Coach explains and debates the engine's decision with the three analysts, and answers what-ifs through the engine, never by re-deciding on its own.",
    parent: "win-the-decision",
    serves_parent_by: "Debate builds the trust that makes a manager act on the call.",
    owner: "coach-quality",
    paths: [
      "src/app/api/coach/**",
      "src/lib/coach/**",
      "src/components/league/coach-chat.tsx",
      "src/components/league/ask-coach-button.tsx",
    ],
    failure_modes: [
      "Names a different move than the email or the board.",
      "Changes its answer between turns.",
      "Recommends a trade after the deadline.",
      "The input box cannot be used on a phone.",
    ],
    journeys: [
      {
        id: "coach-mobile-ask",
        story: "Isaiah opens Coach on his phone, types a question, edits it, and sends.",
        passes_when: "At 390px the input is visible above the keyboard, editable, and sends; the answer renders.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "Signed-in journey `coach-knows-home-move` types and sends at 390px nightly on production (box visible, uncovered, 16px+, typing lands, answer within 30 s). The on-screen keyboard is not simulated.",
      },
      {
        id: "coach-matches-engine",
        story: "Isaiah asks Coach 'who should I drop for the TE add?' in 12 Man.",
        passes_when: "Coach's answer names the engine's add and drop, and a post-answer check flags any contradiction.",
        status: "partial",
        test: "evals/coach-league-identity.test.ts",
        gap: "Ownership contradictions are checked after the answer; move contradictions (drop, add, trade, deadline) are not.",
      },
      {
        id: "coach-connection-drops",
        story: "Isaiah sends Coach a trade question and the connection drops before the answer comes back (Dec 11, Dynasty Disasters: a red \"Failed to fetch\" and no reply).",
        passes_when: "At 390px and desktop the page never shows the browser's raw error. If the server saved the reply, it appears; otherwise a plain sentence says the connection dropped and the question is back in the box.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "The journey simulates the dropped connection in the browser (no model call); evals/fetch-error.test.ts locks the server time budget and every client fetch error. Why a given connection dropped is not visible without Vercel logs; slow turns now log [coach:slow].",
      },
      {
        id: "coach-knows-home-move",
        story: "On a phone, Isaiah asks Coach what lineup change to make in the league /home flagged.",
        passes_when: "Coach names the same start and sit /home shows, and never says lineup data is not in its context.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "Fixed by #392 (Dec 4: Coach opens with LeQuint Allen Jr. over Tank Bigsby). The real Coach answer is checked nightly on production only; every deployment stubs the answer, so no deployment spends model budget (Dec 15: one real question per deployment spent the whole $30 daily cap by 10 AM CT).",
      },
      {
        id: "coach-budget-paused",
        story: "Isaiah asks Coach a question after the day's model budget ran out (Dec 15: the route answered the raw code \"budget_exceeded\").",
        passes_when: "At 390px and desktop the page says Coach is paused and the time it reopens, never a code, and the question is back in the box.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "The journey stubs the 503 in the browser (no model call); evals/budget-paused.test.ts locks that every LLM route answers through budgetPausedBody and that the cap opens one incident instead of emailing the owner.",
      },
    ],
  },

  // -------------------------------------------------------------- business
  {
    id: "marketing-site",
    name: "Marketing site",
    purpose: "Show a visitor, with true examples, what they will get, and get them to connect a league.",
    parent: "grow",
    serves_parent_by: "Every ad, creator link and search lands here first.",
    owner: "marketing-lead",
    paths: [
      "src/app/page.tsx",
      "src/components/landing/**",
      "src/app/how-it-works/**",
      "src/app/pricing/**",
      "src/app/vs-fantasypros/**",
      "src/app/changelog/**",
      "src/lib/changelog/**",
      "src/app/library/**",
      "src/app/methodology/**",
      "src/app/scoreboard/**",
      "src/app/my-league/**",
      "src/components/scout/**",
      "src/lib/scout/league-scout.ts",
      "src/lib/scout/angles.ts",
      "src/lib/landing/league-scout-copy.ts",
      "src/app/offseason/**",
      "src/lib/scout/offseason.ts",
      "src/lib/landing/offseason-copy.ts",
      "src/app/team-type/**",
      "src/lib/landing/team-type-copy.ts",
      "src/components/landing/sample-team-type.tsx",
    ],
    journeys: [
      {
        id: "site-visit-to-signup",
        story: "A visitor from a Reddit ad on a phone reads the homepage and signs up.",
        passes_when: "At 390px the claim, the sample and the signup form are reachable without horizontal scroll, and submitting records a funnel event.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "The browser journey checks layout, that the signup field is within two screens at 390px and 1280px, and that the page sends landing_view and, on a tap of the field, signup_form_start (answered in the browser, never stored); it does not submit the form (funnel events are unit-tested in evals/funnel.test.ts).",
      },
      {
        id: "signup-survives-lost-file",
        story: "A visitor on a weak phone connection opens the homepage and one of its script files drops a second in (incident #1092, 2026-12-22).",
        passes_when: "For every script file the homepage loads, dropping it once leaves the signup form on screen, with one reload at most; a file that never loads never reloads the page more than once.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "Walks the homepage at 390px only; the other pages share the same error boundaries (evals/chunk-reload.test.ts).",
      },
      {
        id: "ad-arm-lands",
        story: "A manager taps one of the three homepage message-test ads on a phone (bet 1, 2026-12-08).",
        passes_when: "At 390px and 1280px each arm's URL shows that arm's headline, the signup button sits inside the first screen, there is no horizontal scroll, and the daily report counts the visit under that arm.",
        status: "partial",
        test: "scripts/journeys/run.cjs",
        gap: "The browser journey checks the headline, the button position, scroll, and that each arm sends landing_view and signup_form_start (answered in the browser, never stored, so journeys are never counted as visits); the per-arm count is unit-tested in evals/daily-funnel.test.ts and evals/message-test.test.tsx, not read back from production.",
      },
      {
        id: "scout-ad-lands",
        story: "A manager taps the 'Scout every team' ad on a phone, types a Sleeper username, and sees every team in their league before anyone asks for an email (issue #591, 2026-12-10).",
        passes_when: "The landing asks only for a Sleeper username; the result shows every roster with yours first, the builds map, the room grid, and per opponent only angles backed by a room rank or the plan; no title-race team reads as a seller; trade moves never read as now after the deadline; the email ask comes after the read and keeps the ad's utm tags.",
        status: "partial",
        test: "evals/league-scout.test.tsx",
        gap: "Checked offline on the real-league snapshot (all 8 izzydabomb leagues) and by rendered HTML; the browser journey (scripts/journeys/run.cjs, scout-ad-lands) types a username at 390px and desktop with Facebook's in-app user agent and checks the scouting line shows within 1.5 s of the tap (#758), but does not check the room grid or angles in the browser.",
      },
      {
        id: "offseason-ad-lands",
        story: "A dynasty manager taps a 'Win your offseason' ad after their season ends, types a Sleeper username on /offseason, and lands on their league's offseason card (2026-12-14).",
        passes_when: "/offseason asks only for a username and shows a made-up sample under the form; the result opens at the offseason card for dynasty and keeper leagues past the deadline; the top rookie 1sts match projectedDraftSlots; every age-watch veteran equals the brief's offseason drops; every seller buy is backed by your room level; no line promises an email.",
        status: "partial",
        test: "evals/offseason-scout.test.tsx",
        gap: "Checked offline on the real-league snapshot and by rendered HTML and screenshots at 390px and 1280px; no browser journey walks /offseason on production yet.",
      },
      {
        id: "team-type-ad-lands",
        story: "A dynasty manager taps a 'What kind of dynasty team do you have?' ad on a phone, types a Sleeper username on /team-type, and lands on their own team's card with its build, its plan and what each means (2026-12-19).",
        passes_when: "/team-type asks only for a username, with the form inside the first screen and a labeled made-up sample under it; the page prints the nine builds and six plans from the engine; the result opens at the reader's own card, which prints the brief's build line, that build's meaning and, for dynasty and keeper leagues, the plan's meaning and job; the ad's utm tags survive; no line promises an email.",
        status: "partial",
        test: "evals/team-type.test.tsx",
        gap: "Checked offline on the real-league snapshot (all 8 izzydabomb leagues) and by rendered HTML; the browser journey (scripts/journeys/run.cjs, team-type-ad-lands) checks the headline, the form position, the tap through to the reader's card and the tags at 390px and desktop, but not the wording of each line.",
      },
      {
        id: "scout-form-before-script",
        story: "A manager on a slow phone in Facebook's or Instagram's in-app browser types a Sleeper username on a scout landing and taps before the page's script has loaded (about 2 s on Slow 4G), and still lands on their league (2026-12-20).",
        passes_when: "The scout form is a plain GET to /api/scout-go, which opens /my-league/<username> with the landing's utm tags and section, the same URL the script opens; a blank submit returns to its own landing; another site's tags and unknown sections are dropped.",
        status: "live",
        test: "evals/scout-go.test.tsx",
      },
    ],
  },
  {
    id: "signup-onboarding",
    name: "Signup and first read",
    purpose: "Get a new manager from Sleeper username to a true, specific read of their own team in under a minute, and capture enough about them to start the emails that convert them to paid.",
    parent: "grow",
    serves_parent_by: "The first read is when a visitor decides whether this is worth coming back to.",
    owner: "marketing-lead",
    paths: [
      "src/app/connect/**",
      "src/app/login/**",
      "src/app/auth/**",
      "src/app/api/auth/**",
      "src/app/api/brief-signup/**",
      "src/app/api/funnel/**",
      "src/lib/auth/**",
      "src/lib/growth/**",
      "src/lib/email/link-source.ts",
      "src/lib/email/welcome-*.ts",
      "src/app/api/cron/welcome-notice/**",
      "src/proxy.ts",
    ],
    journeys: [
      {
        id: "signed-in-skips-homepage",
        story: "Isaiah, signed in, types dynastygeneral.app and expects his own teams, not the signup page.",
        passes_when: "At 390px and 1280px a signed-in visit to / lands on /home with its utm tags, shows no signup copy, /pricing's See your teams opens /home, and signed-out visitors (ads, the homepage message test) still get the homepage.",
        status: "live",
        test: "scripts/journeys/run.cjs",
      },
      {
        id: "signup-first-read",
        story: "A new manager enters a Sleeper username on a phone.",
        passes_when: "They see their own teams characterized with real facts, and get a welcome email naming a first move or none.",
        status: "partial",
        test: "evals/welcome-brief.test.ts",
        gap: "The welcome email is tested; the signup-to-first-screen path is not walked in a browser.",
      },
      {
        id: "owner-daily-stats",
        story: "Every morning Isaiah reads one message with yesterday's signups, conversions, visits, and email opens and clicks per email type.",
        passes_when: "Paid comes from Stripe (not the signup date), opens and clicks are split by email type and print 'not tracked' rather than 0% until tracking is verified, and no test or team account is counted.",
        status: "partial",
        test: "evals/daily-funnel.test.ts",
        gap: "Counting is unit-tested; the live endpoint and the morning relay are checked only by the daily workflow posting to the 'Growth stats (daily)' issue.",
      },
    ],
  },
  {
    id: "billing",
    name: "Billing",
    purpose: "Let heavy users pay (Day Pass, Pro) and keep free users capped, never charging wrongly or locking out the weekly email. Marketing and UX seats keep analyzing and experimenting with ways to raise conversion.",
    parent: "earn",
    serves_parent_by: "This is the revenue.",
    owner: "product-steward",
    paths: [
      "src/lib/billing/**",
      "src/lib/stripe/**",
      "src/lib/consumption/**",
      "src/app/api/checkout/**",
      "src/app/api/stripe/**",
      "src/app/api/billing-portal/**",
      "src/components/billing/**",
    ],
    journeys: [
      {
        id: "billing-cap-then-pay",
        story: "A free user hits the daily Coach cap and buys a Day Pass.",
        passes_when: "The cap message names the price, checkout completes in Stripe test mode, and the cap lifts immediately.",
        status: "missing",
        gap: "Billing is off until the 2027 rookie draft; nothing tests the path.",
      },
      {
        id: "founder-pro-one-price",
        story: "A user deciding on Founder Pro sees one price everywhere and is charged exactly that.",
        passes_when: "/pricing, /account and checkout read $10 a month / $90 a year from one module; checkout refuses a Stripe price that charges anything else, a closed offer, and a 101st seat.",
        status: "partial",
        test: "evals/founder-pro-price.test.ts",
        gap: "Checked in code and on the price guard; not yet walked through Stripe test-mode checkout in a browser.",
      },
      {
        id: "stripe-webhook-delivers",
        story: "A user pays for Founder Pro and the app makes them Pro and tells Isaiah the same day, even if Stripe's webhook failed.",
        passes_when: "Our Stripe endpoint is the www URL with no redirect or auth gate in front of it; the hourly watch repairs a drifted endpoint, resends undelivered events, writes any paid subscription the webhook missed, and opens an incident if it is still unhealthy.",
        status: "partial",
        test: "evals/stripe-webhook-health.test.ts",
        gap: "Rules and repair checked in code; the live state is read by the hourly incident watch, not by a browser journey.",
      },
    ],
  },
];

export function pillarById(id: string): Pillar | undefined {
  return PILLARS.find((p) => p.id === id);
}

/** The chain from a pillar up to the mission, nearest first. */
export function ancestry(id: PillarId): Pillar[] {
  const out: Pillar[] = [];
  let cur = pillarById(id);
  while (cur) {
    out.push(cur);
    cur = cur.parent ? pillarById(cur.parent) : undefined;
  }
  return out;
}

function globToRegex(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") {
      re += "[^/]*";
    } else if (".+?^${}()|[]\\".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

/** Every pillar whose paths cover this repo-relative file. */
export function pillarsForFile(file: string): Pillar[] {
  return PILLARS.filter((p) => (p.paths ?? []).some((g) => globToRegex(g).test(file)));
}
