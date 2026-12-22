/**
 * This week's lineup call for Coach: the SAME read /home's lineup card and the
 * Sunday Game Day email print (loadLineupPanel -> LeagueLineup -> rowLine /
 * lineupMoves / actionVerb in email/game-day/panel.ts). Coach cites it; it
 * never re-derives a start/sit.
 *
 * Bug class: 2026-12-04 launch gate (Dynasty Disasters, 390px). /home said
 * "Fix": start LeQuint Allen over Tank Bigsby. Opened from that button, Coach
 * said the matchup tab was "not in my context", sent the user to Sleeper, and
 * listed Jayden Higgins (IR) among the starters.
 */
import { loadLineupPanel } from "@/lib/email/game-day/load";
import type { LeagueLineup } from "@/lib/email/game-day/lineup";
import { ctWhen } from "@/lib/email/game-day/lineup";
import { actionVerb, blindSpotLine, closeCallShort, closeCallWhy, ifOutClause, isCoinFlip, lineupMoves, pendingChecks, projectionSwapReason, rowLine, slotName } from "@/lib/email/game-day/panel";
import { expectedPts } from "@/lib/email/game-day/lineup";
import { bareSurname } from "@/lib/players/short-name";
import { rankPhrase, type DefenseRead } from "@/lib/email/game-day/matchup";

export interface CoachLineupCall {
  week: number;
  /** "Fix" (a change to make), "Check" (a game-time call to watch), "Open" (nothing to change). The /home button verb. */
  verb: "Fix" | "Check" | "Open";
  /** The exact line /home prints beside the league's lineup button. */
  verdict: string;
  /** Every named move, in order ("start X over Y at FLEX"). Empty when nothing changes. */
  moves: string[];
  /** When the first move locks (CT), or null. */
  locks: string | null;
  /**
   * Each starter waiting on inactives with his full if-out move ("if Calvin Ridley is ruled out by Sun 11:30 AM
   * CT, start Brian Thomas Jr."). The /home row may shorten a check to its name and clock to fit; Coach keeps the
   * action (design-qa round 3 on #939). Empty when nobody waits.
   */
  if_out: string[];
  /**
   * The starting lineup as read now, slot by slot (null name = empty slot).
   * `injury_status` is Sleeper's tag (Out, IR, Doubtful, Questionable) and
   * `cannot_play` names a non-injury reason (not on an active NFL roster), so
   * Coach never reads an IR starter as healthy (Tank Bigsby, 2026-12-04).
   */
  starters: Array<{ slot: string; name: string | null; injury_status: string | null; cannot_play: string | null }>;
  /**
   * Everyone else on the active roster: the bench. A name here is NOT
   * starting. `ppg` is his points a game FOR THIS ROSTER: league scoring,
   * over the `ppg_games` weeks he scored on this roster (a zero week is
   * skipped), the rate the start/sit reads (`seasonPpg`). It is not the
   * inflection card's season average, which counts every NFL game he played
   * this season, on any team (2026-12-15: Malachi Fields 4.4 here, 7.4 on
   * his card). `PPG_BASIS` is the sentence Coach cites. `vs` is the engine's
   * read against the weakest unlocked starter he fits (`clears` true only
   * when the gap reaches the swap bar, which is when `moves` names him).
   */
  bench: Array<{ name: string; injury_status: string | null; cannot_play: string | null; ppg: number | null; ppg_games: number; recent_ppg: number | null; recent_games: number; vs: { slot: string; starter: string; starter_ppg: number | null; starter_ppg_games: number; clears: boolean } | null }>;
  /** What `ppg` and `starter_ppg` count, in one sentence (PPG_BASIS). */
  ppg_basis: string;
  /**
   * Start/sits the engine compared and held (closeCallsFor), the same calls the Game Day email prints under
   * "Close calls". `line` is the /home sentence, `why` the email's reason; the numbers are the ones compared.
   * A close call is the user's call, never a move: Coach gives both numbers and says either is defensible.
   */
  close_calls: Array<{ slot: string; bench: string; starter: string; bench_expected: number; starter_expected: number; bench_sleeper: number | null; starter_sleeper: number | null; bench_status: string | null; coin_flip: boolean; line: string; why: string; blind_spot: string | null }>;
  /**
   * The swaps behind `moves`, with the engine's own numbers: expected points (projection blend), the chance,
   * and the Sleeper projections it blended. `why` is the email's reason (projectionSwapReason). Coach explains a
   * move from these, never from Sleeper's projection alone (Isaiah 2026-12-19, Nabers over Allgeier).
   */
  swaps: Array<{ slot: string; start: string; sit: string; start_expected: number | null; sit_expected: number | null; start_sleeper: number | null; sit_sleeper: number | null; chance: number; basis: "projection" | "rate"; why: string | null; blind_spot: string | null }>;
  /**
   * Starters facing one of the three stingiest defenses at their position (league scoring, this season), the
   * same reads the Game Day email prints (#219). `allowed` is the rank phrase ("the 2nd-fewest") of points allowed
   * to his position; `alt` is the bench fit with a softer matchup when the engine named one.
   */
  matchups: Array<{ slot: string; starter: string; position: string | null; opponent: string | null; allowed: string; alt: { name: string; opponent: string | null; allowed: string | null } | null }>;
  /** The kept starter with the softest matchup (the email's "Best matchup"), or null. */
  best_matchup: { starter: string; position: string | null; opponent: string | null; allowed: string } | null;
  /** Sleeper auto-sub is on in this league (`readAutoSubPolicy`): a late Questionable starter can be swapped automatically. */
  auto_sub: boolean;
}

const defenseLine = (d: DefenseRead) => `${rankPhrase(d)} points allowed to the position in this league`;

/**
 * What a lineup points-a-game number counts. The inflection card's "Averaging
 * N PPR points a game over G games" is his whole NFL season; this one is his
 * games for this roster.
 */
export const PPG_BASIS =
  "ppg and starter_ppg are points a game in this league's scoring over the weeks he scored for this roster (ppg_games), not his season average on the inflection card, which counts every NFL game he played this season.";

export function coachLineupCall(l: LeagueLineup, week: number): CoachLineupCall {
  return {
    week,
    verb: actionVerb(l),
    verdict: rowLine(l),
    moves: lineupMoves(l),
    if_out: pendingChecks({ leagues: [l] }).map((c) => ifOutClause(c)),
    locks: l.lock ? ctWhen(l.lock, l.asOf) : null,
    starters: (l.startersAtSend ?? []).map((s) => ({ slot: s.slot, name: s.name, injury_status: s.injury ?? null, cannot_play: s.offRoster ?? null })),
    bench: (l.benchAtSend ?? []).map((b) => ({
      name: b.name,
      injury_status: b.injury,
      cannot_play: b.offRoster,
      ppg: b.ppg,
      ppg_games: b.games,
      // His last RECENT_RATE_WEEKS weeks for this roster when they differ from ppg (#1022): a season rate that no longer fits his role never stands alone.
      recent_ppg: b.recent?.ppg ?? null,
      recent_games: b.recent?.games ?? 0,
      vs: b.vs ? { slot: b.vs.slot, starter: b.vs.starter, starter_ppg: b.vs.starterPpg, starter_ppg_games: b.vs.starterGames ?? 0, clears: b.vs.clears } : null,
    })),
    ppg_basis: PPG_BASIS,
    close_calls: (l.closeCalls ?? []).map((c) => ({
      slot: slotName(c.slot),
      bench: c.bench.name,
      starter: c.starter.name,
      bench_expected: Math.round(c.benchExp * 10) / 10,
      starter_expected: Math.round(c.starterExp * 10) / 10,
      bench_sleeper: c.bench.proj != null ? Math.round(c.bench.proj * 10) / 10 : null,
      starter_sleeper: c.starter.proj != null ? Math.round(c.starter.proj * 10) / 10 : null,
      bench_status: c.bench.injury,
      coin_flip: isCoinFlip(c),
      line: closeCallShort(c, l, (n) => n),
      why: closeCallWhy(c, l),
      blind_spot: blindSpotLine(c) || null,
    })),
    swaps: l.swaps.map((s) => {
      const r1 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);
      return {
        slot: slotName(s.slot), start: s.bench.name, sit: s.starter.name,
        start_expected: r1(expectedPts(s.bench)), sit_expected: r1(expectedPts(s.starter)),
        start_sleeper: r1(s.bench.proj), sit_sleeper: r1(s.starter.proj),
        chance: Math.round(s.p_higher * 100) / 100, basis: s.basis ?? "rate",
        why: projectionSwapReason(s, s.bench.name, s.starter.name),
        // What the engine does not weigh in this pair (OR39, #861); null when nothing. Coach says it, never changes the call.
        blind_spot: blindSpotLine(s) || null,
      };
    }),
    matchups: l.matchups.map((m) => ({
      slot: slotName(m.slot), starter: m.starter.name, position: m.starter.pos, opponent: m.starter.kickoff?.opponent ?? null, allowed: defenseLine(m.def),
      alt: m.alt ? { name: m.alt.name, opponent: m.alt.kickoff?.opponent ?? null, allowed: m.altDef ? defenseLine(m.altDef) : null } : null,
    })),
    best_matchup: l.bestMatchup ? { starter: l.bestMatchup.starter.name, position: l.bestMatchup.starter.pos, opponent: l.bestMatchup.starter.kickoff?.opponent ?? null, allowed: defenseLine(l.bestMatchup.def) } : null,
    auto_sub: !!l.autoSub,
  };
}

/** Budget for the lineup read inside a Coach turn; past it Coach runs without the call (logged). */
export const COACH_LINEUP_BUDGET_MS = 8_000;

/**
 * Load this league's lineup call, best effort and time-boxed. Null when it is
 * not the regular season, the league has no lineup this week (best ball, a
 * settled playoff week), or the read failed or ran long; failures log a tag.
 */
export async function loadCoachLineupCall(args: {
  username: string;
  leagueId: string;
  season: string | null;
  week: number | null;
  seasonType: string | null;
  budgetMs?: number;
  /** The lineup clock; the real time unless a caller (the Coach eval) pins one. */
  now?: Date;
}): Promise<{ call: CoachLineupCall | null; skipped: string | null }> {
  if (!args.username || !args.season || args.week == null || args.seasonType !== "regular") {
    return { call: null, skipped: null };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.error("[coach:lineup] lineup read exceeded", args.budgetMs ?? COACH_LINEUP_BUDGET_MS, "ms; Coach runs without it");
      resolve(null);
    }, args.budgetMs ?? COACH_LINEUP_BUDGET_MS);
  });
  const work = (async () => {
    try {
      const res = await loadLineupPanel({
        username: args.username,
        season: args.season!,
        week: args.week!,
        now: args.now ?? new Date(),
        logTag: "coach:lineup",
        onlyLeagueId: args.leagueId,
      });
      if ("error" in res) {
        console.error("[coach:lineup]", res.error);
        return null;
      }
      const l = res.panel.leagues.find((x) => x.leagueId === args.leagueId);
      if (l) return { call: coachLineupCall(l, res.panel.week), skipped: null };
      return { call: null, skipped: res.panel.skipped[0]?.reason ?? null };
    } catch (err) {
      console.error("[coach:lineup]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
      return null;
    }
  })();
  try {
    return (await Promise.race([work, timeout])) ?? { call: null, skipped: null };
  } finally {
    clearTimeout(timer);
  }
}

const reEsc = (t: string) => t.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");

/** The words a reply uses to put a player in this week's lineup. */
const STARTING_RE = /\b(is starting|he'?s starting|is (?:already )?(?:in|locked into) your (?:current |starting )?lineup|already (?:has|have) him in|starting (?:at|in) (?:QB|RB|WR|TE|FLEX|SUPER_?FLEX)|is (?:one of )?your starters?|starts? for you (?:this week|today))\b/i;

/**
 * Post-model check: a sentence that names a BENCH player and puts him in
 * the lineup ("Barkley ... is starting at RB in your current lineup").
 * Matches the full name or the surname alone, sentence by sentence.
 * Bug: 2026-12-06 Isaiah, 12 Man.: Barkley sat on the bench behind Ollie
 * Gordon II; Coach said he was starting and "no changes needed".
 */
export function findLineupContradictions(reply: string, call: CoachLineupCall | null): Array<{ name: string; detail: string }> {
  if (!call) return [];
  const starters = new Set(call.starters.map((s) => s.name).filter((n): n is string => !!n));
  const surname = (n: string) => bareSurname(n, { suffix: false });
  const out: Array<{ name: string; detail: string }> = [];
  const sentences = reply.split(/(?<=[.!?])\s+|\n+/);
  for (const b of call.bench) {
    if (starters.has(b.name)) continue;
    const last = surname(b.name);
    // A surname shared with a starter cannot tell the two apart; skip it.
    if ([...starters].some((n) => surname(n) === last)) continue;
    const nameRe = new RegExp(`\\b(${reEsc(b.name)}|${reEsc(last)})\\b`);
    if (sentences.some((t) => nameRe.test(t) && STARTING_RE.test(t) && !/\bbench\b|\bnot (?:starting|in your lineup)\b/i.test(t))) {
      const v = b.vs;
      const why = v
        ? v.clears
          ? ` The engine's call is to start him over ${v.starter} at ${v.slot}.`
          : b.ppg != null && v.starter_ppg != null && b.ppg <= v.starter_ppg
            ? ` ${v.starter} stays in at ${v.slot}: he averages ${v.starter_ppg} points a game for this roster, ${surname(b.name)} ${b.ppg}.`
            : ` ${v.starter} stays in at ${v.slot}: ${surname(b.name)}'s ${b.ppg ?? "unknown"} points a game for this roster against ${surname(v.starter)}'s ${v.starter_ppg ?? "unknown"} is not a clear enough gap to swap.`
        : "";
      out.push({ name: b.name, detail: `${b.name} is on your bench in Sleeper, not in your starting lineup.${why}` });
    }
  }
  return out;
}

/**
 * With no lineup read this turn (it failed or ran past its budget), Coach
 * cannot know who is starting. A reply that says someone is starting gets
 * this line instead of a guess (2026-12-06, 12 Man.: the likeliest cause of
 * "Barkley is starting" was a read that timed out; a live re-run with the
 * read answered "Barkley is on your bench").
 */
export function unreadLineupClaim(reply: string, unread: boolean): boolean {
  if (!unread) return false;
  return reply.split(/(?<=[.!?])\s+|\n+/).some((t) => STARTING_RE.test(t) || /\blineup is (?:already )?(?:set|optimal)\b/i.test(t));
}

export const UNREAD_LINEUP_CORRECTION = "\n\nCorrection: I could not read your Sleeper lineup this turn, so I cannot say who is starting or that it is set. Open the league's lineup page for the current call.";

/**
 * Post-model matchup check (#219): a reply that calls a starter's matchup soft when the packet lists him against a
 * bottom-3 defense (or tough when he is the best matchup), or that benches a Questionable starter "in case he sits"
 * in a league that auto-subs without saying so. The route appends `detail` and logs `[coach:lineup-matchup]`.
 */
export function findMatchupContradictions(reply: string, call: CoachLineupCall | null): Array<{ name: string; detail: string }> {
  if (!call) return [];
  const out: Array<{ name: string; detail: string }> = [];
  const sentences = reply.split(/(?<=[.!?])(?<!\b(?:Jr|Sr|St|vs)\.)\s+|\n+/);
  // A name ending in "Sr." or "Jr." has no word boundary after its period, and its period ends no sentence.
  const named = (n: string) => new RegExp(`\\b(${reEsc(n)}|${reEsc(bareSurname(n, { suffix: false }))})(?!\\w)`);
  const SOFT = /\b(soft|easy|favorable|favourable|great|good|plus|juicy|smash) (?:matchup|spot|draw)\b|\bsmash spot\b/i;
  const TOUGH = /\b(tough|hard|brutal|bad|difficult|rough|ugly) (?:matchup|spot|draw)\b/i;
  // "not a great matchup" agrees with a tough read, so a negated word never counts.
  const NEGATED = /\b(?:not|isn'?t|no|hardly) (?:a |an |the )?(?:soft|easy|favorable|favourable|great|good|plus|tough|hard|brutal|bad)\b/i;
  for (const m of call.matchups) {
    if (sentences.some((t) => named(m.starter).test(t) && SOFT.test(t) && !TOUGH.test(t) && !NEGATED.test(t))) {
      out.push({ name: m.starter, detail: `${m.starter}'s matchup is a tough one: ${m.opponent ?? "his opponent"} has allowed ${m.allowed}.` });
    }
  }
  const b = call.best_matchup;
  if (b && sentences.some((t) => named(b.starter).test(t) && TOUGH.test(t) && !SOFT.test(t) && !NEGATED.test(t))) {
    out.push({ name: b.starter, detail: `${b.starter} has the best matchup in this lineup: ${b.opponent ?? "his opponent"} has allowed ${b.allowed}.` });
  }
  if (call.auto_sub && !/auto-?sub/i.test(reply)) {
    const questionable = call.starters.filter((s) => s.name && /questionable|doubtful/i.test(s.injury_status ?? ""));
    for (const q of questionable) {
      if (sentences.some((t) => named(q.name!).test(t) && /\b(bench|sit|pivot off|swap (?:him )?out)\b/i.test(t) && /\bin case\b|\bif he (?:sits|doesn'?t play|is inactive|can'?t go)\b|\bjust to be safe\b/i.test(t))) {
        out.push({ name: q.name!, detail: `Auto-subs are on here, so Sleeper can swap in a bench player if ${q.name} is ruled inactive.` });
      }
    }
  }
  return out;
}
