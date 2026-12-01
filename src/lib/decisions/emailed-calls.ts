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
 *   matchup_forecast   the week's game and the win % the email showed
 *   pickup             a free-agent claim the weekly brief named (player, drop, values)
 *
 * Every reader of the table filters kind === "trade" (emailed.ts), so these
 * rows never reach /home. Grading is a later PR. Saving goes through
 * saveEmailedTrades (fire-and-forget, logs `[emailed-items:save]`).
 */

import type { DecisionItem } from "./items";
import type { EmailedRow } from "./emailed";
import type { PickupClaim } from "./pickups";
import type { LeagueLineup, LineupPanel, LineupPlayer } from "@/lib/email/game-day/lineup";
import { lineupMoves, lineupVerdict } from "@/lib/email/game-day/panel";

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
        deadline: i.deadline,
        item: { ...rest, kind: "brief_item", decision_kind: kind, emailed_at: args.sentAt.toISOString() },
        template_version: args.templateVersion,
        send_mode: args.sendMode,
        sent_at: args.sentAt.toISOString(),
      };
    });
}

/**
 * Weekly brief: every free-agent claim the email named, with the drop and both
 * values at send time, so a later look-back can say whether the claim held up.
 * Ids are `pickup:{season}w{week}:{league}:{playerId}`. App-only surfaces
 * (/home, the league page) do not read them yet.
 */
export function pickupRows(args: Common & { pickups: PickupClaim[]; season: string; week: number }): EmailedRow[] {
  const sent = args.sentAt.toISOString();
  return args.pickups.map((c) => ({
    user_id: args.userId,
    item_id: `pickup:${args.season}w${args.week}:${c.leagueId}:${c.claim.id}`,
    kind: "pickup",
    league_id: c.leagueId,
    deadline: null,
    item: { kind: "pickup", season: args.season, week: args.week, league_id: c.leagueId, league_name: c.leagueName, claim: c.claim, drop: c.drop, move: c.move, gain: c.gain, line: c.line, emailed_at: sent },
    template_version: args.templateVersion,
    send_mode: args.sendMode,
    sent_at: sent,
  }));
}

const brief = (p: LineupPlayer | null) => (p ? { id: p.id, name: p.name, pos: p.pos, team: p.team, injury: p.injury } : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** "optimal", "changes" or "pending_news", read off the same moves the verdict text names. */
export function lineupStatus(l: LeagueLineup): { status: "changes" | "pending_news" | "optimal" | "too_late"; changes: number } {
  const changes = lineupMoves(l).length;
  if (changes) return { status: "changes", changes };
  if (l.fixes.some((f) => f.kind === "game_time" && !f.startFallback)) return { status: "pending_news", changes: 0 };
  if (l.missedSlots?.length) return { status: "too_late", changes: 0 };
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
      add("matchup_forecast", "forecast", l.lock, {
        opponent: l.game.opponent,
        win_pct: l.game.win_pct,
        playoff_now: l.game.playoff_now,
        playoff_if_win: l.game.playoff_if_win,
        playoff_if_loss: l.game.playoff_if_loss,
        swing: l.swing ? { win_pct: l.swing.win_pct, opponent: l.swing.opponent } : null,
      });
    }
  }
  return rows;
}
