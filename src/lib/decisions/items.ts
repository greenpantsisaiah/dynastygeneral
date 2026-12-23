/**
 * Decision items: the one list the weekly emails and the in-app home both
 * render from (founder direction 2026-11-26: "the app is home, the email is
 * the teaser", with tight alignment between the two).
 *
 * Contract:
 * - One builder (to be added in this module) produces DecisionItem[] per
 *   user per NFL week. Surfaces only lay items out; they never reword them.
 *   Every user-facing sentence (title, why, verdict, fallback, voice lines)
 *   is written by the builder, so one content lint covers both surfaces.
 * - Every item has a stable id. An email button links to
 *   `{app}/home?item={id}`; the home scrolls to that item and opens it.
 * - The app is a superset: every emailed item appears in the app, and the
 *   app may also show items with `emailed: false` (below the email bar).
 *
 * The builder (buildDecisionItems, below) reads the Trade Desk model and
 * writes every sentence once, with the same copy functions the email uses,
 * so the email and /home cannot word a decision two ways.
 */
import { endSentence } from "@/lib/voice/end-sentence";
import type { AskLadder } from "@/lib/strategy/verdict/ask";
import { titleRankOf } from "@/lib/strategy/verdict/title-race";
import { decisionItemId, tradeItemId } from "./ids";

import { holdDissentLine, type Stance, type VoiceName } from "@/lib/strategy/verdict/voices";
import { dropPointsWords } from "@/lib/strategy/verdict/decay";
import { passedOverWords } from "@/lib/strategy/verdict/buyers";
import { MIN_CARD_VALUE_KEPT, STANCE_LABEL, hasNamedAsk, inTitleRace, isShortAt, playoffDelta, sellLeaningCount, type DeskLeague, type TradeCard, type TradeDeskModel } from "@/lib/email/trade-desk/model";
import { fmtPct, fmtScore, playoffRange as rangeOf, RANGE_LABEL } from "@/lib/email/trade-desk/league-week";
import {
  allShifts,
  cardTitle,
  deadlineChip,
  fallbackLine,
  heroHeadline,
  heroKicker,
  heroSub,
  KIND_LABEL,
  MAX_SHIFT_ROWS,
  ordinal,
  sellEffect,
  sellingLabel,
  shiftsHeadline,
  forYou,
  verdictLine,
  openingOffer,
  avgTeamLine,
  weekHeadline,
  playoffHeadline,
  claimTitle,
  claimValue,
  claimDrop,
  claimAsk,
  CLAIM_NOTE,
} from "@/lib/email/trade-desk/render";
import { claimActionChip, type WaiverClaim } from "@/lib/email/trade-desk/waivers";
import { countNoun } from "@/lib/voice/count-noun";

export type DecisionKind =
  /** A trade worth trying before the league's trade deadline. */
  | "trade"
  /** A manager whose season changed range, or who lost a key starter. */
  | "shift"
  /** The user's highest-stakes head-to-head game this week. */
  | "swing"
  /** A starter who will score zero (out, bye, empty) or, later, a graded lineup change. */
  | "lineup"
  /** An NFL player the user should root for or against across all games. */
  | "rootfor"
  /** One row per league in the "Week n across your leagues" table. */
  | "week_row"
  /** App only: the analysts' call for a league with no trade worth trying, and why. */
  | "league_call"
  /** A waiver claim the brief's "Worth claiming" card names (waivers.ts), same copy on /home. */
  | "claim";

/** Which surfaces an item is allowed on. */
export interface DecisionDelivery {
  /** True when the item clears the email bar and appears in an email. */
  emailed: boolean;
  /** Which email carries it, when emailed. */
  email?: "tuesday_trade_desk" | "sunday_game_day" | "lineup_alert" | "welcome_brief";
}

/** Playoff range labels (BUILD_SPEC: Favorite 80%+, In the hunt 50-80, Bubble 25-50, Long shot 2-25, No chance under 2%). */
export type PlayoffRange = "favorite" | "in_the_hunt" | "bubble" | "long_shot" | "no_chance";

/** A labeled number, e.g. { label: "Playoffs", value: "In the hunt", sub: "70%, range 60 to 80 · 3rd of 12" }. */
export interface DecisionStat {
  label: string;
  value: string;
  sub?: string;
}

/** One analyst's read on a trade. */
export interface DecisionVoice {
  voice: VoiceName;
  stance: Stance;
  /** The stance as shown on the scale, e.g. "Lean sell", "Buy". */
  stance_label: string;
  /** One sentence; cites only numbers present in the item's stats. */
  line: string;
}

interface BaseItem {
  /** Stable id: `{kind}:{season}w{week}:{leagueId}:{subject}`. Use decisionItemId(). */
  id: string;
  kind: DecisionKind;
  season: string;
  /** NFL week the item is about (the week ahead for trades and lineups). */
  week: number;
  /** Null for cross-league items (rootfor). */
  league_id: string | null;
  league_name: string | null;
  /** ISO time after which the item can no longer be acted on, or null. */
  deadline: string | null;
  /** Deadline as shown, e.g. "Closes Thu Nov 26, 7:15 PM CT". */
  deadline_label: string | null;
  /** Sort key within the feed: higher is more urgent. */
  priority: number;
  /** The headline sentence, phrased as the action or the fact. */
  title: string;
  delivery: DecisionDelivery;
}

export interface TradeItem extends BaseItem {
  kind: "trade";
  direction: "sell" | "buy";
  /** "Worth trying · 1 of 2 · Europa". */
  kicker: string;
  /** Exactly three tiles: playoffs, win the league, effect of the move. */
  stats: DecisionStat[];
  voices: DecisionVoice[];
  /** "2 of 3 lean sell, if the price is right. Ask X for Y ..." */
  verdict: string;
  /** What to ask the buyer for: real players on their roster, floor to great. */
  ask?: AskLadder | null;
  /** "If it doesn't land: ..." (the clause after the colon). */
  if_it_doesnt_land: string;
  /** Counterparty manager display name. */
  manager: string;
  /** App only: the full package the analysts priced, when it has more than one piece. */
  package_note: string | null;
  /** Button label, e.g. "Open the offer to gridirongoat". */
  cta_label: string;
  /**
   * The opening offer ready to send (`openingOffer`): both sides, to prefill
   * the trade check, and a message to paste to the manager. Absent on items
   * saved before it existed.
   */
  offer?: { send: string[]; receive: string[]; message: string } | null;
  /** Set when the app shows the trade exactly as an email sent it (emailed.ts). */
  emailed_at?: string;
}

export interface ShiftItem extends BaseItem {
  kind: "shift";
  manager: string;
  range_from: PlayoffRange | null;
  range_to: PlayoffRange | null;
  /** Short cause with numbers: "Josh Allen out 4-6 weeks; 60% to 25%". */
  cause: string;
  /** Null when trading is impossible (best ball, past the deadline). */
  for_you: "seller" | "buyer" | "rival" | null;
  /** The concrete line behind for_you: "Could buy your Jaylen Warren", "Rival: now 2 games back of you". */
  for_you_line?: string | null;
}

export interface SwingItem extends BaseItem {
  kind: "swing";
  opponent: string;
  /** Wins out of 100 simulated games. */
  win_of_100: number;
  /** Ten margin bins, counts out of 100, lowest margin first. */
  margin_bins: number[];
  /** Playoff chance if the user wins and if they lose, 0-1. */
  playoffs_if_win: number | null;
  playoffs_if_loss: number | null;
}

export interface LineupItem extends BaseItem {
  kind: "lineup";
  /** "out" | "bye" | "empty" today; "change" once graded lineup advice exists. */
  problem: "out" | "bye" | "empty" | "change";
  /** The fact or the change, e.g. "Jaylen Waddle (WR) is listed Out and still in your flex spot." */
  detail: string;
  /** "On your bench: ..." */
  options_line: string;
  cta_label: string;
}

export interface ClaimItem extends BaseItem {
  kind: "claim";
  /** "Worth claiming · 1 of 2 · 12 Man.", the email's kicker. */
  kicker: string;
  /** "Waivers run Wednesday", when the league says. */
  runs_label: string | null;
  faab: boolean;
  /** "Bid: your call" before this week's waiver run, "Free agent: add now" after it (claimActionChip, #796). */
  action_label?: string | null;
  reason: string;
  value_line: string;
  /** Why this drop, and the close second, or "" when no drop. */
  drop_line: string;
  /** The question the Coach button opens with (same as the email's). */
  coach_ask: string;
  coach_label: string;
  note: string | null;
  /** The claim exactly as the email built it, so /home can show the emailed claim (emailed.ts). */
  claim: WaiverClaim;
}

export interface RootForItem extends BaseItem {
  kind: "rootfor";
  player_id: string;
  player_name: string;
  kickoff: string;
  you_start: number;
  they_start: number;
  call: "root_for" | "root_against" | "wash";
}

export interface WeekRowItem extends BaseItem {
  kind: "week_row";
  /** "Dynasty · 7-4" or "Best ball · 4th". */
  format_record: string;
  /** "W 131-118", "L 104-126", or "3rd in pts". */
  result: string | null;
  /** Playoff chance 0-1, null when refused or not applicable. */
  playoffs: number | null;
  /** Change since last week in points, e.g. +8. */
  playoffs_change: number | null;
  /** Number of trade and lineup items for this league this week. */
  recs: number;
  /**
   * Bracket title chance 0-1 once the fantasy playoffs start (title_odds@v3, the
   * same loader the team tile and the brief print), for a team still in the
   * title race; null otherwise. The season sim stands down in the playoffs, so
   * without it the row read "No read" beside a tile printing 30% (QA 2026-12-15).
   */
  title_pct?: number | null;
  /** The bracket line under the row ("Consolation game this week vs X."); set in the playoffs instead of refused_reason. */
  note?: string | null;
  /** When the season sim declined (ok: false) in the regular season, its reason; numbers are then hidden. */
  refused_reason: string | null;
  /** The league has not drafted: "No team", never "No read". */
  undrafted?: true;
}

/**
 * App only. Every league with a season read and no trade card gets one, so
 * the feed never ends at the last trade and each league says what the
 * analysts think and why nothing needs doing (2026-11-26, Isaiah: "it's
 * unclear what calls to action there are on any of my leagues").
 */
export interface LeagueCallItem extends BaseItem {
  kind: "league_call";
  /** The panel's headline stance, or null when trading is closed. */
  stance: Stance | null;
  /** "Keep going", "Lean sell", "Nothing to trade". */
  stance_label: string;
  /** "Playoffs 90% · Redraft · 7-4". */
  context: string;
  /** Why there is no trade card, one sentence. */
  reason: string;
  voices: DecisionVoice[];
  /**
   * True when the call names a move to make this week. No league call does
   * today (redraft holds became quiet in #250, issue #228). False for the "do
   * nothing" calls (no sale worth chasing, window closed, keep the roster),
   * which /home folds into one quiet list instead of a full card each.
   */
  actionable?: boolean;
}

export type DecisionItem = TradeItem | ShiftItem | SwingItem | LineupItem | RootForItem | WeekRowItem | LeagueCallItem | ClaimItem;

export { decisionItemId, decisionItemHref, tradeItemId } from "./ids";

/**
 * The hero and section lines, written once so the email and /home print
 * the same text.
 */
export interface DecisionDigest {
  /** "izzydabomb · Week 11 is in · Week 12 ahead" */
  kicker: string;
  /** The week table's title when the clock says the results week is final ("Week 12 final"); absent = "Week 12". */
  results_week_label?: string;
  headline: string;
  subline: string;
  /** The email's week-table headline: the bracket line in the playoffs ("Week 15: alive in 2 leagues."), else "3-4 last week. Your playoff chances ...", or null. */
  week_summary: string | null;
  /** "8 teams changed their season. ..." or null when nothing shifted. */
  shifts_summary: string | null;
}

const deEntity = (t: string) => t.replace(/&minus;/g, "-").replace(/&lt;/g, "<");

/**
 * What selling every candidate together does, from the verdict's own package
 * numbers (design-qa, PR #161: the note named the players but never said what
 * the analysts found).
 */
function packageNote(v: TradeCard["verdict"]): string | null {
  if (v.candidates.length < 2) return null;
  const names = v.candidates.map((x) => x.player.name).join(" and ");
  const kept = Math.round(v.package.value_kept_by_selling);
  const keptText = kept < 1 ? "under 1 value point" : `about ${countNoun(kept, "value point")}`;
  const before = fmtPct(v.odds.title_pct);
  const after = fmtPct(v.package.title_pct_if_sold);
  const near = (x: string) => (x.startsWith("<") ? `under ${x.slice(1)}` : x.startsWith(">") ? `over ${x.slice(1)}` : `near ${x}`);
  const odds = before === after ? `leaves your chance to win the league ${near(before)}` : `moves your chance to win the league from ${before} to ${after}`;
  return `Selling ${names} together keeps ${keptText} from the offseason drop and ${odds}.`;
}

function tradeItem(c: TradeCard, i: number, m: TradeDeskModel, season: string): TradeItem {
  const v = c.verdict;
  const eff = sellEffect(c);
  const pkg = packageNote(v);
  return {
    id: tradeItemId(season, m.aheadWeek, c.leagueId, c.lead.player.player_id),
    kind: "trade",
    season,
    week: m.aheadWeek,
    league_id: c.leagueId,
    league_name: c.leagueName,
    deadline: c.tradeBy?.iso ?? null,
    deadline_label: deadlineChip(c),
    priority: 1000 - i,
    title: cardTitle(c),
    delivery: { emailed: true, email: "tuesday_trade_desk" },
    direction: "sell",
    kicker: `Worth trying · ${i + 1} of ${m.cards.length} · ${c.leagueName}`,
    stats: [
      { label: "Playoffs", value: RANGE_LABEL[rangeOf(c.playoffPct)], sub: `${fmtPct(c.playoffPct)} · ${titleRankOf({ rank: v.league.rank_by_title_odds, tied: v.league.tied_by_title_odds ?? 0 }, v.league.teams)} by odds` },
      { label: "Win the league", value: fmtPct(v.odds.title_pct), sub: avgTeamLine(v) },
      { label: sellingLabel(c), value: deEntity(eff.big), sub: deEntity(eff.sub) },
    ],
    voices: c.panel.voices.map((x) => ({ voice: x.voice, stance: x.stance, stance_label: STANCE_LABEL[x.stance], line: x.line })),
    verdict: verdictLine(c),
    ask: c.buyer.ask ?? null,
    if_it_doesnt_land: fallbackLine(c),
    manager: c.buyer.label,
    package_note: pkg,
    cta_label: `Open the offer to ${c.buyer.label}`,
    offer: openingOffer(c),
  };
}

/** The chip a hold league call carries (issue #226). */
export const HOLD_LABEL = "Hold";

/**
 * A voice under a hold: a sell lean is a dissent, never an order. "Sell now"
 * under a "no sale is worth chasing" headline reads as act and do not act
 * at once (ACTIONABLE_INTELLIGENCE AI2); the item's reason carries what
 * would flip it. Keep-side voices are unchanged.
 */
export function holdVoice<V extends { stance: Stance; stance_label: string; line: string }>(v: V): V {
  if (v.stance === "sell") return { ...v, stance_label: "Would sell", line: holdDissentLine(v) };
  if (v.stance === "lean_sell") return { ...v, stance_label: "Leans sell", line: holdDissentLine(v) };
  return v;
}

function weekRow(l: DeskLeague, m: TradeDeskModel, season: string): WeekRowItem {
  const w = l.week;
  const r = w?.result;
  const rec = w ? `${w.record.wins}-${w.record.losses}${w.record.ties ? `-${w.record.ties}` : ""}` : null;
  const result = !r
    ? null
    : r.kind === "points_rank"
      ? `${ordinal(r.rank)} in pts`
      : `${r.won == null ? "T" : r.won ? "W" : "L"} ${fmtScore(r.my)}-${fmtScore(r.opp)}`;
  return {
    id: decisionItemId("week_row", season, m.resultsWeek, l.leagueId, "row"),
    kind: "week_row",
    season,
    week: m.resultsWeek,
    league_id: l.leagueId,
    league_name: l.leagueName,
    deadline: null,
    deadline_label: null,
    priority: 0,
    title: l.leagueName,
    delivery: { emailed: true, email: "tuesday_trade_desk" },
    format_record: [KIND_LABEL[l.kind], rec].filter(Boolean).join(" · "),
    result,
    // Once the bracket is set the regular-season playoff chance is settled; the row reads the bracket (title_pct, note).
    playoffs: l.playoff ? null : w?.playoff_now ?? null,
    playoffs_change: l.playoff ? null : playoffDelta(w),
    recs: m.recsByLeague[l.leagueId] ?? 0,
    title_pct: l.playoff && inTitleRace(l) ? l.playoff.odds?.title_pct ?? null : null,
    note: l.playoff ? w?.odds_note ?? l.playoff.line : null,
    refused_reason: l.playoff ? null : w?.odds_note ?? (l.verdict ? null : l.note ?? null),
    ...(l.undrafted ? { undrafted: true as const } : {}),
  };
}

function leagueCall(l: DeskLeague, m: TradeDeskModel, season: string): LeagueCallItem | null {
  const v = l.verdict;
  if (!v) return null;
  const playoffs = l.week?.playoff_now ?? v.odds.playoff_pct;
  const rec = l.week ? `${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}` : null;
  const context = [`Playoffs ${fmtPct(playoffs)}`, KIND_LABEL[l.kind], rec].filter(Boolean).join(" · ");
  const base = {
    id: decisionItemId("league_call", season, m.aheadWeek, l.leagueId, "call"),
    kind: "league_call" as const,
    season,
    week: m.aheadWeek,
    league_id: l.leagueId,
    league_name: l.leagueName,
    deadline: null,
    deadline_label: null,
    delivery: { emailed: false } as DecisionDelivery,
    context,
  };
  if (!v.trade_window.open) {
    return {
      ...base,
      priority: 100 + Math.round(playoffs * 10),
      // A hold says why (AI1, issue #298): never a bare "Nothing to trade".
      title:
        v.trade_window.reason === "best_ball"
          ? "No trades in best ball: the lineup sets itself each week."
          : v.trade_window.reason === "trades_off"
            ? "No trades: this league has trades turned off in its settings."
          : v.trade_window.deadline_week != null
            ? `No trades this week: the deadline passed after week ${v.trade_window.deadline_week}.`
            : "No trades this week: the trade deadline has passed.",
      stance: null,
      stance_label: "Nothing to trade",
      reason: v.trade_window.label,
      voices: [],
    };
  }
  const head = v.panel.headline;
  const voices = v.panel.voices.map((x) => ({ voice: x.voice, stance: x.stance, stance_label: STANCE_LABEL[x.stance], line: x.line }));
  const keepers = v.panel.voices.filter((x) => x.stance === "push" || x.stance === "lean_push").length;
  if (v.horizon === "this_season") {
    // Redraft: rosters reset after the season, so there is nothing to sell for.
    const over = head === "split";
    return {
      ...base,
      priority: 200 + Math.round(playoffs * 10),
      // A hold, said as one with its numbers (issue #228, Isaiah's voice rule):
      // no named move exists here, so it is never a decision card.
      title: over
        ? "No trade: the season is over, and redraft rosters reset."
        : `No trade needed this week: ${fmtPct(playoffs)} playoffs, ${fmtPct(v.odds.title_pct)} to win the league.`,
      actionable: false,
      stance: head,
      stance_label: STANCE_LABEL[head],
      reason: over
        ? "Redraft rosters reset after the season, so no trade changes anything that carries over."
        : "Redraft rosters reset after the season, so a sale banks nothing. Set your best lineup each week instead.",
      voices,
    };
  }
  const sellSide = head === "sell" || head === "lean_sell";
  let title: string;
  let reason: string;
  if (sellSide) {
    const c = v.candidates.find((x) => sellLeaningCount(x.panel) >= 2) ?? v.candidates[0];
    title = "The analysts lean sell, but no sale is worth chasing yet.";
    // Mirrors cardFor's gates in order, so the reason names the gate that
    // failed, and the hold names what would flip it to a move (issue #226,
    // AI hold contract: verdict, why, watch).
    const n = c ? sellLeaningCount(c.panel) : 0;
    const passed = m.tradeByPassed?.[l.leagueId];
    let flip: string;
    if (passed) {
      // The league's deadline may still be ahead (the Trades tile says Open),
      // so this names the brief's own trade-by time, never "the window has
      // closed" (issue #226 item 5).
      title = "The analysts lean sell, but this week's safe trade-by time has passed.";
      reason = `The safe trade-by time, ${passed}, has passed, so this week's trade is off.`;
      flip = "The next brief reprices it while the league's trade deadline is still ahead.";
    } else if (!c) {
      reason = "No player on the roster has a buyer worth pricing.";
      flip = "It becomes a move when a team runs short at a position you can sell into.";
    } else if (n < 2) {
      reason = `${n === 0 ? "None" : "Only one"} of the three analysts would sell ${c.player.name} on his own.`;
      flip = `It becomes a move when two of the three would sell ${endSentence(c.player.name)}`;
    } else if (c.buyers.filter(isShortAt).length === 0) {
      const passed = passedOverWords(c.buyers_passed);
      reason = passed
        ? `Every team short at ${c.player.position} is ${passed}, so there is no one to sell ${c.player.name} to.`
        : `No team is short at ${c.player.position}, so nobody needs ${c.player.name} enough to pay full value.`;
      flip = `It becomes a move when another team runs short at ${c.player.position}, after an injury or a trade.`;
    } else if (!c.buyers.some((b) => isShortAt(b) && hasNamedAsk(b))) {
      reason = `No team short at ${c.player.position} has a fair return for ${c.player.name} on the engine's trade values, players or picks, so there is nothing concrete to ask for.`;
      flip = `It becomes a move when a team short at ${c.player.position} has a fair return for him.`;
    } else if (Math.round(c.decay.value_now) < 1) {
      reason = `${c.player.name} is worth under 1 value point on the engine's 0 to 100 scale, too little to trade.`;
      flip = `It becomes a move if his value climbs to 1 point or more.`;
    } else {
      reason = `Selling ${c.player.name} this week avoids ${dropPointsWords(c.decay.value_lost)} of offseason drop, under the ${MIN_CARD_VALUE_KEPT} it takes to force a deal.`;
      flip = `It becomes a move when selling him saves ${MIN_CARD_VALUE_KEPT} or more value points.`;
    }
    reason = `${reason} ${flip}`;
  } else if (head === "split") {
    title = "The analysts split, so hold your roster.";
    reason = "No move gets two of the three analysts behind it.";
  } else {
    title = "Keep your roster: no sale beats holding it.";
    const sellers = v.panel.voices.filter((x) => x.stance === "sell" || x.stance === "lean_sell").length;
    reason =
      sellers === 0
        ? `${keepers} of 3 analysts lean keep; none would sell at today's prices.`
        : `${keepers} of 3 analysts lean keep; ${sellers} would sell but ${sellers === 1 ? "is" : "are"} outvoted.`;
  }
  return {
    ...base,
    priority: (sellSide ? 300 : head === "split" ? 250 : 200) + Math.round(playoffs * 10),
    title,
    stance: head,
    // A league call is never a move (a sale that clears every gate is a trade
    // card), so a sell-side call carries the verdict it lands on: Hold, with
    // the analysts' lean as the dissent (issue #226 item 6).
    stance_label: sellSide ? HOLD_LABEL : STANCE_LABEL[head],
    reason,
    // Every league call is a hold (a move is a trade card), so a sell-side
    // voice in a split or keep call dissents the same way.
    voices: voices.map(holdVoice),
  };
}

/**
 * Every Tuesday item for one user: trade cards, league shifts (all of them;
 * the first MAX_SHIFT_ROWS are emailed, the rest are app-only) and one week
 * row per league, plus the digest lines.
 */
/**
 * The brief's "Worth claiming" cards as items, one per claim, with the
 * email's own copy (render.ts), so /home shows the claims its headline
 * names. Every claim in `m.claims` is in the email (topClaims caps it).
 */
export function claimItems(m: TradeDeskModel, season: string): ClaimItem[] {
  const cs = m.claims ?? [];
  return cs.map((c, i) => ({
    id: decisionItemId("claim", season, m.aheadWeek, c.leagueId, c.add.id),
    kind: "claim" as const,
    season,
    week: m.aheadWeek,
    league_id: c.leagueId,
    league_name: c.leagueName,
    deadline: null,
    deadline_label: null,
    priority: 900 - i,
    title: claimTitle(c),
    delivery: { emailed: true, email: "tuesday_trade_desk" as const },
    kicker: `Worth claiming${cs.length > 1 ? ` · ${i + 1} of ${cs.length}` : ""} · ${c.leagueName.trim()}`,
    runs_label: c.runsLabel,
    faab: c.faab,
    action_label: claimActionChip(c),
    reason: c.reason,
    value_line: claimValue(c),
    drop_line: claimDrop(c),
    coach_ask: claimAsk(c, { from: "app" }),
    coach_label: c.drop ? "Talk the drop through with Coach" : "Ask Coach about this claim",
    note: i === cs.length - 1 && !cs.every((x) => x.addNow) ? CLAIM_NOTE : null,
    claim: c,
  }));
}

export function buildDecisionItems(args: { model: TradeDeskModel; season: string }): { items: DecisionItem[]; digest: DecisionDigest } {
  const m = args.model;
  const items: DecisionItem[] = m.cards.map((c, i) => tradeItem(c, i, m, args.season));
  items.push(...claimItems(m, args.season));
  const shifts = allShifts(m, Number.POSITIVE_INFINITY);
  shifts.forEach((s, i) => {
    const move = s.from && s.to ? `${RANGE_LABEL[s.from]} to ${RANGE_LABEL[s.to]}` : `Key injury`;
    items.push({
      id: decisionItemId("shift", args.season, m.resultsWeek, s.leagueId, String(s.roster_id)),
      kind: "shift",
      season: args.season,
      week: m.resultsWeek,
      league_id: s.leagueId,
      league_name: s.league,
      deadline: null,
      deadline_label: null,
      priority: 500 - i,
      title: `${s.manager}: ${move}`,
      delivery: i < MAX_SHIFT_ROWS ? { emailed: true, email: "tuesday_trade_desk" } : { emailed: false },
      manager: s.manager,
      range_from: s.from,
      range_to: s.to,
      cause: s.why,
      for_you: forYou(s, m)?.role ?? null,
      for_you_line: forYou(s, m)?.text ?? null,
    });
  });
  for (const l of m.leagues) items.push(weekRow(l, m, args.season));
  const carded = new Set(m.cards.map((c) => c.leagueId));
  for (const l of m.leagues) {
    if (carded.has(l.leagueId)) continue;
    const call = leagueCall(l, m, args.season);
    if (call) items.push(call);
  }
  const emailedShifts = shifts.slice(0, MAX_SHIFT_ROWS);
  return {
    items,
    digest: {
      kicker: heroKicker(m).join(" · "),
      headline: heroHeadline(m),
      subline: heroSub(m),
      // The email's table headline, so a playoff week never reads "playoff chances fell" over title-chance rows.
      week_summary: m.leagues.length ? (playoffHeadline(m) ?? weekHeadline(m)) || null : null,
      shifts_summary: emailedShifts.length ? shiftsHeadline(emailedShifts, m) : null,
    },
  };
}

/** Every user-facing sentence on an item, for the content lint. */
export function itemSentences(item: DecisionItem): string[] {
  const out = [item.title];
  if (item.deadline_label) out.push(item.deadline_label);
  if (item.kind === "trade") {
    out.push(item.kicker, item.verdict, item.if_it_doesnt_land, item.cta_label, ...item.voices.map((v) => v.line));
    for (const st of item.stats) out.push(st.label, st.value, st.sub ?? "");
    if (item.package_note) out.push(item.package_note);
  }
  if (item.kind === "shift") out.push(item.cause, ...(item.for_you_line ? [item.for_you_line] : []));
  if (item.kind === "league_call") out.push(item.stance_label, item.context, item.reason, ...item.voices.map((v) => v.line));
  if (item.kind === "week_row") out.push(item.format_record, item.result ?? "", item.note ?? "", item.refused_reason ?? "");
  return out.filter(Boolean);
}

