/**
 * Team Identity Panel. The "this is your team" hero card on the
 * league hub. Closes the founder-named gap: characterizing the
 * user's team has been core mission and the product has never
 * nailed it. This panel is the consolidation layer.
 *
 * Structure (top to bottom):
 *   1. Headline narrative (one line)
 *   2. Build archetype + phase
 *   3. Position fingerprint (strongest + weakest)
 *   4. Risk fingerprint (inflection exposure)
 *   5. Forward projection (lineup talent rank + keeper slate)
 *
 * Renders ABOVE the Draft Progress Panel so identity comes before
 * performance.
 */

import type { TeamIdentity } from "@/lib/strategy/team-identity";

export function TeamIdentityPanel({
  data,
  inSeason = false,
  movesClosed = false,
}: {
  data: TeamIdentity | null;
  /** In-season the archetype tagline (a generic scenario, e.g. "Anchor
   * went down") is not an observation about this roster, so it is left
   * out. */
  inSeason?: boolean;
  /** Best ball or past the deadline: no trades or (best ball) roster
   * moves, so the weak room is an observation, not a to-do. */
  movesClosed?: boolean;
}) {
  if (!data) return null;
  // Only render when at least the build readout has confidence.
  if (data.build.primary_name === "Forming") return null;

  return (
    <section
      className="mb-6 overflow-hidden rounded-lg border-2 border-accent/60 bg-accent/5"
      aria-label="Team identity"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border-soft px-5 py-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          Team identity · this is your team
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          v1 prototype
        </span>
      </div>

      {/* Headline */}
      <p className="px-5 py-4 text-base leading-snug text-foreground">
        {data.headline}
      </p>

      {/* Build archetype */}
      <div className="border-t border-border-soft px-5 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
            Build
          </span>
          {data.build.phase && (
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
              {data.build.phase}
            </span>
          )}
        </div>
        <div className="mt-2 text-lg font-semibold text-foreground">
          {data.build.secondary_name
            ? `${data.build.primary_name} + ${data.build.secondary_name}`
            : data.build.primary_name}
        </div>
        {data.build.description && !inSeason && (
          <p className="mt-1 text-xs leading-snug text-muted">
            {data.build.description}
          </p>
        )}
        {data.build.others_fitting != null && (
          <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
            {buildRarityLine(data.build.others_fitting, data.build.others_total)}
          </div>
        )}
      </div>

      {/* Position fingerprint */}
      {(data.position_room.strongest || data.position_room.weakest) && (
        <div className="grid gap-3 border-t border-border-soft px-5 py-4 sm:grid-cols-2">
          {data.position_room.strongest && (
            <div className="rounded-md border border-success/40 bg-success/5 px-3 py-2">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-success">
                Strongest room
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {data.position_room.strongest.position} · rank{" "}
                {data.position_room.strongest.rank}/
                {data.position_room.strongest.total}
              </div>
              {data.position_room.strongest.anchors.length > 0 && (
                <div className="mt-1 text-xs text-muted">
                  {data.position_room.strongest.anchors.join(" + ")}
                </div>
              )}
            </div>
          )}
          {data.position_room.weakest && (
            <div className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-warning">
                {movesClosed ? "Weakest room" : "Address next"}
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {data.position_room.weakest.position} · rank{" "}
                {data.position_room.weakest.rank}/
                {data.position_room.weakest.total}
              </div>
              <div className="mt-1 text-xs text-muted">
                {data.position_room.weakest.count}/
                {data.position_room.weakest.required} starters at{" "}
                {data.position_room.weakest.position}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Risk fingerprint (null when inflection windows were not resolved) */}
      {data.risk && (
      <div className="border-t border-border-soft px-5 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
            Variance read
          </span>
          <span
            className={`font-mono text-[9px] uppercase tracking-[0.16em] ${
              data.risk.tier === "low"
                ? "text-success"
                : data.risk.tier === "moderate"
                  ? "text-warning"
                  : "text-danger"
            }`}
          >
            {data.risk.tier} variance
          </span>
        </div>
        <p className="mt-2 text-sm text-foreground leading-snug">
          {data.risk.summary}
        </p>
        {data.risk.named_players.length > 0 && (
          <p className="mt-1 text-xs text-muted leading-snug">
            Carrying inflection windows: {data.risk.named_players.join(", ")}.
          </p>
        )}
      </div>
      )}

      {/* Comparator team narrative. Renders the closest NFL-team
          shape match from the comparator library when one clears
          the similarity floor. Null comparator hides the block;
          weak matches stay quiet rather than forcing a frame. */}
      {data.comparator && (
        <div className="border-t border-border-soft px-5 py-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
              Shape comparator
            </span>
            <span
              className={`font-mono text-[9px] uppercase tracking-[0.16em] ${
                data.comparator.confidence_label === "strong"
                  ? "text-accent"
                  : "text-muted-2"
              }`}
            >
              {data.comparator.confidence_label} match · {Math.round(data.comparator.similarity * 100)}%
            </span>
          </div>
          <div className="mt-2 text-sm font-semibold text-foreground">
            {data.comparator.team} {data.comparator.season}
          </div>
          <p className="mt-1 text-xs leading-snug text-muted">
            {data.comparator.narrative}
          </p>
        </div>
      )}

      {/* Forward projection */}
      <div className="border-t border-border-soft px-5 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
            Forward projection
          </span>
        </div>
        <div className="mt-2 text-sm text-foreground">
          Starting lineup talent rank{" "}
          <strong>
            {data.forward.lineup_talent_rank}/{data.forward.total_teams}
          </strong>{" "}
          (
          {Math.round(data.forward.lineup_talent_value)} value points across
          starters).
        </div>
        {data.forward.keeper_slate && data.forward.keeper_slate.length > 0 && (
          <div className="mt-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
              Likely {data.forward.max_keepers}-keeper slate
            </div>
            <ul className="mt-1 space-y-0.5 text-xs text-foreground">
              {data.forward.keeper_slate.map((p) => (
                <li key={p.player_id}>
                  · <span className="font-semibold">{p.player_name}</span>{" "}
                  <span className="text-muted">(value {Math.round(p.value)})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** "No other team in the league fits this build" / "2 of 11 other teams fit it too". */
export function buildRarityLine(fitting: number, total: number): string {
  if (fitting <= 0) return "No other team in the league fits this build";
  return `${fitting} of ${total} other teams ${fitting === 1 ? "fits" : "fit"} it too`;
}
