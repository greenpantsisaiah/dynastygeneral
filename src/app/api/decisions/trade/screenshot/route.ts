/**
 * POST /api/decisions/trade/screenshot
 *
 * Reads a Sleeper trade screenshot (league-chat trade card or trade
 * offer screen) and returns the trade as the incoming-trade form needs
 * it: you send / you receive, matched to real players on the league's
 * rosters, plus anything the user must confirm (low-confidence matches,
 * look-alike names, uncertain sides). It never evaluates the trade; the
 * user confirms the read, then the normal /api/decisions/trade call
 * runs. One vision call per upload; same gates as the trade engine.
 */

import { z } from "zod";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { checkBudget } from "@/lib/budget";
import { guardLlmEnforcement } from "@/lib/ops/llm-guard";
import { checkProGate } from "@/lib/auth/paywall";
import { __dumpAllPlayers } from "@/lib/players/cache";
import {
  getLeague,
  getLeagueUsers,
  getRosters,
  getUserByUsername,
} from "@/lib/sleeper/client";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import {
  ALLOWED_IMAGE_TYPES,
  readTradeScreenshot,
} from "@/lib/trade/screenshot-read";
import { canonicalManagerLabel, rosterLabelById } from "@/lib/trade/manager-options";
import {
  ScreenshotReadError,
  matchScreenshotTrade,
  readableWait,
  type MatchRoster,
} from "@/lib/trade/screenshot-match";

export const runtime = "nodejs";
export const maxDuration = 45;

const LEAGUE_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{1,60}$/;
// 3 MB decoded (under Vercel's ~4.5 MB body cap). The client downscales
// to a 2000px long edge JPEG (typically 200-500 KB), so this only stops abuse.
const MAX_BASE64_CHARS = 4_000_000;
const MAX_BODY_BYTES = 4_200_000;

// The bytes must be the image type the client claims.
function magicMatches(base64: string, mediaType: string): boolean {
  const head = Buffer.from(base64.slice(0, 16), "base64");
  const hex = head.toString("hex");
  switch (mediaType) {
    case "image/jpeg":
      return hex.startsWith("ffd8ff");
    case "image/png":
      return hex.startsWith("89504e470d0a1a0a");
    case "image/gif":
      return head.toString("ascii", 0, 4) === "GIF8";
    case "image/webp":
      return head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WEBP";
    default:
      return false;
  }
}

const bodySchema = z.object({
  league_id: z.string().regex(LEAGUE_ID_RE),
  sleeper_username: z.string().regex(USERNAME_RE).nullish(),
  media_type: z.enum(ALLOWED_IMAGE_TYPES),
  image_base64: z
    .string()
    .min(100)
    .max(MAX_BASE64_CHARS)
    .regex(/^[A-Za-z0-9+/]+=*$/)
    .refine((s) => s.length % 4 === 0),
});

export async function POST(req: Request) {
  const gate = await checkProGate();
  if (!gate.ok) return gate.response;

  const guard = guardLlmEnforcement();
  if (guard) return guard;

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return Response.json(
      { ok: false, error: "That screenshot is too large. Use a PNG or JPEG under 3 MB." },
      { status: 413 },
    );
  }

  const ipRate = await checkRateLimit("trade-screenshot", clientIpFrom(req));
  const rate = ipRate.allowed
    ? await checkRateLimit("trade-screenshot-user", `user:${gate.user.id}`)
    : ipRate;
  if (!rate.allowed) {
    const wait = Math.max(1, Math.ceil(rate.reset_ms / 1000));
    const readable = readableWait(rate.reset_ms);
    return Response.json(
      {
        ok: false,
        error: readable
          ? `Screenshot upload limit reached. Try again in ${readable}, or type the trade below.`
          : "Screenshot upload limit reached. Try again later, or type the trade below.",
      },
      { status: 429, headers: { "retry-after": String(wait) } },
    );
  }
  const budget = await checkBudget();
  if (!budget.allowed) {
    return Response.json(
      { ok: false, error: "Daily analysis capacity reached. Try again tomorrow." },
      { status: 503 },
    );
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: "Upload wasn't readable. Try the screenshot again." },
      { status: 400 },
    );
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "That file isn't a supported screenshot. Use a PNG or JPEG under 3 MB." },
      { status: 400 },
    );
  }
  const { league_id, sleeper_username, media_type, image_base64 } = parsed.data;
  if (!magicMatches(image_base64, media_type)) {
    return Response.json(
      { ok: false, error: "That file isn't a supported screenshot. Use a PNG or JPEG under 3 MB." },
      { status: 400 },
    );
  }

  try {
    // League data and the vision read run in parallel.
    const [read, rosters, users, me, pool, league] = await Promise.all([
      readTradeScreenshot({ base64: image_base64, mediaType: media_type }),
      getRosters(league_id),
      getLeagueUsers(league_id),
      sleeper_username ? getUserByUsername(sleeper_username) : Promise.resolve(null),
      __dumpAllPlayers(),
      getLeague(league_id).catch((err: unknown) => {
        const e = err instanceof Error ? err : new Error(String(err));
        console.error("[decisions:trade:screenshot] league name", e.message, e.stack);
        return null;
      }),
    ]);
    const labels = rosterLabelById(rosters, users);

    const nameById = new Map<string, string[]>();
    for (const u of users) {
      const names = [u.display_name, (u as { username?: string }).username]
        .filter((n): n is string => typeof n === "string" && n.length > 0);
      nameById.set(u.user_id, names);
    }
    const matchRosters: MatchRoster[] = rosters.map((r) => ({
      roster_id: r.roster_id,
      manager_names: [r.owner_id, ...(r.co_owners ?? [])]
        .filter((id): id is string => Boolean(id))
        .flatMap((id) => nameById.get(id) ?? []),
      // roster.players is Sleeper's server of record outside a live
      // draft; trades are proposed between drafts. A player missing here
      // still resolves through the full player pool.
      player_ids: r.players ?? [],
      label: labels.get(r.roster_id),
    }));
    const myRoster = me
      ? rosters.find((r) => isRosterOwnedBy(r, me.user_id)) ?? null
      : null;

    const match = matchScreenshotTrade({
      extracted: read.extracted,
      pool,
      rosters: matchRosters,
      myRosterId: myRoster?.roster_id ?? null,
    });
    // Fill "Who's offering" with the same "Team (handle)" the picker offers.
    match.other_manager = canonicalManagerLabel(match.other_manager, rosters, users);
    if (!myRoster) {
      match.side_confidence = "low";
      match.warnings.unshift(
        "Your Sleeper username isn't on this page, so the sides are a guess. Check them.",
      );
    }

    return Response.json({
      ok: true,
      engine_mode: read.mode,
      format: read.extracted.format,
      // The real league name, not the one the image printed.
      league_name: league?.name ?? read.extracted.league_name,
      ...match,
    });
  } catch (err) {
    if (err instanceof ScreenshotReadError) {
      return Response.json({ ok: false, error: err.message }, { status: 422 });
    }
    const e = err instanceof Error ? err : new Error(String(err));
    console.error("[decisions:trade:screenshot]", e.message, e.stack);
    return Response.json(
      { ok: false, error: "Screenshot reader didn't return. Retry in a moment." },
      { status: 500 },
    );
  }
}
