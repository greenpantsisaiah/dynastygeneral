/**
 * How does this league order its next rookie draft?
 *
 * Sleeper has no "draft order method" setting. The answer is in history:
 * the rookie draft that followed last season has an order (`draft_order`,
 * one slot per original pick owner), and last season has standings, max
 * potential points, and two brackets. The rule whose order reproduces the
 * draft is the league's rule. Later slices read this to say which way
 * "optimize the pick" points (a loss helps under reverse record, a win
 * helps when the consolation winner picks first, a lineup moves nothing
 * under max points).
 *
 * `projectedDraftSlots` (players/future-picks.ts) stays the reverse-record
 * projection of where a pick lands; this module only says which rule the
 * league plays by. Pure core over plain data, thin loader over the Sleeper
 * client. Design note: docs/design/2026-12-19-draft-order-rule.md.
 */

import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import {
  getLeague,
  getRosters,
  getLeagueDrafts,
  getWinnersBracket,
  getLosersBracket,
} from "@/lib/sleeper/client";

export type DraftOrderRuleName = "reverse_record" | "max_points" | "toilet_bowl" | "playoff_finish";

export interface DraftOrderRuleResult {
  rule: DraftOrderRuleName | "unknown";
  /**
   * detected: one rule matched. detected_tie: several matched equally well and the
   * most specific is returned (`tied_with` lists the others). no_history: no prior
   * season with a usable rookie draft (callers print "by record, not confirmed").
   * no_match: a prior draft exists but no rule reproduced it, or the evidence was too thin.
   */
  basis: "detected" | "detected_tie" | "no_history" | "no_match";
  /** Season whose standings the detected draft followed (the prior season). */
  season?: string;
  matched_slots?: number;
  total_slots?: number;
  tied_with?: DraftOrderRuleName[];
  /** toilet_bowl only: whether the consolation winner or the consolation loser picks first. */
  toilet_bowl_order?: "winner_first" | "loser_first";
  /** Plain reason for no_match / no_history when there is one (fetch failed, too few teams). */
  note?: string;
}

export interface PriorRoster {
  roster_id: number;
  owner_id?: string | null;
  co_owners?: string[] | null;
  settings?: Record<string, unknown> | null;
}

export interface BracketRow {
  r?: number | null;
  m?: number | null;
  t1?: number | null;
  t2?: number | null;
  w?: number | null;
  l?: number | null;
  p?: number | null;
}

export interface DraftLike {
  season: string;
  type: string;
  status: string;
  draft_order?: Record<string, number | null> | null;
  slot_to_roster_id?: Record<string, number | null> | null;
}

/** One prior season and the draft that followed it. */
export interface SeasonPair {
  prior: {
    season: string;
    rosters: PriorRoster[];
    winners_bracket: BracketRow[];
    losers_bracket: BracketRow[];
    playoff_teams?: number | null;
  };
  draft: DraftLike;
  /** Rosters of the league that holds the draft (maps slot_to_roster_id to owners). */
  draft_rosters?: PriorRoster[];
}

/** Fewer non-playoff teams than this is too little evidence: any rule can match by chance. */
export const MIN_NON_PLAYOFF_SLOTS = 3;
/** Share of the prior league's teams that must map from draft slot to prior roster. */
const MIN_MAPPED_SHARE = 0.75;
const MAX_STEPS = 3;

/** Most specific first: the order that breaks an exact tie between rules. */
const SPECIFICITY: DraftOrderRuleName[] = ["toilet_bowl", "playoff_finish", "max_points", "reverse_record"];

const TAG = "[draft-order-rule]";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Wins with ties as half, over games played; 0 before any game. */
function winPct(r: PriorRoster): number {
  const s = r.settings ?? {};
  const w = num(s.wins);
  const l = num(s.losses);
  const t = num(s.ties);
  const g = w + l + t;
  return g === 0 ? 0 : (w + 0.5 * t) / g;
}

function pointsFor(r: PriorRoster): number {
  const s = r.settings ?? {};
  return num(s.fpts) + num(s.fpts_decimal) / 100;
}

function maxPoints(r: PriorRoster): number | null {
  const s = r.settings ?? {};
  if (typeof s.ppts !== "number") return null;
  return num(s.ppts) + num(s.ppts_decimal) / 100;
}

/** Draft slot -> prior-season roster id, through owners. Slots that cannot be mapped are absent. */
export function slotsToPriorRosters(pair: SeasonPair): Map<number, number> {
  const out = new Map<number, number>();
  const prior = pair.prior.rosters;
  const { draft } = pair;
  const ownerToPrior = (userId: string): number | null =>
    prior.find((r) => isRosterOwnedBy(r, userId))?.roster_id ?? null;

  const order = draft.draft_order;
  if (order && Object.keys(order).length > 0) {
    for (const [userId, slot] of Object.entries(order)) {
      if (typeof slot !== "number" || slot <= 0) continue;
      const rid = ownerToPrior(userId);
      if (rid != null) out.set(slot, rid);
    }
    return out;
  }
  const s2r = draft.slot_to_roster_id;
  if (s2r) {
    for (const [slotKey, draftRosterId] of Object.entries(s2r)) {
      const slot = Number(slotKey);
      if (!Number.isFinite(slot) || slot <= 0 || typeof draftRosterId !== "number") continue;
      const dr = pair.draft_rosters?.find((r) => r.roster_id === draftRosterId);
      const ownerId = dr?.owner_id ?? null;
      const rid = ownerId ? ownerToPrior(ownerId) : null;
      // Roster ids carry over between a league and its renewal; use that when the owner is unknown.
      if (rid != null) out.set(slot, rid);
      else if (!ownerId && prior.some((r) => r.roster_id === draftRosterId)) out.set(slot, draftRosterId);
    }
  }
  return out;
}

/** A pair is usable when its draft is a finished linear or snake draft with an order. */
export function isUsablePair(pair: SeasonPair): boolean {
  const d = pair.draft;
  if (d.status !== "complete") return false;
  if (d.type !== "linear" && d.type !== "snake") return false;
  if (Number(d.season) !== Number(pair.prior.season) + 1) return false;
  const hasOrder = Object.keys(d.draft_order ?? {}).length > 0 || Object.keys(d.slot_to_roster_id ?? {}).length > 0;
  if (!hasOrder) return false;
  return pair.prior.rosters.length >= 2;
}

type Key = number[];

/** Finish place per roster from a bracket: 1 = best. Rosters with no finished game are absent. */
export function bracketPlaces(bracket: BracketRow[]): Map<number, number> {
  const place = new Map<number, number>();
  const rows = bracket.filter((e) => e.m != null && e.r != null);
  // Placement games: p = 1 final, 3 third place, 5 fifth place...
  for (const e of rows) {
    if (e.p != null && e.w != null && e.l != null) {
      place.set(e.w, e.p);
      place.set(e.l, e.p + 1);
    }
  }
  // Everyone else: eliminated in the round they last lost, later is better. Placed after all
  // placement-game teams of that bracket, tied within a round.
  const maxPlace = Math.max(0, ...place.values());
  const lostRound = new Map<number, number>();
  for (const e of rows) {
    if (e.p != null) continue;
    if (e.l != null && !place.has(e.l)) lostRound.set(e.l, Math.max(lostRound.get(e.l) ?? 0, e.r as number));
  }
  for (const [rid, r] of lostRound) place.set(rid, maxPlace + 100 - r);
  return place;
}

function bracketTeams(bracket: BracketRow[]): Set<number> {
  const s = new Set<number>();
  for (const e of bracket) {
    if (e.t1 != null) s.add(e.t1);
    if (e.t2 != null) s.add(e.t2);
  }
  return s;
}

function championKnown(bracket: BracketRow[]): boolean {
  return bracket.some((e) => e.p === 1 && e.w != null);
}

/** Order of a rule: smaller key = earlier pick. Null when the data cannot express the rule. */
function ruleKeys(
  rule: DraftOrderRuleName,
  pair: SeasonPair,
  playoff: Set<number> | null,
  toilet: "winner_first" | "loser_first",
): Map<number, Key> | null {
  const rosters = pair.prior.rosters;
  const keys = new Map<number, Key>();
  const recordKey = (r: PriorRoster): Key => [winPct(r), pointsFor(r)];

  if (rule === "reverse_record") {
    for (const r of rosters) keys.set(r.roster_id, [0, ...recordKey(r)]);
    return keys;
  }
  if (rule === "max_points") {
    if (rosters.some((r) => maxPoints(r) == null)) return null;
    for (const r of rosters) keys.set(r.roster_id, [0, maxPoints(r) as number]);
    return keys;
  }

  // The two bracket rules put non-playoff teams first and playoff teams after, worst finish first.
  const winners = pair.prior.winners_bracket;
  if (!playoff || playoff.size === 0 || !championKnown(winners)) return null;
  const wPlaces = bracketPlaces(winners);
  for (const r of rosters) {
    if (playoff.has(r.roster_id)) {
      const place = wPlaces.get(r.roster_id) ?? 0;
      keys.set(r.roster_id, [1, -place, ...recordKey(r)]);
    }
  }
  if (rule === "playoff_finish") {
    for (const r of rosters) if (!playoff.has(r.roster_id)) keys.set(r.roster_id, [0, ...recordKey(r)]);
    return keys;
  }
  // toilet_bowl: non-playoff teams by finish in the losers bracket.
  const losers = pair.prior.losers_bracket;
  if (!championKnown(losers)) return null;
  const lPlaces = bracketPlaces(losers);
  const inBracket = bracketTeams(losers);
  for (const r of rosters) {
    if (playoff.has(r.roster_id)) continue;
    if (!inBracket.has(r.roster_id)) {
      keys.set(r.roster_id, [0, 1000, ...recordKey(r)]); // not in the consolation bracket: after it
      continue;
    }
    const place = lPlaces.get(r.roster_id) ?? 999;
    keys.set(r.roster_id, [0, toilet === "winner_first" ? place : -place]);
  }
  return keys;
}

function cmp(a: Key, b: Key): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * For each slot, does the team that actually held it sit where the rule puts it?
 * Teams level on every key share a range of slots and any slot in it matches.
 * Returns match flags indexed by slot (1-based).
 */
function slotMatches(keys: Map<number, Key>, slotToRoster: Map<number, number>): Map<number, boolean> {
  const ids = [...keys.keys()].sort((a, b) => cmp(keys.get(a) as Key, keys.get(b) as Key));
  const range = new Map<number, [number, number]>();
  let i = 0;
  while (i < ids.length) {
    let j = i;
    while (j + 1 < ids.length && cmp(keys.get(ids[i]) as Key, keys.get(ids[j + 1]) as Key) === 0) j++;
    for (let k = i; k <= j; k++) range.set(ids[k], [i + 1, j + 1]);
    i = j + 1;
  }
  const out = new Map<number, boolean>();
  for (const [slot, rid] of slotToRoster) {
    const r = range.get(rid);
    out.set(slot, r != null && slot >= r[0] && slot <= r[1]);
  }
  return out;
}

interface Evaluation {
  rule: DraftOrderRuleName;
  matched: number;
  nonPlayoffOk: boolean;
  toilet?: "winner_first" | "loser_first";
}

function playoffSet(pair: SeasonPair): Set<number> | null {
  const fromBracket = bracketTeams(pair.prior.winners_bracket);
  if (fromBracket.size > 0) return fromBracket;
  const n = pair.prior.playoff_teams;
  if (!n || n <= 0) return null;
  return new Set(
    [...pair.prior.rosters]
      .sort((a, b) => cmp([-winPct(a), -pointsFor(a)], [-winPct(b), -pointsFor(b)]))
      .slice(0, n)
      .map((r) => r.roster_id),
  );
}

/** Evaluate one prior season and its draft. Null when the pair is unusable. */
export function evaluatePair(pair: SeasonPair): DraftOrderRuleResult | null {
  if (!isUsablePair(pair)) return null;
  const slotToRoster = slotsToPriorRosters(pair);
  const n = pair.prior.rosters.length;
  if (slotToRoster.size < Math.ceil(n * MIN_MAPPED_SHARE)) return null;

  const playoff = playoffSet(pair);
  const nonPlayoffCount = playoff ? n - playoff.size : n;
  const total = slotToRoster.size;
  if (playoff && nonPlayoffCount < MIN_NON_PLAYOFF_SLOTS) {
    return {
      rule: "unknown",
      basis: "no_match",
      season: pair.prior.season,
      total_slots: total,
      note: `Only ${nonPlayoffCount} of ${n} teams missed the playoffs, too few to tell the rules apart.`,
    };
  }
  // The non-playoff teams hold the first `nonPlayoffCount` slots under every rule; with no
  // playoff info at all every slot must match.
  const nonPlayoffSlots = playoff ? nonPlayoffCount : n;

  const evals: Evaluation[] = [];
  for (const rule of SPECIFICITY) {
    const variants: Array<"winner_first" | "loser_first"> = rule === "toilet_bowl" ? ["winner_first", "loser_first"] : ["winner_first"];
    for (const toilet of variants) {
      const keys = ruleKeys(rule, pair, playoff, toilet);
      if (!keys) continue;
      const flags = slotMatches(keys, slotToRoster);
      let matched = 0;
      let nonPlayoffOk = true;
      for (const [slot, ok] of flags) {
        if (ok) matched++;
        if (!ok && slot <= nonPlayoffSlots) nonPlayoffOk = false;
      }
      for (let s = 1; s <= nonPlayoffSlots; s++) if (!flags.has(s)) nonPlayoffOk = false;
      evals.push({ rule, matched, nonPlayoffOk, toilet: rule === "toilet_bowl" ? toilet : undefined });
    }
  }
  const detected = evals.filter((e) => e.nonPlayoffOk);
  if (detected.length === 0) {
    return { rule: "unknown", basis: "no_match", season: pair.prior.season, total_slots: total };
  }
  // The consolation variant that matches better stands for toilet_bowl.
  const best = Math.max(...detected.map((e) => e.matched));
  const top = detected.filter((e) => e.matched === best);
  const topRules = [...new Set(top.map((e) => e.rule))];
  const winner = SPECIFICITY.find((r) => topRules.includes(r)) as DraftOrderRuleName;
  const chosen = top.find((e) => e.rule === winner) as Evaluation;
  const others = topRules.filter((r) => r !== winner);
  const result: DraftOrderRuleResult = {
    rule: winner,
    basis: others.length > 0 ? "detected_tie" : "detected",
    season: pair.prior.season,
    matched_slots: best,
    total_slots: total,
  };
  if (others.length > 0) result.tied_with = others;
  if (chosen.toilet) result.toilet_bowl_order = chosen.toilet;
  return result;
}

/**
 * Pure entry point. `pairs` are prior seasons with the draft that followed each,
 * most recent first; the first usable one decides.
 */
export function detectDraftOrderRule(args: { pairs: SeasonPair[] }): DraftOrderRuleResult {
  let lastNoMatch: DraftOrderRuleResult | null = null;
  for (const pair of args.pairs) {
    let r: DraftOrderRuleResult | null = null;
    try {
      r = evaluatePair(pair);
    } catch (err) {
      console.error(`${TAG}:evaluate`, pair.prior.season, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
    if (!r) continue;
    if (r.basis === "detected" || r.basis === "detected_tie") return r;
    lastNoMatch = lastNoMatch ?? r;
  }
  return lastNoMatch ?? { rule: "unknown", basis: "no_history" };
}

/** What the loader needs from Sleeper. Tests pass a fixture-backed copy. */
export interface DraftOrderSource {
  getLeague(id: string): Promise<{ league_id: string; season?: string | null; previous_league_id?: string | null; settings?: Record<string, unknown> | null } | null>;
  getRosters(id: string): Promise<PriorRoster[]>;
  getLeagueDrafts(id: string): Promise<DraftLike[]>;
  getWinnersBracket(id: string): Promise<BracketRow[]>;
  getLosersBracket(id: string): Promise<BracketRow[]>;
}

export const sleeperSource: DraftOrderSource = {
  getLeague: (id) => getLeague(id) as ReturnType<DraftOrderSource["getLeague"]>,
  getRosters: (id) => getRosters(id) as Promise<PriorRoster[]>,
  getLeagueDrafts: (id) => getLeagueDrafts(id) as Promise<DraftLike[]>,
  getWinnersBracket,
  getLosersBracket,
};

/**
 * Walks `previous_league_id` up to MAX_STEPS seasons and stops at the first
 * season whose following rookie draft is usable. A league with no previous
 * season (first-season dynasty, keeper) returns unknown / no_history.
 */
export async function loadDraftOrderRule(args: {
  leagueId: string;
  source?: DraftOrderSource;
}): Promise<DraftOrderRuleResult> {
  const src = args.source ?? sleeperSource;
  let curId: string | null = args.leagueId;
  const pairs: SeasonPair[] = [];
  try {
    for (let step = 0; step < MAX_STEPS && curId; step++) {
      const cur = await src.getLeague(curId);
      if (!cur) {
        console.error(`${TAG}:fetch`, "league not found", curId);
        return { rule: "unknown", basis: "no_history", note: "league fetch failed" };
      }
      const priorId: string | null = cur.previous_league_id ?? null;
      if (!priorId) break;
      const [prior, priorRosters, curDrafts, curRosters, winners, losers] = await Promise.all([
        src.getLeague(priorId),
        src.getRosters(priorId),
        src.getLeagueDrafts(curId),
        src.getRosters(curId),
        src.getWinnersBracket(priorId),
        src.getLosersBracket(priorId),
      ]);
      if (!prior || priorRosters.length === 0) {
        console.error(`${TAG}:fetch`, "prior season missing", priorId);
        break;
      }
      const priorSeason = String(prior.season ?? "");
      for (const d of curDrafts) {
        pairs.push({
          prior: {
            season: priorSeason,
            rosters: priorRosters,
            winners_bracket: winners,
            losers_bracket: losers,
            playoff_teams: typeof prior.settings?.playoff_teams === "number" ? (prior.settings.playoff_teams as number) : null,
          },
          draft: d,
          draft_rosters: curRosters,
        });
      }
      const usable = pairs.some(isUsablePair);
      if (usable) break;
      curId = priorId;
    }
  } catch (err) {
    console.error(`${TAG}:fetch`, args.leagueId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return { rule: "unknown", basis: "no_history", note: "fetch failed" };
  }
  return detectDraftOrderRule({ pairs });
}

const RULE_TTL_MS = 6 * 60 * 60 * 1000;
const ruleCache = new Map<string, { at: number; result: Promise<DraftOrderRuleResult> }>();

/**
 * The league's draft-order rule, once per league per process (6 hours).
 * A league with no previous season, or a redraft league (no rookie draft),
 * reads unknown / no_history without a fetch. `buildStrategySnapshot` calls
 * this, so every surface built on `buildLeagueContext` carries the same rule
 * on `snapshot.draft_order` (#786).
 */
export function draftOrderRuleFor(league: {
  league_id: string;
  previous_league_id?: string | null;
  settings?: Record<string, unknown> | null;
}): Promise<DraftOrderRuleResult> {
  if (!league.previous_league_id || league.settings?.type === 0) {
    return Promise.resolve({ rule: "unknown", basis: "no_history" });
  }
  const hit = ruleCache.get(league.league_id);
  if (hit && Date.now() - hit.at < RULE_TTL_MS) return hit.result;
  const result = loadDraftOrderRule({ leagueId: league.league_id });
  ruleCache.set(league.league_id, { at: Date.now(), result });
  return result;
}
