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
import { normalizeName, priceOffer, type LineupRead, type OfferValues, type PlayerRef } from "./offer-values";

/**
 * The user's starting lineup for the Strategist's roster read: slot by slot
 * from the game-day lineup canonical when this week has one, else the
 * roster's starters (a starter's slot is his position). Best effort: a
 * failed read logs a tag and the read is null.
 */
async function loadLineupRead(ctx: DecisionContext, valueOfName: (name: string) => { pos: string | null; value: number | null }): Promise<LineupRead | null> {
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

  const mine = new Map(ctx.me.roster.map((p) => [normalizeName(p.name), p]));
  const lineup = await loadLineupRead(ctx, (name) => {
    const p = mine.get(normalizeName(name));
    return { pos: p?.position ?? null, value: p ? (values[p.id]?.value ?? null) : null };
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
  });
}
