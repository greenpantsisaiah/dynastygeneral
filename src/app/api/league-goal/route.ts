/**
 * League goal API (issue #833).
 *
 *   GET  /api/league-goal?leagueId=...   The signed-in user's goal for one league
 *   POST /api/league-goal                Set it: { league_id, goal }
 *
 * The goal is one of four fixed choices (src/lib/goals/league-goal.ts).
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { getOptionalUser } from "@/lib/auth/session";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { isValidLeagueId } from "@/lib/sleeper/validate";
import { LEAGUE_GOALS } from "@/lib/goals/league-goal";
import { loadLeagueGoal, saveLeagueGoal } from "@/lib/goals/league-goal-store";

export const runtime = "nodejs";

const bodySchema = z.object({
  league_id: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),
  goal: z.enum(LEAGUE_GOALS),
});

export async function GET(req: Request): Promise<NextResponse> {
  const user = await getOptionalUser();
  if (!user) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const leagueId = new URL(req.url).searchParams.get("leagueId");
  if (!leagueId || !isValidLeagueId(leagueId)) return NextResponse.json({ error: "leagueId required" }, { status: 400 });
  return NextResponse.json({ goal: await loadLeagueGoal({ userId: user.id, leagueId }) });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await getOptionalUser();
  if (!user) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const rate = await checkRateLimit("league-goal", clientIpFrom(req));
  if (!rate.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let parsed: z.infer<typeof bodySchema>;
  try {
    parsed = bodySchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const res = await saveLeagueGoal({ userId: user.id, leagueId: parsed.league_id, goal: parsed.goal });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 500 });
  return NextResponse.json({ ok: true, goal: parsed.goal });
}
