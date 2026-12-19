"use client";

/**
 * "What do you want from the rest of this season?" (issue #833, slice 2).
 * Four fixed choices, one tap each, stored per league in the app
 * (POST /api/league-goal). Shown only when the viewer is signed in, on their
 * own roster, and the team is out of the title race (the server decides;
 * this component only renders and saves). The page shows it only while the `league_goal_control` flag is on.
 */

import { useState } from "react";
import { GOAL_QUESTION, LEAGUE_GOALS, LEAGUE_GOAL_LABEL, type LeagueGoal, type ReadLeagueGoal } from "@/lib/goals/league-goal";

export function LeagueGoalControl({ leagueId, leagueName, initial, consequence }: { leagueId: string; leagueName: string; initial: ReadLeagueGoal; consequence: string }) {
  const [goal, setGoal] = useState<ReadLeagueGoal>(initial);
  const [editing, setEditing] = useState(initial === "not_set");
  const [busy, setBusy] = useState<LeagueGoal | null>(null);
  const [error, setError] = useState(false);

  async function choose(next: LeagueGoal) {
    setBusy(next);
    setError(false);
    try {
      const res = await fetch("/api/league-goal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ league_id: leagueId, goal: next }),
      });
      if (res.ok) {
        setGoal(next);
        setEditing(false);
      } else setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="league-goal" aria-labelledby="league-goal-q" className="mt-6 rounded-xl border border-border bg-surface p-4">
      <div className="text-[11px] font-mono uppercase tracking-wider text-muted-2">Your goal in {leagueName}</div>
      <p id="league-goal-q" className="mt-1 text-[15px] font-semibold">
        {GOAL_QUESTION}
      </p>
      <p className="mt-1 text-sm text-muted" data-testid="league-goal-consequence">
        {consequence}
      </p>
      {goal !== "not_set" && !editing ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-[15px]" data-testid="league-goal-saved">
            {LEAGUE_GOAL_LABEL[goal]}
          </span>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="rounded-lg border border-border-strong px-3.5 py-2 text-sm font-semibold text-foreground hover:bg-surface-2"
          >
            Change
          </button>
        </div>
      ) : (
        <div role="radiogroup" aria-labelledby="league-goal-q" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LEAGUE_GOALS.map((g) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={goal === g}
              disabled={busy !== null}
              onClick={() => choose(g)}
              className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-left text-sm font-semibold disabled:opacity-60 ${
                goal === g ? "border-foreground bg-surface-2" : "border-border-strong hover:bg-surface-2"
              }`}
            >
              {LEAGUE_GOAL_LABEL[g]}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">Could not save. Try again.</p>}
      {goal !== "not_set" && !editing && <p className="mt-3 text-xs text-muted">Saved for this league. Change it any time.</p>}
    </section>
  );
}
