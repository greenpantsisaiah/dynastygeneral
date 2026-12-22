import {
  getLeague,
  getLeagueUsers,
  getMatchups,
  getNflState,
  getRosters,
  getTradedPicks,
  getUserByUsername,
  type SleeperLeague,
  type SleeperRoster,
  type SleeperLeagueUser,
} from "@/lib/sleeper";
import {
  formatPlayerShort,
  humanize,
  nflRoomContextOrNone,
  resolvePlayers,
  type HumanPlayer,
} from "@/lib/players/cache";
import type { SleeperPlayer } from "@/lib/sleeper/schemas";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import {
  buildLeagueProfile,
  type LeagueProfile,
  type TeamProfile,
} from "./opponent";
import { resolveDraftState } from "@/lib/sleeper/draft-state";
import {
  buildLeagueContext,
  summarizeStrategy,
  type StrategyRead,
} from "./league-context";
import { scoringValueByIds } from "@/lib/players/value-mode";
import { valueSetFor } from "@/lib/players/values";
import {
  buildFormatRulesFromRosterPositions,
  buildPickPricing,
  enumerateAllLeaguePicks,
  PRICING_SCALE_NOTE,
  type FormatRules,
  type TradePricing,
} from "./llm-contract";
import { SUPERFLEX_PICK_MULTIPLIER } from "@/lib/players/future-picks";
import {
  resolveInflections,
  type InflectionContext,
} from "./inflection";
import { resolveEnrichedPlayers } from "@/lib/players/enriched-player";
import {
  analyzeLeagueRead,
  analyzeOpponentPickQuality,
  type LeagueRead,
  type OpponentRosterSnapshot,
} from "@/lib/strategy/league-read";
import type { Position } from "@/lib/strategy/archetypes/schema";

/**
 * Decision context: everything the engine needs to reason over a single
 * decision moment, in a small, model-legible shape.
 */

export type DecisionContext = {
  league: {
    id: string;
    name: string;
    season: string;
    status: string | null;
    total_rosters: number;
    roster_positions: string[];
    scoring_highlights: string[];
    /** The league's raw scoring_settings: Sleeper stat lines are scored with it (leagueStatPoints), never a default points field. */
    scoring_settings?: Record<string, unknown>;
    is_superflex: boolean;
    format_type: "dynasty" | "keeper" | "redraft" | "unknown";
    // Operational rules derived from format + roster_positions via
    // buildFormatRulesFromRosterPositions. Single source of truth in
    // llm-contract.ts; mirrors the Coach + briefings shape so the same
    // SYSTEM_PROMPT hard rules ("never claim a position 'doesn't start'
    // without checking format_rules") fire correctly here too.
    format_rules: FormatRules;
  };
  nfl: { season: string; week: number; season_type: string } | null;
  me: {
    sleeper_user_id: string | null;
    username: string | null;
    display_name: string | null;
    team_name: string;
    roster_id: number | null;
    record: { wins: number; losses: number; ties: number; fpts: number } | null;
    standing_rank: number | null;
    // Strategy read from the CANONICAL engine outputs (computeWindows +
    // rankArchetypes), derived by summarizeStrategy. Replaced the old
    // inferStrategyFromRoster parallel heuristic so the decision
    // endpoints read the same strategy the board and Coach do (closes
    // Leak 2 in ARCHITECTURE_UNIFICATION_PLAN.md).
    strategy: StrategyRead;
    roster: HumanPlayer[];
    starters: HumanPlayer[];
    headline: string[];
  };
  league_profile: LeagueProfile;
  traded_picks_summary: string;
  // Trade pricing context. Single shape across all LLM endpoints
  // (Coach, decisions, briefings) defined in llm-contract.ts. The
  // SYSTEM_PROMPT trade rules require this; without it the LLM
  // freelances trade math (the 6.2-for-4.3 failure that triggered
  // the contract's existence).
  pricing: TradePricing;
  // Inflection-window bifurcations for the user's roster players. Per
  // the 2026-05-07 statistical-architecture decision: when a player is
  // in an inflection window (aging cliff, post-injury return, rookie
  // debut, etc.), the conditional outcome distribution is bimodal.
  // We surface the bifurcation (Story A / B with probabilities,
  // signal scorecard, named comparators) instead of a single point
  // estimate. Coach is required to lead with the bifurcation when an
  // inflection is active.
  // Keyed by player_id; only roster players in at least one window
  // appear here. Empty object when nothing is active.
  inflections: Record<string, InflectionContext>;
  // League read: in-draft trade leverage + structural-constraint
  // guardrails + trade-window timing. Computed from existing
  // league_profile dynamics + user roster + format rules.
  // Per the 2026-05-07 chat-gap diagnostic: founder repeatedly chats
  // Coach for this synthesis. We now compute it server-side and pass
  // to the LLM so Coach auto-leads with it. UI surface deferred.
  league_read: LeagueRead | null;
};

export type ContextInputs = {
  leagueId: string;
  sleeperUsername?: string | null;
};

export async function assembleContext(
  inputs: ContextInputs,
): Promise<DecisionContext> {
  const { leagueId, sleeperUsername } = inputs;

  const [league, rosters, users, nflState, tradedPicks] = await Promise.all([
    getLeague(leagueId),
    getRosters(leagueId),
    getLeagueUsers(leagueId),
    getNflState(),
    getTradedPicks(leagueId),
  ]);

  if (!league) throw new Error(`League ${leagueId} not found`);

  const username = sleeperUsername?.trim().replace(/^@/, "") ?? "";
  const me = username ? await getUserByUsername(username) : null;

  // Collect all player ids from all rosters and resolve once
  const allIds = new Set<string>();
  for (const r of rosters) {
    for (const id of r.players ?? []) allIds.add(id);
  }
  const playersMap = await resolvePlayers([...allIds]);

  const userByRoster = buildUserByRosterMap(rosters, users);

  const myRoster = me
    ? rosters.find((r) => isRosterOwnedBy(r, me.user_id)) ?? null
    : null;
  const myUser = me ? users.find((u) => u.user_id === me.user_id) ?? null : null;

  const totalRosters = league.total_rosters ?? rosters.length;
  const profile = buildLeagueProfile({
    rosters,
    users: userByRoster,
    players: playersMap,
    totalRosters,
  });

  // Canonical strategy read. Build the SAME snapshot the hub and Coach
  // build (real draft state, lastSeasonStats + projections enrichment),
  // run the canonical strategy engine (rankArchetypes + computeWindows),
  // and summarize. Replaces the inferStrategyFromRoster parallel
  // heuristic that ran with currentPickNo: null (Leak 2 / Leak 3).
  // Best-effort: a snapshot failure degrades to an undetermined read
  // rather than failing the whole decision endpoint.
  let strategy: StrategyRead = summarizeStrategy([], null);
  let strategyContext: Awaited<ReturnType<typeof buildLeagueContext>> | null =
    null;
  try {
    const draftState = await resolveDraftState(
      leagueId,
      me?.user_id ?? null,
    );
    strategyContext = await buildLeagueContext({
      league,
      rosters,
      users,
      draftState,
      mySleeperUserId: me?.user_id ?? null,
    });
    strategy = summarizeStrategy(
      strategyContext.ranked,
      strategyContext.windows,
    );
  } catch (err) {
    console.error(
      "[assembleContext:strategy]",
      err instanceof Error ? `${err.message}\n${err.stack}` : err,
    );
  }
  // Draft-state-aware fields for the league read (closes the
  // currentPickNo: null half of Leak 2). Null outside an active draft.
  const snapDraft = strategyContext?.snapshot.draft ?? null;
  const isActiveDraft =
    snapDraft != null &&
    (snapDraft.status === "drafting" || snapDraft.status === "paused");
  const currentPickNo = isActiveDraft ? snapDraft.next_pick_no ?? null : null;
  const userPicksRemaining = isActiveDraft
    ? snapDraft.my_pick_schedule?.length ?? null
    : null;
  const draftRounds = snapDraft?.rounds ?? 0;

  const myRosterHumans = myRoster
    ? humansFrom(myRoster.players ?? [], playersMap)
    : [];
  const myStarters = myRoster
    ? humansFrom(myRoster.starters ?? [], playersMap)
    : [];

  const rankForRoster = (rosterId: number | null) =>
    rosterId == null
      ? null
      : profile.teams.find((t) => t.roster_id === rosterId)?.standing_rank ?? null;

  const recordForRoster = (rosterId: number | null) => {
    if (rosterId == null) return null;
    const t = profile.teams.find((p) => p.roster_id === rosterId);
    return t ? t.record : null;
  };

  const scoringHighlights = describeScoring(league);
  const isSuperflex = (league.roster_positions ?? []).some(
    (p) => p === "SUPER_FLEX" || p === "SUPERFLEX" || p === "SF",
  );

  const teamName =
    (myUser?.metadata as Record<string, unknown> | null | undefined)
      ?.team_name ??
    myUser?.display_name ??
    me?.display_name ??
    "Your team";

  // Derive operational format rules via the single source of truth
  // (llm-contract.ts). Mirrors the Coach + briefings shape so the
  // SYSTEM_PROMPT hard rules ("never claim 'doesn't start' without
  // checking format_rules") fire correctly here too.
  const rosterPositions = league.roster_positions ?? [];
  // Read keeper info from Sleeper league.settings (passthrough on the
  // schema). Per Sleeper convention: type 0=redraft, 1=keeper,
  // 2=dynasty. max_keepers populates only on keeper leagues.
  const settingsRaw = (league.settings ?? {}) as Record<string, unknown>;
  const settingsType =
    typeof settingsRaw["type"] === "number"
      ? (settingsRaw["type"] as number)
      : 2;
  const leagueType: "redraft" | "keeper" | "dynasty" =
    settingsType === 0
      ? "redraft"
      : settingsType === 1
        ? "keeper"
        : "dynasty";
  const maxKeepers =
    leagueType === "keeper" && typeof settingsRaw["max_keepers"] === "number"
      ? (settingsRaw["max_keepers"] as number)
      : null;
  const formatRules = buildFormatRulesFromRosterPositions({
    rosterPositions,
    scoringHighlights,
    isSuperflex,
    leagueType,
    maxKeepers,
    leagueSettings: settingsRaw,
  });

  // Player values for every rostered player across the league, resolved
  // against FantasyCalc (KTC-equivalent) for this format. Cached
  // server-side so this is at most one upstream fetch per format per
  // 24h. The full pool covers any trade discussion: user's roster +
  // every potential counterparty's roster.
  //
  // Pick prices come from buildPickPricing below (current-draft slots
  // only while that draft is ahead or live; future rookie picks always).
  const isPpr =
    scoringHighlights.some((s) => /\bPPR\b/i.test(s)) &&
    !scoringHighlights.some((s) => /half/i.test(s));
  const isHalfPpr = scoringHighlights.some((s) => /half.?PPR/i.test(s));
  const isTePremium = scoringHighlights.some((s) =>
    /TE.?premium|TEP/i.test(s),
  );
  // Trade-pricing player_values through the ONE value seam. Reuse the priced
  // pool's value map (a superset of allIds) when the strategy context built,
  // so there is no second FantasyCalc fetch and the price the LLM quotes is
  // the same scoring value the board ranks on. The scalar `value` flows
  // through `scoringValueFor` (market in shadow, rubric on flip); the market
  // RANK fields (overall_rank / position_rank) stay FantasyCalc because they
  // are a market-structure read, not the scoring scalar.
  const { valueById: tradeValueById, valueMap: playerValueMap } =
    await scoringValueByIds({
      ids: [...allIds],
      valueMap: strategyContext?.pricedPool.valueMap,
      isSuperflex,
      isPpr,
      isHalfPpr,
      isTePremium,
      // The same market the priced pool used (incident #965).
      valueSet:
        strategyContext?.pricedPool.valueSet ??
        valueSetFor({ league_type: leagueType, league_settings: { best_ball: settingsRaw["best_ball"] === 1 } }),
    });
  const playerValuesRecord: TradePricing["player_values"] = {};
  for (const id of allIds) {
    const v = playerValueMap.get(id);
    if (!v) continue;
    playerValuesRecord[id] = {
      value: tradeValueById[id] ?? v.value,
      overall_rank: v.overall_rank,
      position_rank: v.position_rank,
    };
  }

  // Inflection-window resolution for the user's roster. Routed through
  // the canonical EnrichedPlayer resolver so this path consumes the
  // same inflection_inputs build the hub does (closing the audit's
  // Leak 4: the prior call passed only 2 args, leaving the other 8
  // optional inflection inputs as null even when the underlying maps
  // existed). Roster context = every rostered human across the league
  // so the successor / position-room signals fire when a displacing
  // rookie sits on a different fantasy roster.
  const allRosteredHumans = [...allIds]
    .map((id) => playersMap.get(id))
    .filter((p): p is SleeperPlayer => !!p)
    .map((p) => humanize(p));
  const myRosterIds = myRosterHumans.map((p) => p.id);
  const inflections: Record<string, InflectionContext> = {};
  if (myRosterIds.length > 0) {
    const enrichedByPlayerId = await resolveEnrichedPlayers({
      playerIds: myRosterIds,
      playersMap,
      rosterContext: allRosteredHumans,
      nflRoomContext: await nflRoomContextOrNone(),
      // Decision-endpoint context does not have prev-season /stats or
      // careerUsage wired today; the resolver flags those gaps in the
      // EnrichedPlayer.missing list (graceful degrade).
    });
    for (const id of myRosterIds) {
      const enriched = enrichedByPlayerId.get(id);
      if (!enriched?.inflection_inputs) continue;
      const resolved = resolveInflections(enriched.inflection_inputs);
      if (resolved) inflections[id] = resolved;
    }
  }

  // League read: synthesize trade-leverage opportunities + structural
  // guardrails + trade-window timing from existing league_profile
  // dynamics + user roster + format rules.
  const userPositionCounts: Record<Position, number> = {
    QB: 0,
    RB: 0,
    WR: 0,
    TE: 0,
    K: 0,
    DST: 0,
  };
  const userPlayerValuesByPosition: Record<
    Position,
    Array<{ player_id: string; player_name: string; value: number }>
  > = { QB: [], RB: [], WR: [], TE: [], K: [], DST: [] };
  for (const p of myRosterHumans) {
    const pos = (p.position ?? "").toUpperCase() as Position;
    if (
      pos !== "QB" &&
      pos !== "RB" &&
      pos !== "WR" &&
      pos !== "TE" &&
      pos !== "K" &&
      pos !== "DST"
    ) {
      continue;
    }
    userPositionCounts[pos] = (userPositionCounts[pos] ?? 0) + 1;
    const v = playerValueMap.get(p.id);
    if (v && typeof v.value === "number") {
      userPlayerValuesByPosition[pos].push({
        player_id: p.id,
        player_name: p.name,
        value: v.value,
      });
    }
  }
  // Build per-opponent roster snapshots so the league-read analyzer
  // can name specific KTC-valued assets ("Bijan Robinson (KTC 87)")
  // instead of generic prose ("their best RB"). Per the 2026-05-07
  // founder ask: Coach output should name actual players when
  // proposing trade asks.
  const opponentRosters: Map<number, OpponentRosterSnapshot> = new Map();
  for (const r of rosters) {
    if (myRoster && r.roster_id === myRoster.roster_id) continue;
    const oppHumans = humansFrom(r.players ?? [], playersMap);
    const byPos: Record<
      Position,
      Array<{ player_id: string; player_name: string; value: number }>
    > = { QB: [], RB: [], WR: [], TE: [], K: [], DST: [] };
    for (const p of oppHumans) {
      const pos = (p.position ?? "").toUpperCase() as Position;
      if (
        pos !== "QB" &&
        pos !== "RB" &&
        pos !== "WR" &&
        pos !== "TE" &&
        pos !== "K" &&
        pos !== "DST"
      ) {
        continue;
      }
      const v = playerValueMap.get(p.id);
      if (v && typeof v.value === "number") {
        byPos[pos].push({
          player_id: p.id,
          player_name: p.name,
          value: v.value,
        });
      }
    }
    for (const pos of ["QB", "RB", "WR", "TE", "K", "DST"] as Position[]) {
      byPos[pos].sort((a, b) => b.value - a.value);
    }
    opponentRosters.set(r.roster_id, {
      roster_id: r.roster_id,
      player_values_by_position: byPos,
    });
  }

  // Pick-quality / sophistication signals are computed by the hub
  // server component (it has the LeagueSnapshot which carries
  // draft.picks_made). assembleContext does not have picks_made
  // wired through here yet (resolveDraftState lives elsewhere); a
  // future plumb-through will pass pickQuality into the league_read
  // for Coach. For now, Coach gets league_read WITHOUT pick-quality;
  // hub UI gets it via buildLeagueReadFromSnapshot.
  // Reference to analyzeOpponentPickQuality kept so the import
  // graph stays warm and the function is type-checked.
  void analyzeOpponentPickQuality;

  const league_read = analyzeLeagueRead({
    profile,
    formatRules,
    userState: {
      position_counts: userPositionCounts,
      player_values_by_position: userPlayerValuesByPosition,
    },
    myRosterId: myRoster?.roster_id ?? null,
    opponentRosters,
    // Real draft state from the canonical snapshot (closes the
    // currentPickNo: null half of Leak 2). Null outside active draft.
    currentPickNo,
    userPicksRemaining,
    totalRosters,
    rounds: draftRounds,
  });

  const pickPricing = await buildPickPricing({
    draftStatus: snapDraft?.status ?? null,
    season: league.season,
    leagueType: classifyFormat(league),
    isSuperflex,
    isPpr,
    isHalfPpr,
    scoredById: Object.fromEntries(Object.entries(playerValuesRecord).map(([id, v]) => [id, v.value])),
    picksToPrice: enumerateAllLeaguePicks(totalRosters, 8),
  });

  return {
    league: {
      id: league.league_id,
      name: league.name,
      season: league.season,
      status: league.status ?? null,
      total_rosters: totalRosters,
      roster_positions: rosterPositions,
      scoring_highlights: scoringHighlights,
      scoring_settings: (league.scoring_settings ?? undefined) as Record<string, unknown> | undefined,
      is_superflex: isSuperflex,
      format_type: classifyFormat(league),
      format_rules: formatRules,
    },
    nfl: nflState
      ? {
          season: nflState.season,
          week: nflState.week,
          season_type: nflState.season_type,
        }
      : null,
    me: {
      sleeper_user_id: me?.user_id ?? null,
      username: me?.username ?? null,
      display_name: me?.display_name ?? null,
      team_name: String(teamName),
      roster_id: myRoster?.roster_id ?? null,
      record: recordForRoster(myRoster?.roster_id ?? null),
      standing_rank: rankForRoster(myRoster?.roster_id ?? null),
      strategy,
      roster: myRosterHumans,
      starters: myStarters,
      headline: myRosterHumans
        .filter((p) => !!p.position)
        .slice(0, 8)
        .map(formatPlayerShort),
    },
    league_profile: profile,
    traded_picks_summary: summarizeTradedPicks(tradedPicks, profile.teams),
    pricing: {
      scale_note: PRICING_SCALE_NOTE,
      fairness_band_pct: 15,
      player_values_present: playerValueMap.size > 0,
      player_value_count: playerValueMap.size,
      player_values: playerValuesRecord,
      // Current-draft slots (only while that draft is ahead or live) and
      // future rookie picks on the player scale, from the one pick pricer
      // Coach reads too. 2026-05-05: without counterparty picks priced the
      // LLM bracketed and guessed; 2026-12-10: in season it priced future
      // picks off the startup curve, so in-season slots are not shipped.
      ...pickPricing,
      sf_pick_multiplier: isSuperflex ? SUPERFLEX_PICK_MULTIPLIER : 1.0,
    },
    inflections,
    league_read,
  };
}

function buildUserByRosterMap(
  rosters: SleeperRoster[],
  users: SleeperLeagueUser[],
): Map<number, { name: string }> {
  const byUserId = new Map<string, SleeperLeagueUser>();
  for (const u of users) byUserId.set(u.user_id, u);
  const out = new Map<number, { name: string }>();
  for (const r of rosters) {
    if (!r.owner_id) continue;
    const u = byUserId.get(r.owner_id);
    if (!u) continue;
    const meta = (u.metadata ?? {}) as Record<string, unknown>;
    const name =
      (typeof meta.team_name === "string" && meta.team_name) ||
      u.display_name ||
      `Team ${r.roster_id}`;
    out.set(r.roster_id, { name });
  }
  return out;
}

function humansFrom(
  ids: readonly string[],
  players: Map<string, SleeperPlayer>,
): HumanPlayer[] {
  return ids
    .map((id) => players.get(id))
    .filter((p): p is SleeperPlayer => !!p)
    .map(humanize);
}

function describeScoring(league: SleeperLeague): string[] {
  const s = league.scoring_settings ?? {};
  const out: string[] = [];
  const rec = numOrNull(s.rec);
  if (rec === 1) out.push("Full PPR");
  else if (rec === 0.5) out.push("Half PPR");
  else if (rec === 0) out.push("Standard (no PPR)");
  else if (rec != null) out.push(`${rec} PPR`);

  const recTE = numOrNull(s.bonus_rec_te);
  if (recTE && recTE > 0) out.push(`TE premium +${recTE}/rec`);

  const passTd = numOrNull(s.pass_td);
  if (passTd === 6) out.push("6-point pass TDs");
  else if (passTd === 4) out.push("4-point pass TDs");

  return out;
}

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function classifyFormat(
  league: SleeperLeague,
): "dynasty" | "keeper" | "redraft" | "unknown" {
  const t = league.settings?.type;
  if (t === 2) return "dynasty";
  if (t === 1) return "keeper";
  if (t === 0) return "redraft";
  return "unknown";
}

function summarizeTradedPicks(
  picks: Array<{ season: string; round: number; roster_id: number; owner_id: number }>,
  teams: TeamProfile[],
): string {
  if (picks.length === 0) return "No traded picks recorded.";
  // Net picks per roster_id: +1 acquired, -1 given up
  const net = new Map<number, number>();
  for (const p of picks) {
    net.set(p.owner_id, (net.get(p.owner_id) ?? 0) + 1);
    net.set(p.roster_id, (net.get(p.roster_id) ?? 0) - 1);
  }
  const lines: string[] = [];
  for (const t of teams) {
    const n = net.get(t.roster_id) ?? 0;
    if (n !== 0) {
      lines.push(`${t.owner_name}: ${n > 0 ? "+" : ""}${n} picks`);
    }
  }
  return lines.length === 0 ? "Balanced (no net movement)." : lines.join("; ");
}

// ── Prompt-friendly rendering ─────────────────────────────────────────────

/**
 * Render the context as a compact markdown block for inclusion in the
 * model's user message. Kept short and scannable. The model doesn't need
 * prose, just structured facts.
 */
export function renderContextForPrompt(ctx: DecisionContext): string {
  const lines: string[] = [];
  lines.push(`## League`);
  lines.push(
    `- ${ctx.league.name} (${ctx.league.season}) · ${ctx.league.format_type}${
      ctx.league.is_superflex ? " · SUPERFLEX" : ""
    } · ${ctx.league.total_rosters} teams · ${ctx.league.status ?? ""}`.trim(),
  );
  if (ctx.league.scoring_highlights.length) {
    lines.push(`- Scoring: ${ctx.league.scoring_highlights.join(", ")}`);
  }
  if (ctx.league.roster_positions.length) {
    lines.push(`- Roster: ${ctx.league.roster_positions.join(", ")}`);
  }
  // Format rules. CHECK THIS before claiming "X doesn't start" or
  // similar position-availability claims. Per SYSTEM_PROMPT hard rule.
  const fr = ctx.league.format_rules;
  lines.push(
    `- Starter maxes: QB=${fr.qb_starters_max}${fr.second_qb_starts ? " (SF: 2nd QB STARTS)" : ""}, RB=${fr.rb_starters_max}, WR=${fr.wr_starters_max}, TE=${fr.te_starters_max}${fr.te_premium ? " (TE-premium scoring)" : ""}`,
  );
  // Trade pricing scale note + sample of top values from the user's
  // roster to anchor the LLM's number sense for THIS format.
  if (ctx.pricing.player_values_present) {
    lines.push(`- Trade pricing: ${ctx.pricing.scale_note}`);
    const myRosterValues = ctx.me.roster
      .map((p) => ({ id: p.id, name: p.name, ...ctx.pricing.player_values[p.id] }))
      .filter((p) => typeof p.value === "number")
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
      .slice(0, 5);
    if (myRosterValues.length > 0) {
      lines.push(
        `  · Your roster anchors (KTC-equiv 0-100): ${myRosterValues.map((p) => `${p.name} ${p.value}`).join(", ")}`,
      );
    }
    if (ctx.pricing.future_pick_values.length > 0) {
      lines.push(
        `  · Future rookie picks (same 0-100 scale, already priced for the year out): ${ctx.pricing.future_pick_values.map((p) => `${p.pick} ${p.value}`).join(", ")}`,
      );
    }
  } else {
    lines.push(
      `- Trade pricing: NOT AVAILABLE this turn. Per system rule, do not propose specific numeric trades; describe ask SHAPES instead.`,
    );
  }
  if (ctx.nfl) {
    lines.push(
      `- NFL: ${ctx.nfl.season} · ${ctx.nfl.season_type} · Week ${ctx.nfl.week}`,
    );
  }

  lines.push(``);
  lines.push(`## You`);
  lines.push(
    `- ${ctx.me.team_name}${
      ctx.me.username ? ` (@${ctx.me.username})` : ""
    }${
      ctx.me.standing_rank
        ? ` · rank ${ctx.me.standing_rank}/${ctx.league.total_rosters}`
        : ""
    }`,
  );
  if (ctx.me.record) {
    lines.push(
      `- Record: ${ctx.me.record.wins}-${ctx.me.record.losses}${
        ctx.me.record.ties ? `-${ctx.me.record.ties}` : ""
      } · ${ctx.me.record.fpts.toFixed(1)} fpts`,
    );
  }
  lines.push(
    `- Strategy read (engine windows + archetype lean): ${ctx.me.strategy.state} (${Math.round(
      ctx.me.strategy.confidence * 100,
    )}% confidence)`,
  );
  if (ctx.me.strategy.signals.length) {
    for (const s of ctx.me.strategy.signals) lines.push(`  · ${s}`);
  }
  if (ctx.me.headline.length) {
    lines.push(`- Roster highlights:`);
    for (const h of ctx.me.headline) lines.push(`  · ${h}`);
  }

  // Inflection-window bifurcations on roster players. Per the
  // 2026-05-07 statistical-architecture decision: when a roster player
  // is in an aging cliff / rookie debut / post-injury window, the
  // outcome distribution is bimodal. Coach must NOT collapse to a
  // single point estimate; lead with the bifurcation and the
  // signal scorecard.
  const inflectionEntries = Object.entries(ctx.inflections);
  if (inflectionEntries.length > 0) {
    lines.push(``);
    lines.push(`## Inflection-window bifurcations on your roster`);
    lines.push(
      `- These players are in HIGH-VARIANCE moments where the outcome distribution is bimodal. Do NOT recommend a single point estimate; lead with Story A vs Story B framing, cite the scorecard signals by name, and let the user weigh the bifurcation.`,
    );
    for (const [, ctx2] of inflectionEntries) {
      for (const r of ctx2.resolutions) {
        lines.push(``);
        lines.push(
          `### ${ctx2.player_name} (${ctx2.position}) · ${r.window.replace(/_/g, " ")}`,
        );
        lines.push(`- ${r.headline}`);
        lines.push(
          `- Calibration: ${r.confidence_summary.text}`,
        );
        // A decided rookie season has no odds; its headline says where it ended (#797).
        if (r.p_story_a != null && r.p_story_b != null) {
          lines.push(`- Story A "${r.story_a_label}" probability: ${Math.round(r.p_story_a * 100)}%`);
          lines.push(`- Story B "${r.story_b_label}" probability: ${Math.round(r.p_story_b * 100)}%`);
        }
        lines.push(`- Scorecard:`);
        for (const s of r.signals) {
          const arrow =
            s.direction === "story_a"
              ? "(A)"
              : s.direction === "story_b"
                ? "(B)"
                : s.direction === "neutral"
                  ? "(neutral)"
                  : "(data missing)";
          lines.push(
            `  · [${s.confidence}] ${s.name} ${arrow}: ${s.observation ?? "n/a"}`,
          );
        }
        const aComps = r.comparators.filter((c) => c.story === "a");
        const bComps = r.comparators.filter((c) => c.story === "b");
        if (aComps.length > 0) {
          lines.push(
            `- Story A comparators: ${aComps.map((c) => `${c.player} ${c.year ?? ""} (${c.outcome_summary})`).join("; ")}`,
          );
        }
        if (bComps.length > 0) {
          lines.push(
            `- Story B comparators: ${bComps.map((c) => `${c.player} ${c.year ?? ""} (${c.outcome_summary})`).join("; ")}`,
          );
        }
      }
    }
  }

  // League read: trade-leverage synthesis, structural constraints,
  // trade-window timing. Surfaced before "League dynamics" so Coach
  // sees the synthesized strategic frame before the raw dynamics
  // categories. Per the 2026-05-07 chat-gap diagnostic: founder
  // repeatedly chats Coach for this; the data was always there but
  // never auto-led with.
  if (ctx.league_read) {
    const lr = ctx.league_read;
    lines.push(``);
    lines.push(`## League read (trade leverage + structural strategy)`);
    lines.push(`- ${lr.headline}`);
    if (lr.top_leverage_opportunities.length > 0) {
      lines.push(`- Top trade leverage targets:`);
      for (const op of lr.top_leverage_opportunities) {
        lines.push(
          `  · ${op.opponent_name} (${op.opponent_panic_label}, leverage score ${op.leverage_score}/100)`,
        );
        lines.push(`    Send: ${op.send_position}. Asset hint: ${op.send_asset_hint}.`);
        lines.push(
          `    Receive: ${op.receive_position ?? "TBD"}. Asset hint: ${op.receive_asset_hint}.`,
        );
        if (op.receive_asset_candidates.length > 0) {
          lines.push(
            `    Specific named targets on their roster: ${op.receive_asset_candidates
              .map((c) => `${c.player_name} (KTC ${c.ktc_value})`)
              .join(", ")}.`,
          );
        }
        if (op.opponent_softness_signals.length > 0) {
          lines.push(
            `    Softness signals: ${op.opponent_softness_signals.slice(0, 3).join("; ")}.`,
          );
        }
        lines.push(`    Framing: ${op.framing_one_liner}`);
      }
    }
    for (const c of lr.structural_constraints) {
      // Ship the structured fields so Coach can reason on the
      // research-grounded conditional (unrecoverable_severity AND
      // early_round_pick_equity AND a real gap), not on a binary.
      // The Coach system prompt's structural_constraints rule
      // binds on these field names directly.
      lines.push(
        `- Structural state: positions_unfilled=[${c.positions_unfilled.join(", ") || "none"}], total_starter_gap=${c.total_starter_gap}, picks_remaining=${c.picks_remaining ?? "unknown"}, unrecoverable_severity=${c.unrecoverable_severity}, early_round_pick_equity=${c.early_round_pick_equity}, is_active=${c.is_active}`,
      );
      lines.push(`  Read: ${c.guardrail_message}`);
    }
    if (lr.trade_window) {
      lines.push(`- Trade window: ${lr.trade_window.message}`);
    }
  }

  lines.push(``);
  lines.push(`## League dynamics`);
  const dyn = ctx.league_profile.dynamics;
  lines.push(
    `- Trade counterparties: ${nameList(dyn.trade_counterparties, ctx.league_profile.teams) || "none"}`,
  );
  lines.push(
    `- Non-buyers: ${nameList(dyn.non_buyers, ctx.league_profile.teams) || "none"}`,
  );
  lines.push(
    `- Tilted buyers: ${nameList(dyn.tilted_buyers, ctx.league_profile.teams) || "none"}`,
  );

  lines.push(``);
  lines.push(`## Teams`);
  for (const t of ctx.league_profile.teams) {
    const rec = `${t.record.wins}-${t.record.losses}${
      t.record.ties ? `-${t.record.ties}` : ""
    }`;
    const pain =
      t.pain_points.length > 0 ? ` · pain: ${t.pain_points.join(", ")}` : "";
    const strong =
      t.strengths.length > 0 ? ` · strengths: ${t.strengths.join(", ")}` : "";
    lines.push(
      `- ${t.owner_name} [${t.label}] · ${rec} · QB${t.counts.QB}/RB${t.counts.RB}/WR${t.counts.WR}/TE${t.counts.TE}${strong}${pain}`,
    );
    if (t.headline_players.length) {
      lines.push(`  · ${t.headline_players.slice(0, 3).join(" | ")}`);
    }
  }

  lines.push(``);
  lines.push(`## Traded picks (net)`);
  lines.push(`- ${ctx.traded_picks_summary}`);

  return lines.join("\n");
}

function nameList(ids: number[], teams: TeamProfile[]): string {
  return ids
    .map((id) => teams.find((t) => t.roster_id === id)?.owner_name ?? String(id))
    .join(", ");
}
