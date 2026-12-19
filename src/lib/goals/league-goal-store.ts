/**
 * League goal storage (migration 0026). Server-only, RLS-scoped by auth.uid().
 * Every failure path logs a `[league-goal]` tag so it opens an incident.
 */

import { createClient } from "@/lib/supabase/server";
import { readLeagueGoal, type LeagueGoal, type ReadLeagueGoal } from "./league-goal";

/** The user's stored goal for one league; "not_set" when there is no row or the read fails. */
export async function loadLeagueGoal(args: { userId: string; leagueId: string }): Promise<ReadLeagueGoal> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("league_goals")
      .select("goal")
      .eq("user_id", args.userId)
      .eq("league_id", args.leagueId)
      .maybeSingle();
    if (error) {
      console.error("[league-goal:read]", error.message);
      return "not_set";
    }
    return readLeagueGoal(data?.goal);
  } catch (err) {
    console.error("[league-goal:read]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    return "not_set";
  }
}

export async function saveLeagueGoal(args: {
  userId: string;
  leagueId: string;
  goal: LeagueGoal;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.from("league_goals").upsert(
      { user_id: args.userId, league_id: args.leagueId, goal: args.goal, updated_at: new Date().toISOString() },
      { onConflict: "user_id,league_id" },
    );
    if (error) {
      console.error("[league-goal:write]", error.message);
      return { ok: false, error: "save_failed" };
    }
    return { ok: true };
  } catch (err) {
    console.error("[league-goal:write]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    return { ok: false, error: "save_failed" };
  }
}

/** Every stored goal for the user, by league id (one read for a page that shows several leagues); empty on any failure. */
export async function loadLeagueGoals(args: { userId: string }): Promise<Record<string, ReadLeagueGoal>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("league_goals").select("league_id, goal").eq("user_id", args.userId);
    if (error) {
      console.error("[league-goal:read]", error.message);
      return {};
    }
    const out: Record<string, ReadLeagueGoal> = {};
    for (const row of data ?? []) out[String(row.league_id)] = readLeagueGoal(row.goal);
    return out;
  } catch (err) {
    console.error("[league-goal:read]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    return {};
  }
}
