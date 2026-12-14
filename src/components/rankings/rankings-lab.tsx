"use client";

/**
 * Unified Rankings Lab. Renders all 8 engine dials with tier-gated
 * manipulation, the algorithm/equation centerpiece, and the
 * reranking table on one page.
 *
 * Dial groups:
 *   - Ranking dials (3, always usable): Youth, Bellcow, Continuity.
 *     These directly move the ranking table on this page.
 *   - Engine dials (5, sign-in required): Horizon, Rookie tilt, Risk
 *     tolerance, Trade aggression, Consensus lean. These shape Coach
 *     and Decision-card behavior across the product but do not yet
 *     change the visible ranking on this page.
 *
 * State persistence:
 *   - Signed-in: dial state mirrors the user's JudgmentProfile in
 *     Supabase via debounced POST to /api/soundboard/profile.
 *   - Anonymous: dial state persisted to localStorage in the same
 *     shape so a returning visitor sees their last tune.
 *
 * The algorithm equation reads only the 3 ranking dials (since the
 * other 5 do not affect the table). A small line below the equation
 * tells the signed-in user that the engine dials shape other product
 * surfaces. Locked dials render with a "sign in to unlock" badge for
 * the public tier.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { RankedPlayer, RankedPool } from "@/lib/rankings/build";
import { DIAL_METHODOLOGY } from "@/lib/rankings/methodology";
import {
  computeWhyBreakdown,
  type WhyBreakdown,
  type WhyComponent,
} from "@/lib/rankings/why-breakdown";
import { AlgorithmEquation } from "@/components/rankings/algorithm-equation";
import {
  DIAL_SPECS,
  defaultProfile,
  type DialId,
  type DialValue,
  type JudgmentProfile,
} from "@/lib/lab/dial-types";
import {
  PRESET_BY_ID,
  PRESETS,
  detectActivePreset,
} from "@/lib/lab/presets";
import { deriveDoctrine, formatDoctrineLine } from "@/lib/lab/doctrine";

// Dials that affect the visible /rankings table. Seven of the eight
// dials have a defensible additive contribution to player scoring;
// only Trade aggression is genuinely "Coach behavior only" and never
// moves a static ranking. The display order leads with the three
// foundational dials (Youth, Bellcow, Continuity) before the
// secondary set (Horizon, Rookie tilt, Risk, Consensus lean).
const RANKING_DIAL_IDS: DialId[] = [
  "youth_weight",
  "bellcow_pref",
  "continuity_weight",
  "horizon",
  "rookie_tilt",
  "risk_tolerance",
  "consensus_lean",
];
const ENGINE_DIAL_IDS: DialId[] = ["trade_aggression"];

// Maps a dial id to its precomputed component score on RankedPlayer.
// Used by rescore() to apply each dial's weight to the right player
// component.
const RANKING_COMPONENT_BY_DIAL: Record<
  string,
  keyof RankedPlayer["components"]
> = {
  youth_weight: "youth",
  bellcow_pref: "bellcow",
  continuity_weight: "continuity",
  horizon: "horizon",
  rookie_tilt: "rookie",
  risk_tolerance: "risk",
  consensus_lean: "consensus",
};

const DIAL_EMPHASIS_RANGE = 60;
const ANONYMOUS_STORAGE_KEY = "dg_rankings_dials_v1";
const SAVE_DEBOUNCE_MS = 600;

// URL param shortcodes for the ranking dials. We only encode the 3
// dials that move the visible table; the engine dials are per-account
// state and don't belong in a public share-link.
// URL param shortcodes for every dial that affects the visible table.
// Trade aggression is omitted because it does not change the ranking
// and thus does not belong in a share-link snapshot.
const URL_PARAM_BY_DIAL: Partial<Record<DialId, string>> = {
  youth_weight: "y",
  bellcow_pref: "b",
  continuity_weight: "c",
  horizon: "h",
  rookie_tilt: "rk",
  risk_tolerance: "rs",
  consensus_lean: "cl",
};

function readDialFromParams(
  params: URLSearchParams,
  key: string,
): number | null {
  const raw = params.get(key);
  if (raw == null) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return null;
  return Math.max(-100, Math.min(100, n));
}

/** Tone color for a position cell in the table. */
function posTone(position: RankedPlayer["position"]): string {
  switch (position) {
    case "QB":
      return "text-success";
    case "RB":
      return "text-accent";
    case "WR":
      return "text-foreground";
    case "TE":
      return "text-warning";
    default:
      return "text-muted-2";
  }
}

function asNumberDial(value: DialValue | undefined): number {
  return typeof value === "number" ? value : 0;
}

type ScoredRow = RankedPlayer & {
  raw_score: number;
  dg_index: number;
  dg_rank: number;
  rank_delta: number;
};

type RankingDials = {
  youth: number;
  bellcow: number;
  continuity: number;
  horizon: number;
  rookie: number;
  risk: number;
  consensus: number;
};

function rescore(
  players: RankedPlayer[],
  ranking: RankingDials,
): ScoredRow[] {
  const youthW = ranking.youth / 100;
  const bellcowW = ranking.bellcow / 100;
  const continuityW = ranking.continuity / 100;
  const horizonW = ranking.horizon / 100;
  const rookieW = ranking.rookie / 100;
  const riskW = ranking.risk / 100;
  const consensusW = ranking.consensus / 100;
  const withScore = players.map((p) => {
    const adj =
      youthW * p.components.youth +
      bellcowW * p.components.bellcow +
      continuityW * p.components.continuity +
      horizonW * p.components.horizon +
      rookieW * p.components.rookie +
      riskW * p.components.risk +
      consensusW * p.components.consensus;
    const raw_score = p.baseline_value + DIAL_EMPHASIS_RANGE * adj;
    return { ...p, raw_score };
  });
  withScore.sort((a, b) => b.raw_score - a.raw_score);
  const top = withScore[0]?.raw_score ?? 1;
  return withScore.map((p, i) => ({
    ...p,
    dg_index: top > 0 ? (p.raw_score / top) * 100 : 0,
    dg_rank: i + 1,
    rank_delta: p.market_rank - (i + 1),
  }));
}

export type RankingsLeagueContextProp = {
  options: Array<{
    league_id: string;
    name: string;
    season: string;
    total_rosters: number;
    is_superflex: boolean;
  }>;
  selectedLeagueId: string;
  selectedLeagueName: string;
  selectedTotalRosters: number;
  /** Serialized player ids; rehydrated into Set on the client. */
  myPlayerIds: string[];
  draftedPlayerIds: string[];
  /**
   * Per-league doctrine override row. When present + enabled, the
   * dials override the global doctrine for this league. The toggle
   * in the lab surfaces this state and lets the user enable/disable
   * the override without leaving the page.
   */
  override: {
    enabled: boolean;
    dials: Partial<Record<string, number | string | string[] | [number, number]>>;
  } | null;
};

type RowFilter = "all" | "mine" | "available";

export function RankingsLab({
  pool,
  tier,
  initialProfile,
  globalDials,
  leagueContext,
}: {
  pool: RankedPool;
  tier: "public" | "signed_in" | "premium";
  /**
   * Effective dial state when the page renders. Equals the global
   * doctrine if no per-league override is enabled; equals the global
   * dials overlaid with the league override otherwise.
   */
  initialProfile: JudgmentProfile;
  /**
   * The user's global doctrine dials, regardless of override state.
   * Used to render a "Global: +N" annotation under each dial when a
   * per-league override is active and the local value diverges from
   * the global value.
   */
  globalDials?: Record<DialId, DialValue>;
  leagueContext?: RankingsLeagueContextProp | null;
}) {
  const canEditEngineDials = tier !== "public";
  const isSignedIn = tier !== "public";
  const myPlayerIds = useMemo(
    () => new Set(leagueContext?.myPlayerIds ?? []),
    [leagueContext?.myPlayerIds],
  );
  const draftedPlayerIds = useMemo(
    () => new Set(leagueContext?.draftedPlayerIds ?? []),
    [leagueContext?.draftedPlayerIds],
  );
  const [rowFilter, setRowFilter] = useState<RowFilter>("all");

  // Hold all 8 dial values plus rendering helpers. Public users mutate
  // the 3 ranking dials only; engine dials are visible but locked.
  const [dials, setDials] = useState<Record<DialId, DialValue>>(
    () => initialProfile.dials,
  );
  const [openDrawer, setOpenDrawer] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When true, dial edits route to the per-league override endpoint
  // instead of the global doctrine endpoint. Lifted up from
  // LeagueOverrideToggle so the save-target indicator and per-dial
  // "Global: +N" annotation stay in sync with the toggle state.
  const [leagueOverrideEnabled, setLeagueOverrideEnabled] = useState<boolean>(
    () => leagueContext?.override?.enabled ?? false,
  );
  const overrideLeagueId = leagueContext?.selectedLeagueId ?? null;
  const overrideLeagueName = leagueContext?.selectedLeagueName ?? null;
  const overrideTarget = leagueOverrideEnabled && overrideLeagueId !== null;
  // Single-row "why" expansion. Only one row open at a time keeps the
  // table scannable. Click the row (or its chevron) to toggle. The
  // initial value can be seeded from `?player=X` so a deep link from
  // The Call's dial-influence chip lands directly on the expanded row.
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(
    null,
  );

  // On mount, hydrate the expanded row from `?player=X` if a deep link
  // brought the visitor here (e.g. from The Call's "see breakdown" link).
  // Runs once; subsequent navigation via the address bar should not
  // reopen a row the user closed.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const playerId = params.get("player");
      if (!playerId) return;
      const exists = pool.players.some((p) => p.player_id === playerId);
      if (!exists) return;
      setExpandedPlayerId(playerId);
      // Defer scroll to next tick so the row has rendered. Block-center
      // alignment keeps the expanded panel comfortably in view.
      window.setTimeout(() => {
        const row = document.querySelector(
          `[data-row-player-id="${playerId}"]`,
        );
        if (row && row instanceof HTMLElement) {
          row.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 50);
    } catch {
      // ignore
    }
    // Intentionally empty deps: this is a mount-time hydration only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On mount, hydrate dial state from (a) URL params if a shared link
  // brought the visitor here, falling back to (b) localStorage for
  // anonymous users. Signed-in users already had their profile loaded
  // on the server, so only URL params override that for them.
  //
  // URL hydration calls setDials directly (not moveDial), so it does
  // NOT trigger an auto-save. A passive viewer of a shared link who
  // never touches a dial won't have their saved profile overwritten.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl: Partial<Record<DialId, number>> = {};
      for (const [dialId, paramKey] of Object.entries(URL_PARAM_BY_DIAL)) {
        const v = readDialFromParams(params, paramKey as string);
        if (v != null) fromUrl[dialId as DialId] = v;
      }
      if (Object.keys(fromUrl).length > 0) {
        setDials((prev) => ({ ...prev, ...fromUrl }));
        return;
      }
    } catch {
      // continue to localStorage path
    }
    if (isSignedIn) return;
    try {
      const raw = window.localStorage.getItem(ANONYMOUS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const next: Record<DialId, DialValue> = { ...defaultProfile().dials };
      for (const spec of DIAL_SPECS) {
        const v = parsed[spec.id];
        if (typeof v === "number" && Number.isFinite(v)) {
          next[spec.id] = Math.max(-100, Math.min(100, v));
        }
      }
      setDials(next);
    } catch {
      // ignore corrupt localStorage
    }
  }, [isSignedIn]);

  // Keep the URL in sync with the live ranking dial state so any moment
  // is shareable via the address bar. replaceState avoids polluting
  // browser history with every slider drag.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    let mutated = false;
    for (const [dialId, paramKey] of Object.entries(URL_PARAM_BY_DIAL)) {
      const v = asNumberDial(dials[dialId as DialId]);
      const existing = params.get(paramKey as string);
      if (v === 0) {
        if (existing != null) {
          params.delete(paramKey as string);
          mutated = true;
        }
      } else {
        const target = String(v);
        if (existing !== target) {
          params.set(paramKey as string, target);
          mutated = true;
        }
      }
    }
    if (mutated) {
      const search = params.toString();
      const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", next);
    }
  }, [
    dials.youth_weight,
    dials.bellcow_pref,
    dials.continuity_weight,
    dials.horizon,
    dials.rookie_tilt,
    dials.risk_tolerance,
    dials.consensus_lean,
  ]);

  // Debounced persistence. Signed-in users save to Supabase; anonymous
  // to localStorage. When a per-league override is active, the save
  // routes to the per-league endpoint so dial edits stay scoped to
  // this league. A ref keeps the debounced closure reading the live
  // toggle state instead of a captured snapshot.
  const overrideTargetRef = useRef(overrideTarget);
  useEffect(() => {
    overrideTargetRef.current = overrideTarget;
  }, [overrideTarget]);
  const overrideLeagueIdRef = useRef(overrideLeagueId);
  useEffect(() => {
    overrideLeagueIdRef.current = overrideLeagueId;
  }, [overrideLeagueId]);

  function scheduleSave(next: Record<DialId, DialValue>) {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      if (isSignedIn) {
        setSaveState("saving");
        try {
          const useOverride =
            overrideTargetRef.current && overrideLeagueIdRef.current !== null;
          const endpoint = useOverride
            ? `/api/lab/league-profile/${encodeURIComponent(
                overrideLeagueIdRef.current as string,
              )}`
            : "/api/soundboard/profile";
          const body = useOverride
            ? JSON.stringify({ enabled: true, dials: next })
            : JSON.stringify({ dials: next });
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
          });
          setSaveState(res.ok ? "saved" : "error");
          if (res.ok) {
            window.setTimeout(() => setSaveState("idle"), 1500);
          }
        } catch {
          setSaveState("error");
        }
      } else if (typeof window !== "undefined") {
        try {
          const onlyNumbers: Record<string, number> = {};
          for (const spec of DIAL_SPECS) {
            const v = next[spec.id];
            if (typeof v === "number") onlyNumbers[spec.id] = v;
          }
          window.localStorage.setItem(
            ANONYMOUS_STORAGE_KEY,
            JSON.stringify(onlyNumbers),
          );
          setSaveState("saved");
          window.setTimeout(() => setSaveState("idle"), 1200);
        } catch {
          setSaveState("error");
        }
      }
    }, SAVE_DEBOUNCE_MS);
  }

  function moveDial(id: DialId, value: number, locked: boolean) {
    if (locked) return;
    setDials((prev) => {
      const next = { ...prev, [id]: value };
      scheduleSave(next);
      return next;
    });
  }

  function reset() {
    const next = defaultProfile().dials;
    setDials(next);
    scheduleSave(next);
  }

  function applyPreset(presetId: string) {
    const preset = PRESET_BY_ID.get(presetId as Parameters<typeof PRESET_BY_ID.get>[0]);
    if (!preset) return;
    setDials((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(preset.values)) {
        next[k as DialId] = v as DialValue;
      }
      scheduleSave(next);
      return next;
    });
  }

  const rankingDials: RankingDials = {
    youth: asNumberDial(dials.youth_weight),
    bellcow: asNumberDial(dials.bellcow_pref),
    continuity: asNumberDial(dials.continuity_weight),
    horizon: asNumberDial(dials.horizon),
    rookie: asNumberDial(dials.rookie_tilt),
    risk: asNumberDial(dials.risk_tolerance),
    consensus: asNumberDial(dials.consensus_lean),
  };
  const scored = useMemo(
    () => rescore(pool.players, rankingDials),
    [
      pool.players,
      rankingDials.youth,
      rankingDials.bellcow,
      rankingDials.continuity,
      rankingDials.horizon,
      rankingDials.rookie,
      rankingDials.risk,
      rankingDials.consensus,
    ],
  );
  const visibleLimit = tier === "public" ? 25 : 100;
  const tierCapped = scored.slice(0, visibleLimit);
  const visible = tierCapped.filter((row) => {
    if (!leagueContext || rowFilter === "all") return true;
    if (rowFilter === "mine") return myPlayerIds.has(row.player_id);
    if (rowFilter === "available") return !draftedPlayerIds.has(row.player_id);
    return true;
  });
  const lockedRows = scored.length > visibleLimit ? scored.length - visibleLimit : 0;

  const activePreset = detectActivePreset(dials);
  const doctrine = deriveDoctrine(dials);

  function toggleDrawer(id: string) {
    setOpenDrawer((curr) => (curr === id ? null : id));
  }

  return (
    <div className="space-y-6">
      {/* Doctrine readout + preset bar */}
      <div className="rounded-lg border border-border-soft bg-surface px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
              Current doctrine
            </div>
            <div className="mt-1 text-base font-semibold text-foreground">
              {formatDoctrineLine(doctrine)}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
              {doctrine.calibrated_count} of {DIAL_SPECS.length} calibrated
              {saveState === "saving" && " · saving"}
              {saveState === "saved" && " · saved"}
              {saveState === "error" && " · save failed"}
            </div>
            {isSignedIn && (
              <div
                className={`mt-1 inline-flex items-baseline gap-1.5 rounded-sm border px-1.5 py-0 font-mono text-[9px] uppercase tracking-[0.14em] ${
                  overrideTarget
                    ? "border-[color:#a78bfa]/60 bg-[color:#a78bfa]/10 text-[color:#a78bfa]"
                    : "border-accent/40 bg-accent/5 text-accent"
                }`}
                title={
                  overrideTarget
                    ? "Dial edits save as a per-league override for this league."
                    : "Dial edits save to your global doctrine."
                }
              >
                <span>Saving to</span>
                <span className="text-foreground">
                  {overrideTarget
                    ? `league override · ${overrideLeagueName ?? ""}`
                    : "global doctrine"}
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-md border border-border-soft bg-surface-2 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 transition hover:text-accent"
            >
              Reset
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`rounded-md border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] transition ${
                activePreset === p.id
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border-soft bg-surface-2 text-muted-2 hover:border-accent/60 hover:text-accent"
              }`}
              title={p.blurb}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* All 8 dials in one section. Each dial carries a per-card "Affects"
          badge so the user understands which 3 move the table on this page
          (Youth, Bellcow, Continuity) and which 5 shape Coach + Decision-card
          behavior across the product. Layout: 4 columns x 2 rows on wide
          screens. Anonymous visitors see all 8 cards; the 5 engine dials are
          rendered with locked sliders + "sign in" affordance. */}
      <div className="rounded-lg border border-border-soft bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
              Eight dials
            </div>
            <p className="mt-1 text-sm text-muted">
              Seven move the table on this page in real time. Trade
              aggression shapes Coach behavior (when to propose deals)
              and does not move a static ranking. Every dial carries a
              per-card{" "}
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-foreground">
                affects
              </span>{" "}
              tag so you know what each one does. Tap{" "}
              <kbd className="rounded border border-border-soft bg-surface-2 px-1 font-mono text-[10px]">
                ?
              </kbd>{" "}
              for the methodology behind any dial.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {RANKING_DIAL_IDS.map((id) => (
            <DialControl
              key={id}
              id={id}
              affects="table"
              value={asNumberDial(dials[id])}
              globalValue={
                overrideTarget && globalDials
                  ? asNumberDial(globalDials[id])
                  : null
              }
              onChange={(v) => moveDial(id, v, false)}
              onInfoClick={() => toggleDrawer(id)}
              isOpen={openDrawer === id}
              locked={false}
              disabledForCalibration={id === "continuity_weight"}
            />
          ))}
          {ENGINE_DIAL_IDS.map((id) => (
            <DialControl
              key={id}
              id={id}
              affects="coach"
              value={asNumberDial(dials[id])}
              globalValue={
                overrideTarget && globalDials
                  ? asNumberDial(globalDials[id])
                  : null
              }
              onChange={(v) => moveDial(id, v, !canEditEngineDials)}
              onInfoClick={() => toggleDrawer(id)}
              isOpen={openDrawer === id}
              locked={!canEditEngineDials}
            />
          ))}
        </div>
        {!canEditEngineDials && (
          <div className="mt-4 rounded-md border border-accent/40 bg-accent/5 px-4 py-3 text-sm text-foreground">
            Trade aggression is locked for anonymous visitors. The
            other seven dials are open; the locked one only affects
            Coach behavior (when to proactively propose trades), so
            you're not missing a table change.{" "}
            <a href="/login" className="text-accent hover:underline">
              Sign in
            </a>{" "}
            to unlock (free; no payment until calibration ships).
          </div>
        )}
        {openDrawer && (
          <div className="mt-5 border-t border-border-soft pt-5">
            <MethodologyDrawer
              id={openDrawer}
              onClose={() => setOpenDrawer(null)}
            />
          </div>
        )}
      </div>

      <AlgorithmEquation dials={rankingDials} continuityDisabled />

      {leagueContext && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-soft bg-surface px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
              Viewing through
            </span>
            {leagueContext.options.length > 1 ? (
              <form method="GET" action="/rankings" className="contents">
                <select
                  name="league"
                  defaultValue={leagueContext.selectedLeagueId}
                  onChange={(e) =>
                    (e.currentTarget.form as HTMLFormElement).submit()
                  }
                  className="rounded-md border border-border-soft bg-surface-2 px-2 py-1 font-mono text-[11px] text-foreground"
                >
                  {leagueContext.options.map((o) => (
                    <option key={o.league_id} value={o.league_id}>
                      {o.name} · {o.is_superflex ? "SF" : "1QB"} · {o.total_rosters}-team
                    </option>
                  ))}
                </select>
              </form>
            ) : (
              <span className="font-mono text-[11px] text-foreground">
                {leagueContext.selectedLeagueName}
              </span>
            )}
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
              {myPlayerIds.size} of your players in this pool
            </span>
          </div>
          <div className="flex items-center gap-1">
            {(["all", "mine", "available"] as RowFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setRowFilter(f)}
                className={`rounded-md border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] transition ${
                  rowFilter === f
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border-soft bg-surface-2 text-muted-2 hover:border-accent/60 hover:text-accent"
                }`}
              >
                {f === "all"
                  ? "All"
                  : f === "mine"
                    ? "My players"
                    : "Available"}
              </button>
            ))}
          </div>
        </div>
      )}

      {leagueContext && (
        <LeagueOverrideToggle
          leagueId={leagueContext.selectedLeagueId}
          leagueName={leagueContext.selectedLeagueName}
          enabled={leagueOverrideEnabled}
          onEnabledChange={setLeagueOverrideEnabled}
          currentDials={dials}
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-border-soft bg-surface">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="bg-surface-2">
            <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
              <th className="px-4 py-2.5">DG</th>
              <th className="px-2 py-2.5">Δ</th>
              <th className="px-4 py-2.5">Player</th>
              <th className="px-3 py-2.5">Pos</th>
              <th className="px-3 py-2.5">Age</th>
              <th
                className="px-3 py-2.5 text-right"
                title="DG Index: player's raw score normalized so the top of your tuned model = 100.0."
              >
                DG Index
              </th>
              <th className="px-3 py-2.5 text-right">Market</th>
              <th
                className="px-2 py-2.5 text-right"
                title="Click any row to see which model components fire and how your dials weight them."
              >
                Why
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => {
              const isExpanded = expandedPlayerId === p.player_id;
              return (
                <RankRow
                  key={p.player_id}
                  row={p}
                  isMine={myPlayerIds.has(p.player_id)}
                  isExpanded={isExpanded}
                  onToggle={() =>
                    setExpandedPlayerId((curr) =>
                      curr === p.player_id ? null : p.player_id,
                    )
                  }
                  whyBreakdown={
                    isExpanded
                      ? computeWhyBreakdown(p, rankingDials)
                      : null
                  }
                />
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <div className="px-4 py-6 text-center text-sm text-muted-2">
            No players match this filter. Try a different view.
          </div>
        )}
      </div>

      {tier === "public" && lockedRows > 0 && (
        <div className="rounded-md border border-accent/40 bg-accent/5 px-4 py-3 text-sm text-foreground">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
            {lockedRows} more rows
          </span>{" "}
          unlock when you sign in.{" "}
          <a href="/login" className="text-accent hover:underline">
            Sign in
          </a>
          .
        </div>
      )}

      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
        Source · FantasyCalc dynasty consensus, normalized 0 to 100.
        Generated{" "}
        {new Date(pool.generated_at).toLocaleString(undefined, {
          dateStyle: "short",
          timeStyle: "short",
        })}
        . Format · {pool.format.numQbs === 2 ? "Superflex" : "1QB"} ·
        {pool.format.ppr === 1 ? " PPR" : pool.format.ppr === 0.5 ? " Half-PPR" : " Standard"}.
      </div>
    </div>
  );
}

function DialControl({
  id,
  value,
  globalValue = null,
  affects,
  onChange,
  onInfoClick,
  isOpen,
  locked,
  disabledForCalibration = false,
}: {
  id: DialId;
  value: number;
  /**
   * The user's global doctrine value for this dial. Null when no
   * per-league override is active (i.e. there is nothing to compare
   * against). When the override is on AND the global value differs
   * from the local one, the card surfaces a small "Global: +N" note
   * so the user can read what their global doctrine would say.
   */
  globalValue?: number | null;
  /**
   * Per-dial badge: "table" = moves the ranking table on this page,
   * appears in the algorithm equation below the dials. "coach" =
   * shapes Coach + Decision-card behavior elsewhere in the product;
   * does NOT appear in the algorithm equation.
   */
  affects: "table" | "coach";
  onChange: (next: number) => void;
  onInfoClick: () => void;
  isOpen: boolean;
  locked: boolean;
  // (v1 heuristic suffix is computed from dial id below)
  /**
   * Special-case for the Continuity dial today: signal table isn't
   * calibrated, so the slider has no effect on the live ranking. We
   * render it disabled with a "neutral" label so the dial is honest
   * about doing nothing yet.
   */
  disabledForCalibration?: boolean;
}) {
  const spec = DIAL_SPECS.find((s) => s.id === id);
  if (!spec) return null;
  const isDisabled = locked || disabledForCalibration;
  const displayValue = locked
    ? "sign in"
    : disabledForCalibration
      ? "neutral"
      : value === 0
        ? "0"
        : value > 0
          ? `+${value}`
          : `${value}`;
  return (
    <div className={locked ? "opacity-60" : ""}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <label className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
            {spec.name}
          </label>
          <button
            type="button"
            onClick={onInfoClick}
            aria-expanded={isOpen}
            aria-controls={`dial-drawer-${id}`}
            className={`flex h-4 w-4 items-center justify-center rounded-full border font-mono text-[9px] transition ${
              isOpen
                ? "border-accent bg-accent text-black"
                : "border-border-soft bg-surface-2 text-muted-2 hover:border-accent hover:text-accent"
            }`}
            title={`Methodology behind ${spec.name}`}
          >
            ?
          </button>
        </div>
        <span
          className={`font-mono text-[10px] ${isDisabled ? "text-muted-2" : "text-foreground"}`}
        >
          {displayValue}
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span
          className={`rounded-sm border px-1.5 py-0 font-mono text-[10px] uppercase tracking-[0.14em] ${
            affects === "table"
              ? "border-accent/60 bg-accent/10 text-accent"
              : "border-[color:#a78bfa]/60 bg-[color:#a78bfa]/10 text-[color:#a78bfa]"
          }`}
          title={
            affects === "table"
              ? "Moves the ranking table on this page in real time."
              : "Shapes Coach + Decision-card behavior elsewhere in the product. Does not move the table on this page."
          }
        >
          affects · {affects === "table" ? "this table" : "Coach + Decision"}
        </span>
        {(id === "risk_tolerance" || id === "consensus_lean") && (
          <span
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-warning"
            title={
              id === "risk_tolerance"
                ? "v1 heuristic: variance proxy from rookie status + position rank. v2 will incorporate KTC-vs-ADP divergence."
                : "v1 heuristic: market-alignment proxy from position + market rank. Calibration in progress."
            }
          >
            v1 heuristic
          </span>
        )}
        {locked && (
          <span
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-warning"
            title="Sign in to use this dial"
          >
            locked
          </span>
        )}
      </div>
      <input
        type="range"
        min={-100}
        max={100}
        step={1}
        value={value}
        onChange={(e) => onChange(Number.parseInt(e.target.value, 10))}
        disabled={isDisabled}
        className="mt-2 w-full accent-accent"
      />
      {globalValue !== null && globalValue !== value && (
        <div
          className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[color:#a78bfa]"
          title="Your global doctrine value for this dial. The local league override is what's active."
        >
          global ·{" "}
          {globalValue === 0
            ? "0"
            : globalValue > 0
              ? `+${globalValue}`
              : `${globalValue}`}
        </div>
      )}
      <p className="mt-1 text-xs leading-snug text-muted-2">{spec.short_blurb}</p>
    </div>
  );
}

function MethodologyDrawer({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const m = DIAL_METHODOLOGY[id];
  if (!m) return null;
  return (
    <article
      id={`dial-drawer-${id}`}
      className="rounded-md border border-accent/30 bg-accent/5 px-5 py-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
            Methodology · {m.title}
          </div>
          <p className="mt-1 text-sm text-foreground">{m.definition}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent"
        >
          Close
        </button>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <DrawerBlock heading="Why it exists" items={m.why_it_exists} />
        <DrawerBlock heading="Statistical model" items={m.statistical_model} />
        <DrawerBlock heading="What it touches" items={m.engine_surfaces} />
        <DrawerBlock heading="Limitations" items={m.limitations} tone="warning" />
      </div>

      {m.library_slug && (
        <div className="mt-5 border-t border-accent/20 pt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
          Deep dive · Library article in progress
        </div>
      )}
    </article>
  );
}

function DrawerBlock({
  heading,
  items,
  tone = "default",
}: {
  heading: string;
  items: string[];
  tone?: "default" | "warning";
}) {
  const headingTone = tone === "warning" ? "text-warning" : "text-accent";
  return (
    <div>
      <div
        className={`font-mono text-[10px] uppercase tracking-[0.16em] ${headingTone}`}
      >
        {heading}
      </div>
      <ul className="mt-2 space-y-1.5 text-sm leading-snug text-foreground">
        {items.map((line, i) => (
          <li key={i}>· {line}</li>
        ))}
      </ul>
    </div>
  );
}

function LeagueOverrideToggle({
  leagueId,
  leagueName,
  enabled,
  onEnabledChange,
  currentDials,
}: {
  leagueId: string;
  leagueName: string;
  enabled: boolean;
  onEnabledChange: (next: boolean) => void;
  currentDials: Record<DialId, DialValue>;
}) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function persist(nextEnabled: boolean, sendDials: boolean) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/lab/league-profile/${encodeURIComponent(leagueId)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            enabled: nextEnabled,
            ...(sendDials ? { dials: currentDials } : {}),
          }),
        },
      );
      if (!res.ok) {
        setFeedback("Save failed.");
        return;
      }
      onEnabledChange(nextEnabled);
      setFeedback(
        nextEnabled
          ? sendDials
            ? "Saved as league override. Future edits route here."
            : "League override enabled. Future edits route here."
          : "League override disabled. Future edits route to global doctrine.",
      );
      window.setTimeout(() => setFeedback(null), 2500);
    } catch {
      setFeedback("Network error.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 rounded-lg border border-[color:#a78bfa]/30 bg-[color:#a78bfa]/5 px-4 py-3">
      <div>
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[color:#a78bfa]">
          League-specific tuning {enabled ? "· active" : "· off"}
        </div>
        <p className="mt-1 text-xs leading-snug text-muted">
          When enabled, every dial edit saves as an override for{" "}
          <span className="font-semibold text-foreground">{leagueName}</span>{" "}
          instead of your global doctrine. Coach and the Decision card
          for this league read the override; other leagues stay on
          global. Each dial annotates the global value when it differs.
        </p>
        {feedback && (
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-accent">
            {feedback}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => persist(true, true)}
          disabled={saving}
          className="rounded-md border border-accent/60 bg-accent/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-accent hover:bg-accent/25 disabled:opacity-50"
          title={
            enabled
              ? "Save the current dial values as this league's override."
              : "Enable per-league tuning. Future dial edits save here."
          }
        >
          {enabled ? "Save current dials" : "Enable league override"}
        </button>
        {enabled && (
          <button
            type="button"
            onClick={() => persist(false, false)}
            disabled={saving}
            className="rounded-md border border-border-soft bg-surface-2 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent disabled:opacity-50"
            title="Disable per-league tuning. Future edits save to your global doctrine. Saved override values are preserved."
          >
            Disable
          </button>
        )}
      </div>
    </div>
  );
}

function RankRow({
  row,
  isMine = false,
  isExpanded,
  onToggle,
  whyBreakdown,
}: {
  row: ScoredRow;
  isMine?: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  whyBreakdown: WhyBreakdown | null;
}) {
  const delta = row.rank_delta;
  const deltaTone =
    delta >= 10
      ? "text-success"
      : delta <= -10
        ? "text-danger"
        : "text-muted-2";
  const deltaLabel =
    delta === 0
      ? "·"
      : delta > 0
        ? `+${delta}`
        : `${delta}`;

  const signals: Array<{ label: string; tone: string; hint: string }> = [];
  if (isMine) {
    signals.push({
      label: "MINE",
      tone: "border-[color:#a78bfa]/70 text-[color:#a78bfa]",
      hint: "Player is on your roster in the selected league.",
    });
  }
  if (row.is_rookie) {
    signals.push({
      label: "R",
      tone: "border-accent/60 text-accent",
      hint: "Rookie. Year-one production has no NFL track record yet.",
    });
  }
  if (row.position === "RB" && row.components.bellcow >= 0.5) {
    signals.push({
      label: "BELLCOW",
      tone: "border-success/60 text-success",
      hint: "Top-12 RB by consensus market. Workhorse-shaped in v1.",
    });
  }
  if (row.position === "RB" && row.components.bellcow <= -0.3) {
    signals.push({
      label: "CMTE",
      tone: "border-warning/60 text-warning",
      hint: "Committee or rotational role. Lower workload than the bellcow tier.",
    });
  }
  if (row.components.youth >= 0.7) {
    signals.push({
      label: "PRIME",
      tone: "border-accent/60 text-accent",
      hint: "Young end of the position's peak band. Age-curve component scores at or near max.",
    });
  }
  if (row.components.youth <= -0.5) {
    signals.push({
      label: "AGING",
      tone: "border-warning/60 text-warning",
      hint: "Past the position's peak band. Age-curve component pulls negative.",
    });
  }

  return (
    <>
      <tr
        className={`border-t border-border-soft text-sm cursor-pointer transition-colors ${
          isExpanded ? "bg-accent/5" : "hover:bg-surface-2/60"
        }`}
        onClick={onToggle}
        aria-expanded={isExpanded}
        data-row-player-id={row.player_id}
      >
        <td className="px-4 py-2 font-mono text-foreground">{row.dg_rank}</td>
        <td className={`px-2 py-2 font-mono text-xs ${deltaTone}`}>
          {deltaLabel}
        </td>
        <td className="px-4 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-medium text-foreground">{row.name}</span>
            {signals.map((s) => (
              <span
                key={s.label}
                title={s.hint}
                className={`rounded-sm border bg-surface px-1.5 py-0 font-mono text-[10px] uppercase tracking-[0.14em] ${s.tone}`}
              >
                {s.label}
              </span>
            ))}
          </div>
          <div className="font-mono text-[10px] text-muted-2">
            {row.team ?? "FA"}
          </div>
        </td>
        <td className={`px-3 py-2 font-mono text-xs ${posTone(row.position)}`}>
          {row.position}
        </td>
        <td className="px-3 py-2 font-mono text-xs text-muted-2">
          {row.age ?? "?"}
        </td>
        <td className="px-3 py-2 text-right font-mono text-xs text-foreground">
          {row.dg_index.toFixed(1)}
        </td>
        <td className="px-3 py-2 text-right font-mono text-xs text-muted-2">
          {row.market_rank}
        </td>
        <td
          className="px-2 py-2 text-right font-mono text-xs text-muted-2"
          aria-hidden
        >
          {isExpanded ? "▾" : "▸"}
        </td>
      </tr>
      {isExpanded && whyBreakdown && (
        <tr className="bg-surface/60">
          <td colSpan={8} className="px-4 py-4">
            <WhyPanel
              playerName={row.name}
              position={row.position}
              breakdown={whyBreakdown}
              onClose={onToggle}
            />
          </td>
        </tr>
      )}
    </>
  );
}

function WhyPanel({
  playerName,
  position,
  breakdown,
  onClose,
}: {
  playerName: string;
  position: string;
  breakdown: WhyBreakdown;
  onClose: () => void;
}) {
  const { components } = breakdown;
  // Max absolute contribution for the bar scale. Floor at 1 so a
  // single-component fire still renders a visible bar.
  const maxAbs = Math.max(
    1,
    ...components.map((c) => Math.abs(c.contribution)),
  );
  return (
    <div className="rounded-md border border-border-soft bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
            Why the model places {playerName} here
          </div>
          <p className="mt-1 text-sm leading-snug text-foreground">
            {breakdown.modelLeanSummary}
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent"
          aria-label="Hide why breakdown"
        >
          Hide
        </button>
      </div>

      <div className="mt-3 font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
        Component scorecard · {position}
      </div>
      <ul className="mt-2 space-y-2">
        {components.map((c) => (
          <WhyRow key={c.id} c={c} maxAbs={maxAbs} />
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-border-soft pt-2">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          Baseline · FantasyCalc value
          <span className="ml-1 text-foreground">
            {Math.round(breakdown.baseline)}
          </span>
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          Total dial adjustment
          <span
            className={`ml-1 ${
              breakdown.totalContribution > 0
                ? "text-success"
                : breakdown.totalContribution < 0
                  ? "text-danger"
                  : "text-foreground"
            }`}
          >
            {formatSignedDisplay(breakdown.totalContribution)}
          </span>
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          Final raw
          <span className="ml-1 text-foreground">
            {Math.round(breakdown.finalRaw)}
          </span>
        </span>
      </div>
    </div>
  );
}

function WhyRow({ c, maxAbs }: { c: WhyComponent; maxAbs: number }) {
  const pct = Math.min(100, (Math.abs(c.contribution) / maxAbs) * 100);
  const isPositive = c.contribution > 0.05;
  const isNegative = c.contribution < -0.05;
  const barTone = isPositive
    ? "bg-success/50"
    : isNegative
      ? "bg-danger/50"
      : "bg-muted-2/30";
  const statusTone =
    c.status === "validated"
      ? "text-foreground"
      : c.status === "partial"
        ? "text-muted"
        : "text-muted-2";
  return (
    <li className="text-xs leading-snug">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className={`font-mono text-[9px] uppercase tracking-[0.16em] ${statusTone}`}
          >
            [{c.status}]
          </span>
          <span className="font-medium text-foreground">{c.label}</span>
          <span className="font-mono text-[10px] text-muted-2">
            signal {formatSignedDisplay(c.score, 1)} · dial{" "}
            {formatSignedDisplay(c.dial, 0)}
          </span>
        </div>
        <span
          className={`font-mono text-[10px] ${
            isPositive
              ? "text-success"
              : isNegative
                ? "text-danger"
                : "text-muted-2"
          }`}
        >
          {formatSignedDisplay(c.contribution, 1)}
        </span>
      </div>
      <div className="mt-1 h-1.5 rounded-sm bg-surface-2">
        <div
          className={`h-full rounded-sm ${barTone}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {c.observation && (
        <p className="mt-1 text-[11px] text-muted">{c.observation}</p>
      )}
    </li>
  );
}

function formatSignedDisplay(n: number, decimals = 1): string {
  const r = decimals === 0 ? Math.round(n) : Math.round(n * 10) / 10;
  if (r === 0) return "0";
  return r > 0 ? `+${r}` : `${r}`;
}
