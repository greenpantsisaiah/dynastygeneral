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

import type { PlanRead } from "./plan-read";
import { isBuildPlan, ordinal, planDefinition, planJob, planLineupNote, planMeans, planName, planVerdict, type PlanVerdict } from "./plan";
import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";
import { isContending, titleRace } from "@/lib/strategy/verdict/title-race";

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
  /** No contend-or-sell read this week (the league failed to load a verdict): the move says so. */
  noRead?: boolean;
  /** The league's playoff chance now (0..1), null when the simulator declined. */
  playoffPct: number | null;
  /** A trade this week's card or call names: a sale the user can make now. */
  sale: { player: string; buyer: string } | null;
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
  /** "Tank does not mean losing on purpose. Your lineup is still set to win every week." */
  lineupNote: string;
  verdict: PlanVerdict | null;
  verdictLine: string | null;
  statLine: string;
  /** "Hold: ..." or "Move: ..." */
  move: { kind: "hold" | "move"; text: string };
  /** "root for A, B to lose. You hold their 2027 1sts." */
  rootLine: string | null;
}

const list = (xs: string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const person = (p: { name: string; age: number | null }) => (p.age != null ? `${p.name} (${p.age})` : p.name);
const nth = (n: number, total: number) => `${ordinal(n)} of ${total}`;

export function ranksLine(p: PlanRead): string {
  const v = p.valueRank != null ? `${nth(p.valueRank, p.totalTeams)} in roster value` : "unranked in roster value";
  const f = p.futureRank != null ? `${ordinal(p.futureRank)} in picks` : "unranked in picks";
  return `You are ${v} and ${f}.`;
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
    playoffPct: clock.playoffPct != null && !clock.inBracket ? printedPct(clock.playoffPct) : null,
    titleRace: p.title?.rival ? share : p.title ? "lead" : null,
    contending: p.title ? isContending(p.title.pct, p.totalTeams) : null,
    leaks: p.leaks.length,
  });

  // Verdict line: the one fact that earns the verdict word.
  let verdictLine: string | null = null;
  if (verdict) {
    switch (verdict.kind) {
      case "waiting":
        verdictLine = `Nothing to do yet: the first chance to ${category === "teardown" ? "sell for picks" : "collect picks"} is when trades reopen.`;
        break;
      case "leak": {
        const lead = p.mostFirsts ? "The most future 1sts in the league" : plural(p.firsts, "future 1st");
        const gone = p.leaks.map((l) => `your own ${l.season} 1st (${l.holder} has it)`);
        verdictLine = `${lead}, but not ${gone.length > 2 ? `${list(gone.slice(0, 2))} or ${gone.length - 2} more` : gone.join(" or ")}.`;
        break;
      }
      case "ahead":
        verdictLine = build
          ? `${p.windowYear ? `A ${p.windowYear} roster` : "A roster built for later"} that is ${p.record.wins}-${p.record.losses}${p.record.ties ? `-${p.record.ties}` : ""} and ${formatOdds(clock.playoffPct ?? 0)} to make the playoffs.`
          : `The title favorite at ${formatOdds(p.title?.pct ?? 0)}${p.title?.rival ? `, ahead of ${p.title.rival.manager} (${formatOdds(p.title.rival.pct)})` : ""}.`;
        break;
      case "behind":
        verdictLine = `Built to win, but ${formatOdds(p.title?.pct ?? 0)} for the title is under an average team's 1 in ${p.totalTeams}.`;
        break;
      case "on_plan":
        verdictLine = build
          ? `The picks are in place: ${plural(p.firsts, "future 1st")}${p.firstsThrough ? ` through ${p.firstsThrough}` : ""}.`
          : clock.inBracket
            ? "Built to win: the bracket is this week's test."
            : `Built to win, not yet the favorite: ${formatOdds(p.title?.pct ?? 0)} for the title${p.title ? `, ${ordinal(p.title.rank)} best` : ""}${p.title?.rival ? ` (${p.title.rival.manager} ${formatOdds(p.title.rival.pct)})` : ""}.`;
        break;
    }
  }

  // Stat line: the numbers behind it.
  const stat: string[] = [];
  const firstsClause = `${plural(p.firsts, "future 1st")}${p.mostFirsts ? `, the most of ${p.totalTeams}` : p.futureRank != null ? ` (${nth(p.futureRank, p.totalTeams)} in picks)` : ""}`;
  stat.push(`${firstsClause}.`);
  if (build && p.heldFirsts.length > 0) {
    stat.push(`${p.heldFirsts.length === 1 ? "One comes" : `${p.heldFirsts.length} come`} from other teams, so their losses help you.`);
  }
  if (category === "rebuilder" && p.keep.length) stat.push(`Young core: ${list(p.keep.map(person))}.`);
  if (build && category !== "rebuilder" && p.strongest) stat.push(`Your ${p.strongest.position} room is ${ordinal(p.strongest.rank)} in the league: that is what you sell.`);
  if (!build && p.weakest) stat.push(`Weakest room: ${p.weakest.position}, ${nth(p.weakest.rank, p.weakest.total)}.`);
  if (!build && p.firsts > 0 && category === "contender") stat.push("The plan is not spending the future.");

  // Move or hold.
  let move: PlanCard["move"];
  const sellTail = p.sell.length && category !== "rebuilder" && build ? ` Then sell ${list(p.sell.map(person))} for picks.` : "";
  const lg = clock.leagueName ? `in ${clock.leagueName.trim()}, ` : "";
  if (clock.noRead) {
    move = { kind: "hold", text: `Hold: ${lg}no trade read this week.` };
  } else if (clock.sale && !clock.tradesClosed) {
    move = { kind: "move", text: `Move: sell ${clock.sale.player} to ${clock.sale.buyer}. The offer is in this week's moves.` };
  } else if (clock.tradesClosed) {
    const closed = clock.deadlineWeek != null ? `${lg}trades closed after week ${clock.deadlineWeek}` : `${lg}trades are closed`;
    // One sentence, so a second league past the same deadline never repeats this one word for word.
    const reopen = clock.reopenLabel ? ` and reopen after ${clock.leagueName ? "the" : "your"} league's last game, ${clock.reopenLabel}` : "";
    const lever = !build ? ` This week's lever is the lineup.${clock.playoffWeekStart && !clock.inBracket ? ` Playoffs start week ${clock.playoffWeekStart}.` : ""}` : "";
    const keepAll = verdict?.kind === "ahead" && build ? " A playoff run costs nothing; keep every pick." : "";
    move = { kind: "hold", text: `Hold: ${closed}${reopen}.${lever}${keepAll}${sellTail}` };
  } else {
    move = { kind: "hold", text: `Hold: ${lg}no sale clears the bar this week. The next check is the next brief.` };
  }

  const rootLine = p.rootAgainst.length
    ? `This week: root for ${list(p.rootAgainst)} to lose. You hold their ${p.heldFirsts.find((h) => p.rootAgainst.includes(h.from))?.season ?? ""} 1st${p.rootAgainst.length === 1 ? "" : "s"}.`
    : null;

  return {
    name: planName(category),
    chip: p.windowYear ? `${planName(category)} · window ${p.windowYear}` : planName(category),
    means: planMeans(category),
    ranks: ranksLine(p),
    definitionLine: `${planName(category)} means ${planDefinition(category)}, and ${ranksLine(p).replace(/^You are /, "you are ").replace(/\.$/, "")}.`,
    lineupNote: planLineupNote(category),
    verdict,
    verdictLine,
    statLine: stat.join(" "),
    move,
    rootLine,
  };
}

/** The "All six plans" line: "Tank: bottom third in both roster value and future picks. Collect picks and young players." */
export function planLine(category: Parameters<typeof planName>[0]): string {
  return `${planName(category)}: ${planDefinition(category)}. ${planJob(category)}`;
}
