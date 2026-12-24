/**
 * The week's decisions, built once for /home and the league page.
 *
 * /home and the league page used to build the week through two paths: /home
 * ran the brief build (league week, waiver claims, trades), the emailed
 * overlays and the Game Day lineup panel; the league page ran a one-league
 * model with no league week, so it only ever saw a trade or a "Nothing to
 * trade" call and never a lineup move or a claim (launch gate 2026-12-04,
 * issue #298 class). Both now read this module:
 *
 * - `loadWeekInputs`: the brief leagues plus the lineup panel. The brief
 *   leagues are always all of the user's leagues, because the claims and
 *   trade cards are ranked and capped across leagues (`topClaims`,
 *   `MAX_CARDS`): a one-league build named a claim /home's cap left out.
 *   `onlyLeagueId` (the league page) narrows only the lineup panel, whose
 *   rows are per league.
 * - `composeWeekDecisions`: the trade desk model, emailed claims pinned,
 *   `buildDecisionItems`, emailed trades overlaid. Pure.
 * - `leagueWeekMoves`: one league's slice of that output, in the order the
 *   league page shows it (lineup, claims, then the trade or the call).
 */

import { buildBriefLeagues } from "@/lib/email/build-brief";
import { buildTradeDeskModel, playoffDelta, weekSwing, type BriefTier, type DeskLeague, type DeskPlayoff } from "@/lib/email/trade-desk/model";
import {
  buildDecisionItems,
  type ClaimItem,
  type DecisionDigest,
  type DecisionItem,
  type LeagueCallItem,
  type TradeItem,
} from "@/lib/decisions/items";
import { claimsAroundLineup, lockedClaimHolds, pinEmailedClaims, type EmailedClaims } from "@/lib/decisions/emailed-claims";
import { nextBriefDayLabel } from "@/lib/email/brief-schedule";
import { lineupVoices } from "@/lib/roster/drop-voices";
import { emailedTradeOff, overlayEmailedTrades, type EmailedTradeNote } from "@/lib/decisions/emailed";
import type { PlayoffChange } from "@/lib/decisions/character";
import { weekKicker, weekSwingKicker, resultsWeekLabel } from "@/lib/decisions/week-clock";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { gameClockFor } from "@/lib/decisions/game-clock";
import { settleLeague } from "@/lib/decisions/settled-game";
import { loadLineupPanel } from "@/lib/email/game-day/load";
import { claimTiming, kickoffLookup, openClaims, type ClaimHold, type WaiverClaim } from "@/lib/email/trade-desk/waivers";
import { fetchNflSchedule, type WeekSchedule } from "@/lib/email/game-day/schedule";
import { buildLineupDesk, type LineupDesk } from "@/lib/email/game-day/panel";

export interface WeekInputs {
  leagues: DeskLeague[];
  resultsWeek: number;
  lineups: LineupDesk | null;
  /** Kickoffs of the week ahead (resultsWeek + 1): a pinned claim's add-by clock (#796). Null when the schedule is down. */
  schedule?: WeekSchedule | null;
}

/** Most time a page waits on the lineup panel before rendering without it. */
export const LINEUP_BUDGET_MS = 20_000;

export async function loadWeekInputs(args: {
  username: string;
  season: string;
  week: number;
  seasonType: string;
  /** Tag for error logs ("home", "hub:week"). */
  logTag: string;
  withCharacter?: boolean;
  /** Lineup panel for this league only (the league page). */
  onlyLeagueId?: string;
  /** The clock (tests replay a snapshot); defaults to now. */
  now?: Date;
}): Promise<WeekInputs> {
  const regular = args.seasonType === "regular";
  const [{ leagues, resultsWeek }, lineups, weekSchedule] = await Promise.all([
    buildBriefLeagues({
      username: args.username,
      season: args.season,
      nflWeek: args.week,
      seasonType: args.seasonType,
      logTag: args.logTag,
      withCharacter: args.withCharacter,
      now: args.now,
    }),
    args.seasonType === "regular"
      ? loadLineupDesk({ username: args.username, season: args.season, week: args.week, logTag: `${args.logTag}:lineups`, onlyLeagueId: args.onlyLeagueId, now: args.now })
      : Promise.resolve(null),
    // The week ahead's kickoffs (the same nflverse read Game Day uses, cached an hour).
    regular ? fetchNflSchedule(args.season, args.week) : Promise.resolve(null),
  ]);
  const schedule = !regular ? null : resultsWeek + 1 === args.week ? weekSchedule : await fetchNflSchedule(args.season, resultsWeek + 1);
  const now = args.now ?? new Date();
  return { leagues: leagues.map((l) => settleLeague(l, gameClockFor({ resultsWeek, lineups, schedule }, l.leagueId, now))), resultsWeek, lineups, schedule };
}

/**
 * This week's lineup panel (the Game Day email's three-analyst read). A
 * failure or a slow Sleeper never blocks the page: it renders without the
 * card and the failure is logged with a tag, so it becomes an incident.
 */
export async function loadLineupDesk(args: {
  username: string;
  season: string;
  week: number;
  logTag: string;
  onlyLeagueId?: string;
  now?: Date;
}): Promise<LineupDesk | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.error(`[${args.logTag}] lineup panel exceeded`, LINEUP_BUDGET_MS, "ms; rendering without it");
      resolve(null);
    }, LINEUP_BUDGET_MS);
  });
  const work = (async () => {
    try {
      const res = await loadLineupPanel({
        username: args.username,
        season: args.season,
        week: args.week,
        now: args.now ?? new Date(),
        logTag: args.logTag,
        onlyLeagueId: args.onlyLeagueId,
      });
      if ("error" in res) {
        console.error(`[${args.logTag}]`, res.error);
        return null;
      }
      return buildLineupDesk(res.panel);
    } catch (err) {
      console.error(`[${args.logTag}]`, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      return null;
    }
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const dropKey = (c: WaiverClaim) => [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.id).sort().join();

/**
 * The analysts' read for a pinned claim: a read the brief saved before each
 * analyst carried his cut order is taken from the live claim with the same
 * drop in that league, which has it (design-qa on #745). Otherwise the saved read.
 */
function liveVoices(c: WaiverClaim, live: readonly WaiverClaim[]): WaiverClaim["dropVoices"] {
  if (!c.dropVoices || c.dropVoices.voices.every((v) => v.order)) return c.dropVoices;
  const same = live.find((l) => l.leagueId === c.leagueId && dropKey(l) === dropKey(c) && l.dropVoices?.voices.every((v) => v.order));
  return same?.dropVoices ?? c.dropVoices;
}

export function composeWeekDecisions(args: {
  inputs: Pick<WeekInputs, "leagues" | "resultsWeek" | "schedule">;
  ownerName: string;
  tier: BriefTier;
  season: string;
  seasonStartDate?: string | null;
  now: Date;
  /** The email's claims stay until the next brief, while they can still be made. */
  emailedClaims: EmailedClaims | null;
  /** A trade the email sent stays as emailed until its trade-by time. */
  emailedTrades: TradeItem[];
  /** The lineup desk, so a "checked waivers" line shows only where nothing else moves. */
  lineups?: LineupDesk | null;
}): { items: DecisionItem[]; digest: DecisionDigest; holds: ClaimHold[]; tradeNotes: EmailedTradeNote[]; playoffs: Record<string, DeskPlayoff | null>; playoffChanges: Record<string, PlayoffChange | null> } {
  // No claim cuts a player this week's lineup plays (#1036). Withdrawn per league, before the claim cap, so the
  // next league's claim takes the open place; the league says why, and pinEmailedClaims reads that hold too.
  const keeps = args.lineups?.keeps ?? {};
  const deskLeagues = args.inputs.leagues.map((l) => {
    const r = claimsAroundLineup(l.waivers ?? [], keeps);
    return r.holds.length ? { ...l, waivers: r.kept, waiverHolds: [...(l.waiverHolds ?? []), ...r.holds] } : l;
  });
  const model = buildTradeDeskModel({
    ownerName: args.ownerName,
    tier: args.tier,
    resultsWeek: args.inputs.resultsWeek,
    leagues: deskLeagues,
    seasonStartDate: args.seasonStartDate,
    // Same rule as the email: a trade whose trade-by time has passed is gone.
    now: args.now,
  });
  const pinnedEmailed = pinEmailedClaims({ model, emailed: args.emailedClaims });
  // An emailed claim was timed on Tuesday; read on Thursday it is an add now, not a bid (#796).
  // A claim saved before the add's kickoff was stored reads it from this week's schedule; once his
  // game has kicked off the claim is past its window and is not shown.
  const kickoffOf = args.inputs.schedule ? kickoffLookup(args.inputs.schedule) : undefined;
  const timed = (pinnedEmailed.claims ?? []).map((c) => claimTiming(c, args.now, { kickoffOf }));
  // A locked emailed claim leaves the page with one line saying why (OR35), never silence.
  const lockedHolds = args.now ? lockedClaimHolds(timed, nextBriefDayLabel(args.now)) : [];
  // A saved emailed claim can name a drop today's check no longer does: the same rule, once more.
  const emailedAdds = new Set((args.emailedClaims?.claims ?? []).map((c) => `${c.leagueId}:${c.add.id}`));
  const beside = claimsAroundLineup(openClaims(timed), keeps, emailedAdds);
  const pinnedRaw = { ...pinnedEmailed, claims: beside.kept, claimHolds: [...(pinnedEmailed.claimHolds ?? []), ...lockedHolds, ...beside.holds] };
  // The drop analysts re-read against this week's lineup (OR35): a saved or live
  // dissent never argues to cut a player the lineup card beside it plays.
  const playing = args.lineups?.playing;
  const pinned = playing
    ? { ...pinnedRaw, claims: (pinnedRaw.claims ?? []).map((c) => (playing[c.leagueId] ? { ...c, dropVoices: lineupVoices(liveVoices(c, model.claims ?? []), new Set(playing[c.leagueId])) } : c)) }
    : pinnedRaw;
  const live = buildDecisionItems({ model: pinned, season: args.season });
  // Each emailed trade is re-checked against today's rosters (OR35, #727).
  const leagueById = new Map(deskLeagues.map((l) => [l.leagueId, l]));
  const overlaid = overlayEmailedTrades({ ...live, emailed: args.emailedTrades, now: args.now, offReason: (t) => emailedTradeOff(t, t.league_id ? leagueById.get(t.league_id) : undefined) });
  // One hole, one player (#476): a claim whose add this week's lineup fix passed over says who it starts and why.
  const notes = args.lineups?.claimNotes ?? [];
  const items = overlaid.items.map((i) => {
    if (i.kind !== "claim") return i;
    const n = notes.find((x) => x.leagueId === i.league_id && x.addName === i.claim.add.name);
    return n ? { ...i, reason: `${i.reason} ${n.note}` } : i;
  });
  // The label reads the real clock: on Sunday the "ahead" week is being played (#256).
  const swing = weekSwing(model);
  const swingKicker = weekSwingKicker({
    resultsWeek: args.inputs.resultsWeek,
    record: model.record,
    swing: swing ? { leagueName: swing.league.leagueName, before: swing.before, now: swing.now } : null,
    pct: fmtPct,
  });
  const digest: DecisionDigest = {
    ...overlaid.digest,
    results_week_label: resultsWeekLabel({ resultsWeek: args.inputs.resultsWeek, now: args.now }),
    kicker: swingKicker ?? weekKicker({ ownerName: args.ownerName, resultsWeek: args.inputs.resultsWeek, aheadWeek: model.aheadWeek, now: args.now }),
    // The week's summary moved to the top line (#657); the table below keeps its per-league rows.
    week_summary: swingKicker ? null : overlaid.digest.week_summary,
  };
  // A claim the engine checked and did not make ("Checked waivers"), OR16. A
  // "checked" hold (no claim fired at all) shows only for a league with no
  // other move, where it answers "did you look at waivers" (QA on #395).
  const moved = (leagueId: string) =>
    items.some((i) => i.league_id === leagueId && (i.kind === "claim" || i.kind === "trade")) || !!args.lineups?.rows.some((r) => r.leagueId === leagueId);
  // A hold that replaces an emailed claim always shows: the email named a move, so /home says it changed.
  const holds = (pinned.claimHolds ?? []).filter((h) => h.kind !== "checked" || !!h.changedFrom || !moved(h.leagueId));
  // Each league's bracket line as the email prints it (the model adds the date trades reopen), so the
  // league page strip and the brief's week table read one object (#719).
  const playoffs = Object.fromEntries(model.leagues.map((l) => [l.leagueId, l.playoff ?? null]));
  // Each league's change in the printed playoff chance since the results week, for the /home tile label (#657).
  const playoffChanges: Record<string, PlayoffChange | null> = Object.fromEntries(
    model.leagues.map((l) => {
      const d = l.playoff ? null : playoffDelta(l.week);
      return [l.leagueId, d == null || l.week?.playoff_now == null ? null : { delta: d, now: l.week.playoff_now, week: args.inputs.resultsWeek }];
    }),
  );
  return { items, digest, holds, tradeNotes: overlaid.notes, playoffs, playoffChanges };
}

export type LineupRow = LineupDesk["rows"][number];

export interface LeagueWeekMoves {
  /** The lineup panel's row for this league when it needs a look (a change, or a check before kickoff). */
  lineup: LineupRow | null;
  /** No lineup change this week: the verdict that says so and why ("Already optimal: ..."), never silence (QA on #395). */
  lineupSet: NonNullable<LineupDesk["settledRows"]>[number] | null;
  /** The week the lineup row is for. */
  lineupWeek: number | null;
  claims: ClaimItem[];
  /** A claim the engine checked and did not make this week, with the reason. */
  holds: ClaimHold[];
  /** The trade card or the keep-or-sell call for this league. */
  call: TradeItem | LeagueCallItem | null;
  /** An emailed trade today's rosters rule out: what the brief said and what changed (#727). */
  tradeNotes: EmailedTradeNote[];
}

/** One league's slice of the week's decisions, the same objects /home renders. */
export function leagueWeekMoves(args: { items: DecisionItem[]; holds?: ClaimHold[]; tradeNotes?: EmailedTradeNote[]; lineups: LineupDesk | null; leagueId: string }): LeagueWeekMoves {
  const lineup = args.lineups?.rows.find((r) => r.leagueId === args.leagueId) ?? null;
  const lineupSet = lineup ? null : (args.lineups?.settledRows?.find((r) => r.leagueId === args.leagueId) ?? null);
  const mine = args.items.filter((i) => i.league_id === args.leagueId);
  return {
    lineup,
    lineupSet,
    lineupWeek: lineup || lineupSet ? (args.lineups?.week ?? null) : null,
    // The "N of M" in a claim kicker counts this league's claims, not the whole account's (QA on #395: "2 of 2" with one card).
    claims: mine
      .filter((i): i is ClaimItem => i.kind === "claim")
      .map((c, i, all) => ({ ...c, kicker: c.kicker.replace(/ · \d+ of \d+/, all.length > 1 ? ` · ${i + 1} of ${all.length}` : "") })),
    holds: (args.holds ?? []).filter((h) => h.leagueId === args.leagueId),
    call: mine.find((i): i is TradeItem | LeagueCallItem => i.kind === "trade" || i.kind === "league_call") ?? null,
    tradeNotes: (args.tradeNotes ?? []).filter((n) => n.leagueId === args.leagueId),
  };
}

/**
 * True when the league has something to do this week (a lineup change or
 * check, a claim, or a trade). A "Nothing to trade" call never leads then.
 */
export function hasWeekMove(m: LeagueWeekMoves): boolean {
  return !!m.lineup || m.claims.length > 0 || m.call?.kind === "trade";
}

/**
 * True when the week has something to lead the league page with: a move, or
 * a hold the engine checked (a settled lineup, a "Checked waivers" line).
 * The season strip's "Nothing to trade" call line stands down whenever this
 * is true, so the page leads with what was checked, not with a non-move
 * (actionable intelligence AI1; Europa, Dec 5: lineup set, waivers checked,
 * and the page still led with "Nothing to trade this week.").
 */
export function weekLeads(m: LeagueWeekMoves): boolean {
  return hasWeekMove(m) || m.holds.length > 0 || m.tradeNotes.length > 0 || !!m.lineupSet;
}
