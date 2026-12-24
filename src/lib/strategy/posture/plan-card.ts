/**
 * One team's plan, written once (Isaiah, 2026-12-05): the words the weekly
 * brief and the league page print for a plan. Both surfaces render this
 * object, so the definition, the ranks, the verdict line, the stat line and
 * the move or hold cannot differ between the email and the page.
 *
 * Every number is read from PlanRead (plan-read.ts), the odds through
 * formatOdds / titleRace, and the verdict word from planVerdict (plan.ts,
 * which documents the rules).
 */

import { planSells, sellFor, type PlanRead } from "./plan-read";
import { isBuildPlan, ordinal, pickRankWords, planDefinition, planJob, planJobFor, planJobLine, planLineupNoteFor, planMeansFor, planName, planVerdict, seasonSetLine, type PlanVerdict } from "./plan";
import { formatOdds } from "@/lib/strategy/verdict/format-odds";
import { slotBasisWords, slotLabel } from "@/lib/players/future-picks";
import { endSentence } from "@/lib/voice/end-sentence";
import { isContending, titleRace } from "@/lib/strategy/verdict/title-race";
import { countNoun, joinList, pluralize } from "@/lib/voice/count-noun";

/** What the week's league state says about trading, read from the contend-or-sell verdict and the schedule. */
export interface PlanClock {
  tradesClosed: boolean;
  /** Last week trades were allowed ("trades closed after week 12"), when the deadline passed. */
  deadlineWeek: number | null;
  /** "Mon Jan 4": when trades reopen, or null when the schedule is unknown. */
  reopenLabel: string | null;
  /** First fantasy playoff week, for "Playoffs start week 15". */
  playoffWeekStart: number | null;
  /** League name, printed inside the hold sentence so two leagues never print the same sentence (the brief's repeat lint). Null on the league page. */
  leagueName?: string | null;
  /**
   * The week ahead is a fantasy playoff bracket: season odds are not shown
   * anywhere (the brief's footer cites the simulator only when a simulated
   * number prints), so the plan prints none either.
   */
  inBracket?: boolean;
  /** A team still in the title race: its path (playoffPath(...).line), printed in the hold in place of "Playoffs start". */
  pathLine?: string | null;
  /** This week's game has started (`hasStarted`): the lineup is no longer the week's lever (#979). */
  gameStarted?: boolean;
  /** The league's trade rules did not load this week, so whether trades are open is unknown: the move says so. */
  noRead?: boolean;
  /**
   * No contend-or-sell verdict this week (it stands down in the fantasy playoffs, or declined), so no
   * sale was priced. With trades open the hold says so instead of claiming no sale clears the bar.
   */
  noSaleRead?: boolean;
  /** Playoff weeks: this team is out of the title race (eliminated or in a consolation game), so its picks are the stake. */
  outOfRace?: boolean;
  /**
   * Playoff weeks: a team still alive with no game this week (a bye, with its next game) or a champion whose season is
   * over. Neither has a lineup or a bracket game to call "this week's test" (#717; #676 was the eliminated case).
   */
  noGame?: { kind: "bye"; next: { round: number; week: number; final: boolean } | null } | { kind: "champion" } | null;
  /** The league's playoff chance now (0..1), null when the simulator declined. */
  playoffPct: number | null;
  /** A trade this week's card or call names: a sale the user can make now. */
  sale: { player: string; buyer: string } | null;
  /** When trades lock (the safe trade-by: the deadline week's last game day at noon CT), while they are open; `passed` once that time is behind the render (tradeByAt). */
  tradeBy?: { label: string; iso: string; passed?: boolean } | null;
  /** The next weekly brief ("Tue Dec 15"), the plan's next check. */
  nextBrief?: { label: string; iso: string } | null;
  /** This week's waiver claim in this league (the add's name), so a hold never reads as "nothing to do" beside it (OR16). */
  claim?: string | null;
}

export interface PlanCard {
  name: string;
  /** Patient build, window 2028 */
  chip: string;
  /** Patient build means bottom half in roster value, top half in future picks. */
  means: string;
  /** "You are 12th of 12 in roster value and 1st in picks." */
  ranks: string;
  /** Definition and ranks as ONE sentence (the email: two leagues on one plan never repeat a sentence). */
  definitionLine: string;
  /** "Tank does not mean losing on purpose. Keep playing your best lineup every week." */
  lineupNote: string;
  /** What the plan asks of this team now: the plan's job, or build or sell once the season is decided (planJobFor, #258). */
  job: string;
  /** The job as printed: "The job: ...", or the job's own sentence when the season is decided. */
  jobLine: string;
  verdict: PlanVerdict | null;
  verdictLine: string | null;
  statLine: string;
  /** "Hold: ..." or "Move: ..." */
  move: { kind: "hold" | "move"; text: string };
  /** "root for A, B to lose. You hold their 2027 1sts." */
  rootLine: string | null;
  /** "By current standings, your 2027 1st projects 1.01 (your own, 0-12)." Printed after the hold while trades are closed (pickSlotsLine). */
  pickSlots: string | null;
}

const list = (xs: string[]): string => joinList(xs);
const plural = countNoun;
const person = (p: { name: string; age: number | null }) => (p.age != null ? `${p.name} (${p.age})` : p.name);
const nth = (n: number, total: number) => `${ordinal(n)} of ${total}`;

export function ranksLine(p: PlanRead): string {
  const v = p.valueRank != null ? `${nth(p.valueRank, p.totalTeams)} in roster value` : "unranked in roster value";
  const f = p.futureRank != null ? `${pickRankWords(p.futureRank, p.futureRankLast, p.totalTeams)} in picks` : "unranked in picks";
  return `You are ${v} and ${f}.`;
}

/**
 * "By current standings, your 2027 1sts project 1.01 (your own, 0-12) and
 * 1.04 (from Mud Crabs, 3-9)." Null when the team holds none of the next
 * draft's 1sts or no game has been played. Labelled as a projection: the
 * slots come from `projectedDraftSlots`, never the league's real draft order.
 */
export function pickSlotsLine(p: PlanRead, leagueName?: string | null): string | null {
  const picks = p.nextFirsts;
  if (picks.length === 0) return null;
  const where = leagueName ? ` in ${leagueName.trim()}` : "";
  const shown = picks.slice(0, 3).map((x) => `${slotLabel(x.slot)} (${x.from ? `from ${x.from}` : "your own"}, ${x.standing})`);
  const more = picks.length > 3 ? ` and ${picks.length - 3} more` : "";
  const items = picks.length > 3 ? `${shown.join(", ")}${more}` : list(shown);
  const basis = slotBasisWords(p.slotBasis ?? "record");
  return `${basis[0].toUpperCase()}${basis.slice(1)}${where}, your ${picks[0].season} 1st${picks.length === 1 ? " projects" : "s project"} ${items}.`;
}

export function buildPlanCard(source: PlanRead, clock: PlanClock): PlanCard {
  // In a bracket week no simulated number prints, so the title picture is dropped from the read.
  const p: PlanRead = clock.inBracket ? { ...source, title: null } : source;
  const category = p.category;
  const build = isBuildPlan(category);
  const share = p.title ? titleRace(p.title.pct, p.title.rival?.pct ?? 0) : null;
  const verdict = planVerdict({
    category,
    tradesClosed: clock.tradesClosed,
    // The raw chance: a 49% team is not ahead of plan because 49% prints as 50% (design-qa #438).
    playoffPct: clock.playoffPct != null && !clock.inBracket ? clock.playoffPct : null,
    titleRace: p.title?.rival ? share : p.title ? "lead" : null,
    contending: p.title ? isContending(p.title.pct, p.totalTeams) : null,
    leaks: p.leaks.length,
    outOfRace: !!clock.outOfRace,
  });

  // Verdict line: the one fact that earns the verdict word.
  const inLeague = clock.leagueName ? ` in ${clock.leagueName.trim()}` : "";
  let verdictLine: string | null = null;
  if (verdict) {
    switch (verdict.kind) {
      case "waiting":
        // Trades are the plan's moves, but the week can still hold a claim (OR16: never "nothing to do" beside an add).
        verdictLine = clock.claim
          ? `No trade to make${inLeague} until trades reopen. This week's move is the claim: add ${clock.claim}.`
          : `No trade to make${inLeague} until trades reopen, when ${category === "teardown" ? "selling for picks" : "collecting picks"} starts.`;
        break;
      case "leak": {
        const lead = p.mostFirsts ? "The most future 1sts in the league" : plural(p.firsts, "future 1st");
        // The leak's cost is its slot (#845): the next draft's own 1st names where it projects, on the league's basis.
        const own = p.ownNextFirst;
        const slotOf = (season: string) =>
          own?.slot && own.season === season ? `, the projected ${slotLabel(own.slot)} ${slotBasisWords(p.slotBasis ?? "record")}` : "";
        // One leak ends on the holder as its own sentence: a manager label carries parentheses, so "(X (handle) has it)" nests.
        const one = p.leaks.length === 1 ? p.leaks[0] : null;
        const gone = p.leaks.map((l) => `your own ${l.season} 1st${slotOf(l.season)} (${l.holder} has it)`);
        verdictLine = one
          ? `${lead}, but not your own ${one.season} 1st${slotOf(one.season)}. ${endSentence(`${one.holder} has it`)}`
          : `${lead}, but not ${gone.length > 2 ? `${list(gone.slice(0, 2))} or ${gone.length - 2} more` : gone.join(" or ")}.`;
        break;
      }
      case "ahead":
        verdictLine = build
          ? `${p.windowYear ? `A ${p.windowYear} roster` : "A roster built for later"} that is ${p.record.wins}-${p.record.losses}${p.record.ties ? `-${p.record.ties}` : ""} and ${formatOdds(clock.playoffPct ?? 0)} to make the playoffs.`
          : `The title favorite at ${formatOdds(p.title?.pct ?? 0)}${p.title?.rival ? `, ahead of ${p.title.rival.manager} (${formatOdds(p.title.rival.pct)})` : ""}.`;
        break;
      case "behind":
        // Out of the title race: the same fact the week table prints ("Out of the playoffs. Next season starts now."), never a bracket line (#676).
        verdictLine = clock.outOfRace
          ? `Built to win, but out of the title race${inLeague}: next season starts now.`
          : `Built to win, but ${formatOdds(p.title?.pct ?? 0)} for the title is under an average team's 1 in ${p.totalTeams}.`;
        break;
      case "on_plan":
        verdictLine = build
          ? // Every team starts with its own 1sts, so "in place" is said only of a team that holds more (#1131).
            p.heldFirsts.length === 0
            ? `You hold your own picks and no extra 1sts: ${plural(p.firsts, "future 1st")}${p.firstsThrough ? ` through ${p.firstsThrough}` : ""}.`
            : `The picks are in place: ${plural(p.firsts, "future 1st")}${p.firstsThrough ? ` through ${p.firstsThrough}` : ""}.`
          : clock.noGame?.kind === "champion"
            ? `Built to win, and won the title${inLeague}.`
            : clock.noGame?.kind === "bye"
              ? // The hold's path line names the next game ("first-round bye (round 2 is week 16)"); without one, the verdict does.
                `Built to win: no game this week${inLeague}${clock.noGame.next && !clock.pathLine ? `; your ${clock.noGame.next.final ? "title game" : `round ${clock.noGame.next.round} game`} is week ${clock.noGame.next.week}` : ""}, so no lineup to set.`
              : clock.inBracket && !clock.outOfRace
            ? `Built to win: the bracket${clock.leagueName ? ` in ${clock.leagueName.trim()}` : ""} is this week's test.`
            : share === "level" && p.title?.rival
              ? // Odds that print the same are a tie, never "2nd best" or "not yet the favorite" (#531).
                `Built to win, tied for the best title chance: ${formatOdds(p.title.pct)}, level with ${p.title.rival.manager}.`
              : `Built to win, not yet the favorite: ${formatOdds(p.title?.pct ?? 0)} for the title${p.title ? `, ${p.title.tied ? "tied for " : ""}${ordinal(p.title.rank)} best` : ""}${p.title?.rival ? ` (${p.title.rival.manager} ${formatOdds(p.title.rival.pct)})` : ""}.`;
        break;
    }
  }

  // Stat line: the numbers behind it.
  const stat: string[] = [];
  // The verdict line already counts the 1sts for a leak and a build on plan: the stat line keeps only the rank (design-qa #438).
  const firstsSaid = verdict?.kind === "leak" || (verdict?.kind === "on_plan" && build);
  if (!firstsSaid) {
    stat.push(`${plural(p.firsts, "future 1st")}${p.mostFirsts ? `, the most of ${p.totalTeams}` : p.futureRank != null ? ` (${pickRankWords(p.futureRank, p.futureRankLast, p.totalTeams, { of: true })} in picks)` : ""}.`);
  } else if (!p.mostFirsts && p.futureRank != null) {
    stat.push(`${pickRankWords(p.futureRank, p.futureRankLast, p.totalTeams, { of: true }).replace(/^./, (c) => c.toUpperCase())} in future picks.`);
  }
  if (build && p.heldFirsts.length > 0) {
    // Under max points a loss moves nothing; a lower-scoring roster does (#786 design-qa).
    const helps = p.slotBasis === "max_points" ? ["its low scoring helps you", "their low scoring helps you"] : ["its losses help you", "their losses help you"];
    stat.push(p.heldFirsts.length === 1 ? `One comes from another team, so ${helps[0]}.` : `${p.heldFirsts.length} come from other teams, so ${helps[1]}.`);
  }
  if (category === "rebuilder" && p.keep.length) stat.push(`Young core: ${list(p.keep.map(person))}.`);
  // The room is trade capital; the sell list below is past-peak players from any room, so never "that is what you sell" ahead of an RB (QA 2026-12-15, Europa).
  if (build && category !== "rebuilder" && p.strongest) stat.push(`Your ${p.strongest.position} room is ${ordinal(p.strongest.rank)} in the league, your best trade capital.`);
  if (!build && p.weakest) stat.push(`Weakest room: ${p.weakest.position}, ${nth(p.weakest.rank, p.weakest.total)}.`);

  // Move or hold.
  let move: PlanCard["move"];
  let pickSlots: string | null = null;
  const sells = planSells(p);
  // Printed only with trades closed (below), so a team built to win sells after its season, never during it.
  const sellTail = sells.length ? ` ${build || clock.outOfRace ? "Then" : "After the season,"} sell ${list(sells.map(person))}${sellFor(p.pickFloor)}.` : "";
  const lg = clock.leagueName ? `in ${clock.leagueName.trim()}, ` : "";
  if (clock.noRead) {
    move = { kind: "hold", text: `Hold: ${lg}Sleeper settings did not load this week, so trades could not be checked.` };
  } else if (clock.sale && !clock.tradesClosed && !clock.tradeBy?.passed) {
    move = { kind: "move", text: `Move: sell ${clock.sale.player} to ${clock.sale.buyer}. The offer is in this week's moves.` };
  } else if (clock.tradesClosed) {
    const closed = clock.deadlineWeek != null ? `${lg}trades closed after week ${clock.deadlineWeek}` : `${lg}trades are closed`;
    // One sentence, so a second league past the same deadline never repeats this one word for word.
    // Sleeper does not document the reopen moment (after the league's last game), so the date is "about" (tradeReopens).
    // OR7: deadline week and reopen date, no restated reason (design-qa #598).
    const reopen = clock.reopenLabel ? ` and reopen about ${clock.reopenLabel}` : "";
    // A team out of the title race has no lineup lever left this season; its picks are the stake (pick-slot line below).
    // No game this week (a bye, or the title already won): no lineup lever either (#717).
    const lever = !build && !clock.outOfRace && !clock.noGame && !clock.gameStarted ? ` This week's lever is the lineup.${clock.playoffWeekStart && !clock.inBracket ? ` Playoffs start week ${clock.playoffWeekStart}.` : ""}` : "";
    // Trades closed: the picks are the plan's stake until they reopen, so name where they land (#258 AC 3).
    // A contender's own late 1st is not the story; a build, a team out of the race, or a team holding another team's 1st is.
    const picksMatter = build || p.nextFirsts.some((x) => x.from) || (clock.playoffPct != null && clock.playoffPct < 0.02) || !!clock.outOfRace;
    pickSlots = picksMatter ? pickSlotsLine(p, clock.leagueName) : null;
    move = { kind: "hold", text: `Hold: ${closed}${reopen}.${lever}${sellTail}` };
  } else if (clock.tradeBy?.passed) {
    // The safe trade-by is behind us while Sleeper's week still reads the deadline week (#623): past tense, no "next check".
    move = { kind: "hold", text: `Hold: ${lg}the safe time to trade, ${clock.tradeBy.label}, has passed, so this season's trade checks are done${clock.reopenLabel ? `; trades reopen about ${clock.reopenLabel}` : ""}.` };
  } else if (clock.noSaleRead) {
    // Trades open but nothing was priced (a league with no deadline, in the playoffs): never "no sale clears the bar".
    const why = clock.inBracket ? ", because sale reads pause during the fantasy playoffs" : "";
    move = { kind: "hold", text: `Hold: ${lg}trades are open, but no sale was priced this week${why}. The next check is ${clock.nextBrief ? `the brief on ${clock.nextBrief.label}` : "the next brief"}.` };
  } else if (clock.tradeBy && clock.nextBrief && Date.parse(clock.tradeBy.iso) < Date.parse(clock.nextBrief.iso)) {
    // Trades lock before the next brief, so that brief is no check at all (design-qa #438: Dynasty Disasters closes Thu Dec 10, the next brief is Tue Dec 15).
    move = { kind: "hold", text: `Hold: ${lg}no sale clears the bar, and trades close ${clock.tradeBy.label}, before the next brief, so this is the season's last trade check.` };
  } else {
    move = { kind: "hold", text: `Hold: ${lg}no sale clears the bar this week, and the next check is ${clock.nextBrief ? `the brief on ${clock.nextBrief.label}` : "the next brief"}.` };
  }

  // A bracket team's hold names its path: seed or bye, opponent, game and title chances (#644).
  if (clock.pathLine && move.kind === "hold") {
    const lever = " This week's lever is the lineup.";
    const had = move.text.includes(lever);
    move = { ...move, text: `${move.text.replace(lever, "")} Your path: ${clock.pathLine}${had ? lever : ""}` };
  }

  // Rooting for a loss only moves a pick in a league that drafts by record (#786 design-qa: off under max points).
  const rootLine = p.rootAgainst.length && p.slotBasis !== "max_points"
    ? `This week: root for ${list(p.rootAgainst)} to lose. You hold their ${p.heldFirsts.find((h) => p.rootAgainst.includes(h.from))?.season ?? ""} ${pluralize(p.rootAgainst.length, "1st")}.`
    : null;

  // Out of the title race (bracket elimination, or under 2% to make the playoffs): one flag for every surface (#258).
  const outNow = !!clock.outOfRace || !!source.outOfRace;
  return {
    name: planName(category),
    chip: p.windowYear ? `${planName(category)} · window ${p.windowYear}` : planName(category),
    means: planMeansFor({ category, season_reason: p.seasonReason, season_decided: p.seasonDecided, picks_level: p.picksLevel, future_capital: { rank_total: p.totalTeams } }),
    ranks: ranksLine(p),
    // A plan the season moved prints why the season decides it, never the ranks definition its ranks contradict (#615).
    definitionLine: p.seasonReason
      ? `${seasonSetLine(category, p.seasonReason, p.seasonDecided)}; ${ranksLine(p).replace(/^You are /, "you are ").replace(/\.$/, "")}.`
      : `${planName(category)} means ${planDefinition(category, { totalTeams: p.totalTeams, picksLevel: p.picksLevel })}, and ${ranksLine(p).replace(/^You are /, "you are ").replace(/\.$/, "")}.`,
    lineupNote: planLineupNoteFor(category, { outOfRace: outNow }),
    job: planJobFor(category, { outOfRace: outNow, tradesClosed: clock.tradesClosed, reopenLabel: clock.reopenLabel }),
    jobLine: planJobLine(category, { outOfRace: outNow, tradesClosed: clock.tradesClosed, reopenLabel: clock.reopenLabel }),
    verdict,
    verdictLine,
    statLine: stat.join(" "),
    move,
    rootLine,
    pickSlots,
  };
}

/** The "All six plans" line: "Tank: bottom third in both roster value and future picks (or bottom 3 in value). Collect picks and young players." */
export function planLine(category: Parameters<typeof planName>[0], opts: { totalTeams?: number | null } = {}): string {
  return `${planName(category)}: ${planDefinition(category, opts)}. ${planJob(category)}`;
}

/** How many other leagues one sentence can name before the footer counts by plan instead. */
export const OTHER_PLANS_INLINE_MAX = 6;

export interface OtherPlansRead {
  /** The one footer sentence: names for a few leagues, counts by plan for many. */
  line: string;
  /** Past the inline max: one entry per plan (counts line order), league names under it for a list. */
  groups: Array<{ plan: string; leagues: string[] }>;
}

/**
 * "Your other plans" for a manager with several leagues (issue #572). Up to
 * `OTHER_PLANS_INLINE_MAX` other leagues: "A (Win-now push), B (Contender)".
 * Past it: counts by plan through `planName` (plan first, then the count,
 * never "7 Plan name"), the names go in `groups` for a list under the line. League
 * names are joined with commas only (they may contain "and"). Null when there
 * are no other plan leagues. The brief's map reads the same counts through
 * `plansHeadline`.
 */
export function otherPlansRead(others: Array<{ leagueName: string; planName: string }>): OtherPlansRead | null {
  if (others.length === 0) return null;
  const byPlan = new Map<string, string[]>();
  for (const o of others) byPlan.set(o.planName, [...(byPlan.get(o.planName) ?? []), o.leagueName]);
  const groups = [...byPlan]
    .map(([plan, leagues]) => ({ plan, leagues }))
    .sort((a, b) => b.leagues.length - a.leagues.length);
  // Counting by plan only earns its place when it is shorter than the names; up to the inline max the named line is
  // about as short and says which league is which (Isaiah's 4 other leagues read by name).
  if (others.length <= OTHER_PLANS_INLINE_MAX) {
    // One plan in brackets per league: a shared bracket ("12 Man., Dynasty Disasters (Patient build)") read as if the
    // first league had no plan (design-qa on #668).
    const parts = others.map((o) => `${o.leagueName} (${o.planName})`);
    return { line: `Your other plans: ${parts.join(", ")}.`, groups: [] };
  }
  const counts = groups.map((g) => `${g.plan} ${g.leagues.length}`).join(", ");
  return { line: `Your other plans, ${others.length} leagues: ${counts}.`, groups };
}
