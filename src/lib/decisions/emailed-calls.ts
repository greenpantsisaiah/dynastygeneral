/**
 * Every call an email made, saved at send time (issue #294) so a later
 * "look back" can say what we told you, whether you did it, and how it
 * turned out. Rows go in `emailed_decision_items` (migration 0019) beside the
 * emailed trades, under their own `kind`:
 *
 *   brief_item         a weekly-brief item other than a trade (shift, week row, ...)
 *   lineup_verdict     the game-day verdict for a league and the starters at send
 *   lineup_swap        "start X over Y" (a rate swap or a matchup swap)
 *   lineup_fallback    a named fix or "if X sits, start Z"
 *   matchup_forecast   the week's game and the win % the email showed; when the
 *                      email printed a chance it is also the logged prediction for
 *                      matchup_win_odds@v1 (#536, read with gameLineOf)
 *
 * Every reader of the table filters kind === "trade" (emailed.ts), so these
 * rows never reach /home. Grading is a later PR. Saving goes through
 * saveEmailedTrades (fire-and-forget, logs `[emailed-items:save]`).
 */

import type { DecisionItem } from "./items";
import type { EmailedRow } from "./emailed";
import type { LeagueLineup, LineupPanel, LineupPlayer } from "@/lib/email/game-day/lineup";
import { hasTooLate, lineupMoves, lineupVerdict } from "@/lib/email/game-day/panel";
import { nextBriefSend } from "@/lib/email/brief-schedule";
import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";
import { PLAYOFF_GAME_TYPE } from "@/lib/strategy/verdict/playoff-odds";
import { lineupBlindSpot } from "@/lib/email/game-day/games";

/** The registry id a printed Game Day win chance is scored as (src/lib/predictions/registry.ts). */
export const GAME_LINE_PREDICTION = "matchup_win_odds@v1";

type Common = { userId: string; templateVersion: string; sendMode: "broadcast" | "preview"; sentAt: Date };

/** Weekly brief: every emailed item that is not a trade (trades keep their own rows). */
export function briefItemRows(args: Common & { items: DecisionItem[] }): EmailedRow[] {
  return args.items
    .filter((i) => i.kind !== "trade" && i.delivery.emailed)
    .map((i) => {
      const { kind, ...rest } = i;
      return {
        user_id: args.userId,
        item_id: i.id,
        kind: "brief_item",
        league_id: i.league_id,
        // A claim has no trade-by time; /home shows the emailed claim until the next brief (emailed-claims.ts).
        deadline: kind === "claim" ? nextBriefSend(args.sentAt).toISOString() : i.deadline,
        item: { ...rest, kind: "brief_item", decision_kind: kind, emailed_at: args.sentAt.toISOString() },
        template_version: args.templateVersion,
        send_mode: args.sendMode,
        sent_at: args.sentAt.toISOString(),
      };
    });
}

const brief = (p: LineupPlayer | null) => (p ? { id: p.id, name: p.name, pos: p.pos, team: p.team, injury: p.injury } : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** "optimal", "changes" or "pending_news", read off the same moves the verdict text names. */
export function lineupStatus(l: LeagueLineup): { status: "changes" | "pending_news" | "optimal" | "too_late"; changes: number } {
  const changes = lineupMoves(l).length;
  if (changes) return { status: "changes", changes };
  if (l.fixes.some((f) => f.kind === "game_time" && !f.startFallback)) return { status: "pending_news", changes: 0 };
  if (hasTooLate(l)) return { status: "too_late", changes: 0 };
  return { status: "optimal", changes: 0 };
}

/** Game-day email: one row per call, per league, with ids like `gd:{season}:{week}:{league}:{slug}`. */
export function gameDayRows(args: Common & { panel: LineupPanel; season: string }): EmailedRow[] {
  const rows: EmailedRow[] = [];
  const sent = args.sentAt.toISOString();
  for (const l of args.panel.leagues) {
    const base = `gd:${args.season}:${args.panel.week}:${l.leagueId}`;
    const seen = new Set<string>();
    const add = (kind: string, name: string, deadline: Date | null, item: Record<string, unknown>) => {
      let id = `${base}:${slug(name)}`;
      for (let n = 2; seen.has(id); n++) id = `${base}:${slug(name)}-${n}`;
      seen.add(id);
      rows.push({
        user_id: args.userId,
        item_id: id,
        kind,
        league_id: l.leagueId,
        deadline: iso(deadline),
        item: { ...item, kind, season: args.season, week: args.panel.week, league_id: l.leagueId, league_name: l.leagueName, emailed_at: sent },
        template_version: args.templateVersion,
        send_mode: args.sendMode,
        sent_at: sent,
      });
    };
    const st = lineupStatus(l);
    add("lineup_verdict", "verdict", l.lock, {
      status: st.status,
      changes: st.changes,
      verdict: lineupVerdict(l),
      starters: l.startersAtSend ?? [],
      auto_sub: !!l.autoSub,
    });
    for (const f of l.fixes) {
      add("lineup_fallback", `fix-${f.kind}-${f.slot}-${f.starter?.id ?? "empty"}`, f.lock, {
        fix: f.kind,
        slot: f.slot,
        starter: brief(f.starter),
        replacement: brief(f.replacement),
        start_fallback: !!f.startFallback,
        // OR18 (#316): a keep-your-stud call is neither graded nor listed in the look-back.
        stud_keep: !!f.studKeep,
        starter_ppg: f.starter?.ppg?.raw ?? null,
        replacement_ppg: f.replacement?.ppg?.raw ?? null,
        inactives_at: iso(f.inactives?.at),
      });
    }
    for (const s of l.swaps) {
      add("lineup_swap", `swap-${s.starter.id}-${s.bench.id}`, s.lock, {
        source: "moneyball",
        slot: s.slot,
        starter: brief(s.starter),
        bench: brief(s.bench),
        starter_ppg: s.starter.ppg?.raw ?? null,
        bench_ppg: s.bench.ppg?.raw ?? null,
        p_higher: s.p_higher,
      });
    }
    for (const m of l.matchups ?? []) {
      if (!m.alt) continue;
      add("lineup_swap", `matchup-${m.starter.id}-${m.alt.id}`, m.lock, {
        source: "matchup",
        slot: m.slot,
        starter: brief(m.starter),
        bench: brief(m.alt),
      });
    }
    if (l.game) {
      const p = l.game.win_pct;
      add("matchup_forecast", "forecast", l.lock, {
        opponent: l.game.opponent,
        roster_id: l.game.rosterId ?? null,
        opponent_roster_id: l.game.oppRosterId ?? null,
        // The game line as printed (#536): the email's words and their value, the model's raw chance, and the type it is scored as.
        prediction_type: p == null ? null : GAME_LINE_PREDICTION,
        printed: p == null ? null : formatOdds(p),
        printed_pct: p == null ? null : printedPct(p),
        win_pct: p,
        playoff_now: l.game.playoff_now,
        playoff_if_win: l.game.playoff_if_win,
        playoff_if_loss: l.game.playoff_if_loss,
        swing: l.swing ? { win_pct: l.swing.win_pct, opponent: l.swing.opponent } : null,
        // Playoff weeks (#861 slice 3): the printed bracket chance (v2) and the
        // registered lineup read (v3), so the stats steward can score both.
        playoff_game: playoffGameRow(l),
      });
    }
  }
  return rows;
}

/** The playoff game chance as printed (v2) and the lineup read (v3, not printed), or null outside a title-path game. */
function playoffGameRow(l: LeagueLineup): Record<string, unknown> | null {
  const po = l.game?.playoff;
  if (!po || po.kind !== "alive") return null;
  const v2 = po.odds?.game_win_pct ?? null;
  const lu = po.lineups ?? null;
  return {
    v2: v2 == null ? null : { prediction_type: PLAYOFF_GAME_TYPE, win_pct: v2, printed: formatOdds(v2), printed_pct: printedPct(v2) },
    v3: lu
      ? {
          prediction_type: lu.prediction_type,
          win_pct: lu.win_pct,
          mine: { expected: lu.mine.expected, as_set: lu.mine.as_set, zeros: lu.mine.zeros.map((z) => ({ id: z.id, reason: z.reason })), empty: lu.mine.empty },
          theirs: { expected: lu.theirs.expected, as_set: lu.theirs.as_set, zeros: lu.theirs.zeros.map((z) => ({ id: z.id, reason: z.reason })), empty: lu.theirs.empty },
        }
      : null,
    caveat: l.game ? lineupBlindSpot(l.game) : null,
  };
}

/** One printed Game Day game line, as the stats steward scores it (#536). */
export interface GameLine {
  prediction_type: typeof GAME_LINE_PREDICTION;
  season: string;
  week: number;
  league_id: string;
  roster_id: number;
  opponent_roster_id: number;
  /** What the email printed ("55%", "under 2%") and that value as a 0..1 number. */
  printed: string;
  printed_pct: number;
  /** The simulator's chance before rounding. */
  model_pct: number;
  /** Rows from a preview are not predictions users acted on; score broadcast only. */
  send_mode: "broadcast" | "preview";
  sent_at: string;
}

/** The scoreable game line in a saved matchup_forecast row, or null when the email printed none (sim declined, playoff week) or the row predates #536. */
export function gameLineOf(row: { kind: string; item: unknown; send_mode: string; sent_at: string }): GameLine | null {
  if (row.kind !== "matchup_forecast") return null;
  const it = row.item as Record<string, unknown> | null;
  if (!it || it.prediction_type !== GAME_LINE_PREDICTION) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const roster = num(it.roster_id);
  const opp = num(it.opponent_roster_id);
  const model = num(it.win_pct);
  const printed = num(it.printed_pct);
  if (roster == null || opp == null || model == null || printed == null || typeof it.printed !== "string") return null;
  return {
    prediction_type: GAME_LINE_PREDICTION,
    season: String(it.season),
    week: Number(it.week),
    league_id: String(it.league_id),
    roster_id: roster,
    opponent_roster_id: opp,
    printed: it.printed,
    printed_pct: printed,
    model_pct: model,
    send_mode: row.send_mode === "broadcast" ? "broadcast" : "preview",
    sent_at: row.sent_at,
  };
}

/** Split game-day rows: the game lines (saved under their own failure tag) and every other call. */
export function splitGameLines(rows: EmailedRow[]): { lines: EmailedRow[]; calls: EmailedRow[] } {
  const isLine = (r: EmailedRow) => r.kind === "matchup_forecast";
  return { lines: rows.filter(isLine), calls: rows.filter((r) => !isLine(r)) };
}
