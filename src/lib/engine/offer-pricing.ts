/**
 * Loads the prices for one pasted offer: players from the decision
 * context's trade-pricing values (the value seam), future rookie picks from
 * `scoredFuturePickValues` (the one future-pick price), the same
 * pick prices the sell cards' asks use (`attachAskLadders`). Redraft
 * leagues have no picks to price.
 */
import { resolvePlayers } from "@/lib/players/cache";
import { futurePickKey } from "@/lib/players/values";
import { scoredFuturePickValues } from "@/lib/players/value-mode";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import type { DecisionContext } from "./context";
import { loadCoachLineupCall } from "@/lib/coach/lineup-call";
import { getMatchups } from "@/lib/sleeper";
import { recentProductionReader, fetchWeekPoints, RECENT_WEEKS } from "@/lib/players/recent-production";
import { normalizeName, priceOffer, type LineupRead, type OfferValues, type PlayerRef } from "./offer-values";

/**
 * The user's starting lineup for the Strategist's roster read: slot by slot
 * from the game-day lineup canonical when this week has one, else the
 * roster's starters (a starter's slot is his position). Best effort: a
 * failed read logs a tag and the read is null.
 */
async function loadLineupRead(ctx: DecisionContext, valueOfName: (name: string) => { pos: string | null; value: number | null; perGame?: number | null; recentWeeks?: number | null }): Promise<LineupRead | null> {
  try {
    const nfl = ctx.nfl;
    if (ctx.me.username && nfl) {
      const { call } = await loadCoachLineupCall({ username: ctx.me.username, leagueId: ctx.league.id, season: nfl.season, week: nfl.week, seasonType: nfl.season_type });
      const slots = (call?.starters ?? []).filter((s) => !!s.name).map((s) => ({ slot: s.slot, name: s.name!, ...valueOfName(s.name!) }));
      if (slots.length > 0) return { source: "lineup", slots };
    }
    const values = ctx.pricing.player_values;
    const slots = ctx.me.starters.filter((p) => p.position).map((p) => ({ slot: p.position!, name: p.name, pos: p.position, value: values[p.id]?.value ?? null }));
    return slots.length > 0 ? { source: "starters", slots } : null;
  } catch (err) {
    console.error("[trade:lineup-read]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

export async function loadOfferValues(
  ctx: DecisionContext,
  offer: { you_send: string[]; you_receive: string[]; other_manager?: string | null },
  deps: { fetchWeekPoints?: typeof fetchWeekPoints } = {},
): Promise<OfferValues> {
  const values = ctx.pricing.player_values;
  const ids = Object.keys(values);
  const meta = await resolvePlayers(ids);
  const players = new Map<string, PlayerRef[]>();
  for (const [id, p] of meta) {
    const name = p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" ");
    if (!name) continue;
    const key = normalizeName(name);
    const ref: PlayerRef = { id, name, position: playerPosition(p), age: p.age ?? null, yearsExp: typeof p.years_exp === "number" ? p.years_exp : null };
    players.set(key, [...(players.get(key) ?? []), ref]);
  }

  let pickValues = new Map<string, number>();
  if (ctx.league.format_type !== "redraft") {
    const hl = ctx.league.scoring_highlights;
    const isHalfPpr = hl.some((s) => /half.?PPR/i.test(s));
    const scoredById: Record<string, number> = {};
    for (const [id, v] of Object.entries(values)) scoredById[id] = v.value;
    pickValues = await scoredFuturePickValues({
      isSuperflex: ctx.league.is_superflex,
      isPpr: hl.some((s) => /\bPPR\b/i.test(s)) && !isHalfPpr,
      isHalfPpr,
      scoredById,
    });
  }

  // Recent points for every player in the league's finished weeks: the start/sit measure the Strategist reads.
  let recentOf: ReturnType<typeof recentProductionReader> | undefined;
  if (ctx.nfl && ctx.nfl.season_type === "regular" && ctx.nfl.week > 1) {
    try {
      const through = ctx.nfl.week - 1;
      const weeks: number[] = [];
      for (let w = through; w > through - RECENT_WEEKS && w >= 1; w--) weeks.push(w);
      const rows = await Promise.all(weeks.map((w) => getMatchups(ctx.league.id, w).catch(() => [])));
      const matchupsByWeek: Record<number, object[]> = {};
      weeks.forEach((w, i) => (matchupsByWeek[w] = rows[i]));
      // Sleeper weekly stats, scored with the league's own scoring_settings (leagueStatPoints, the scale of the league
      // rows they sit beside), give a recent pickup his real NFL weeks, as Game Day does; a week the league rows lack is
      // unknown, never zero. A failed fetch logs [week-stats] and reads as unknown. Without settings: reception points only.
      const hl = ctx.league.scoring_highlights;
      const rec = ctx.league.scoring_settings ?? (hl.some((s) => /half.?PPR/i.test(s)) ? 0.5 : hl.some((s) => /\bPPR\b/i.test(s)) ? 1 : 0);
      const fetchPts = deps.fetchWeekPoints ?? fetchWeekPoints;
      const statsByWeek = new Map<number, Map<string, number>>();
      const stats = await Promise.all(weeks.map((w) => fetchPts(ctx.nfl!.season, w, rec).catch(() => new Map<string, number>())));
      weeks.forEach((w, i) => statsByWeek.set(w, stats[i]));
      recentOf = recentProductionReader({ matchupsByWeek, throughWeek: through, statsByWeek });
    } catch (err) {
      console.error("[trade:recent-points]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
  }
  const mine = new Map(ctx.me.roster.map((p) => [normalizeName(p.name), p]));
  const lineup = await loadLineupRead(ctx, (name) => {
    const p = mine.get(normalizeName(name));
    const rp = p ? recentOf?.(p.id) ?? null : null;
    return { pos: p?.position ?? null, value: p ? (values[p.id]?.value ?? null) : null, perGame: rp?.perGame ?? null, recentWeeks: rp?.perGame != null ? rp.games : null };
  });

  return priceOffer({
    send: offer.you_send,
    receive: offer.you_receive,
    players,
    playerValue: (id) => values[id]?.value,
    pickValue: (season, round, tier) => pickValues.get(futurePickKey(season, round, tier)),
    bandPct: ctx.pricing.fairness_band_pct,
    offerer: offer.other_manager ?? null,
    lineup,
    recentOf: recentOf ? (id) => recentOf!(id) : undefined,
  });
}
