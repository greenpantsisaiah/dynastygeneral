/**
 * POST /api/coach/[leagueId]?username=...
 *
 * Conversational coach. Takes the user's chat history + new message,
 * builds a fresh league snapshot, packs the most useful context (top
 * archetypes, top available players with ADP, opponent observations,
 * windows), and calls Claude with the SYSTEM_PROMPT identity. Returns
 * the assistant reply.
 *
 * Server-side keeps the API key off the client and lets us assemble
 * the full context with one call. History lives in localStorage on
 * the client and gets re-sent each turn.
 */

import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { budgetPausedBody, checkBudget, recordSpend } from "@/lib/budget";
import { coachModelTimeoutMs, COACH_SLOW_TURN_MS } from "@/lib/coach/time-budget";
import { guardLlmEnforcement } from "@/lib/ops/llm-guard";
import { findInjuredStarterClaims, injuredStarterCorrection } from "@/lib/coach/injured-starter";
import { findOfferDirectionIssue, offerDirectionCorrection } from "@/lib/coach/live-offer";
import { findOwnPickAsks, ownPickAskCorrection } from "@/lib/players/pick-stakes";
import { checkProGate } from "@/lib/auth/paywall";
import { checkCap, recordUse } from "@/lib/consumption/track";
import { capHitCopy } from "@/lib/consumption/window-copy";
import { buildCoachTurn, renderCurrentState } from "@/lib/coach/turn";
import { flagOn } from "@/lib/flags/server";
import { isPlanAvailable } from "@/lib/stripe/client";
import { createClient } from "@/lib/supabase/server";
import { replyRecommendsClosedTrade, tradeClosedCorrection } from "@/lib/coach/trade-closed";
import { bannedPhrasesIn, contextKeys, scrubFieldNames, stripStockFraming } from "@/lib/coach/reply-hygiene";
import { parseCoachRequest } from "@/lib/coach/request";
import { findOwnershipContradictions } from "@/lib/coach/league-identity";
import { currentConversation } from "@/lib/coach/conversation";
import { findLineupContradictions, findMatchupContradictions, unreadLineupClaim, UNREAD_LINEUP_CORRECTION } from "@/lib/coach/lineup-call";
import { buildCoachPrompt } from "@/lib/coach/build-prompt";
import { buildProductEventRow, recordProductEvents } from "@/lib/growth/product-events";

export const runtime = "nodejs";
export const maxDuration = 60;

// The Coach prompt (system prompt, <current_state> payload, guards) is
// built in @/lib/coach/build-prompt so the eval harness sends the model
// exactly what this route sends.

export async function POST(
  req: Request,
  { params }: { params: Promise<{ leagueId: string }> },
) {
  // The function's clock starts here; the model call gets what is left
  // (time-budget.ts), so a slow turn returns a clean reply, never a kill.
  const startedAt = Date.now();
  // Auth required. In beta-open mode any signed-in user passes; the
  // daily Anthropic budget cap is the actual cost ceiling. Falls open
  // in dev (no Supabase configured). In prod returns 401 (sign in)
  // or 402 (when beta mode is off and user is non-Pro).
  const gate = await checkProGate();
  if (!gate.ok) return gate.response;

  const guard = guardLlmEnforcement();
  if (guard) return guard;

  // Rate limit + daily budget check BEFORE any expensive work.
  const ip = clientIpFrom(req);
  const rate = await checkRateLimit("coach", ip);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: `Too many coach calls. Wait ${Math.ceil(rate.reset_ms / 1000)}s and try again.`,
      },
      {
        status: 429,
        headers: {
          "x-ratelimit-limit": String(rate.limit),
          "x-ratelimit-remaining": String(rate.remaining),
          "retry-after": String(Math.ceil(rate.reset_ms / 1000)),
        },
      },
    );
  }
  // Per-user cap. During beta this only OBSERVES; post-beta it
  // enforces. Free: 15/week, Pro: 200/day (extreme protective ceiling).
  // Caps tunable via env vars; see lib/consumption/track.ts.
  if (gate.user.id !== "anonymous-dev") {
    const cap = await checkCap(gate.user.id, "coach", gate.user.tier);
    if (!cap.allowed) {
      const hit = capHitCopy({
        featureLabel: "Coach",
        window: cap.window,
        reason: cap.reason,
        used: cap.used,
        cap: cap.cap,
      });
      return NextResponse.json(
        {
          // Error code kept for existing clients; cap_window and
          // cap_reason say which limit fired.
          error: "daily_cap_reached",
          message: hit.message,
          cap_label: hit.label,
          cap_window: cap.window,
          cap_reason: cap.reason ?? "count",
          cap_used: cap.used,
          cap_max: cap.cap,
          tier: gate.user.tier,
          // Day Pass option for break-through. Inline action, never a
          // modal. Client posts to /api/checkout with plan=day_pass.
          // Reflect the actual configured availability so the UI
          // doesn't show a button that leads to a broken checkout.
          day_pass_available: isPlanAvailable("day_pass"),
        },
        { status: 429 },
      );
    }
  }

  const budget = await checkBudget();
  if (!budget.allowed) {
    return NextResponse.json(budgetPausedBody("Coach"), { status: 503 });
  }

  const { leagueId } = await params;
  const { isValidLeagueId, isValidUsername } = await import(
    "@/lib/sleeper/validate"
  );
  if (!isValidLeagueId(leagueId)) {
    return NextResponse.json(
      { error: "invalid league id" },
      { status: 400 },
    );
  }
  const url = new URL(req.url);
  const username = url.searchParams.get("username")?.trim().replace(/^@/, "") ?? "";
  if (username && !isValidUsername(username)) {
    return NextResponse.json(
      { error: "invalid username" },
      { status: 400 },
    );
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json(
      { error: "request body wasn't readable" },
      { status: 400 },
    );
  }
  const parsed = parseCoachRequest(json);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { message, activePlays, companionBeat } = parsed.data;
  // Only the current conversation reaches the model (conversation.ts): an
  // older chat in the same league never answers a new question (2026-12-14,
  // Isaiah's Dec 11 Stroud chat answered his Loveland question).
  const history = currentConversation(parsed.data.history, {
    now: Date.now(),
    startedAt: parsed.data.conversationStartedAt,
  });

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        reply:
          "[STUB] Coach is offline (no ANTHROPIC_API_KEY). Set the env var to enable real responses.",
      },
      { status: 200 },
    );
  }

  const built = await buildCoachPrompt({
    leagueId,
    username,
    message,
    activePlays,
    companionBeat,
    userId: gate.user.id,
  });
  if (!built.ok) {
    return NextResponse.json({ error: built.error }, { status: built.status });
  }
  const { system, contextPayload, guards, identities, rosteredPlayers, leagueState } = built;
  const client = new Anthropic({ apiKey });


  // Per-turn context injection. The fresh snapshot is wrapped with the
  // current user message so it lands AFTER any prior turns. This makes
  // it the most recent thing the model has seen and resolves the bug
  // where prior assistant turns referencing an earlier pick (e.g.
  // 7.12) overrode the current state (e.g. 9.12). The COACH_CONTRACT
  // tells the model that <current_state> is authoritative when prior
  // turns conflict.
  // Cost guard 2026-04-28: cap re-sent history at 20 messages.
  // Schema permits 40, but late-session turns at 40 messages can
  // reach ~16K+ input tokens, doubling per-turn cost. Slicing the
  // last 20 turns retains all recent context while bounding worst-
  // case input growth. The user-visible difference at most sessions
  // is zero (most coach sessions stay well under 20 turns).
  const COACH_HISTORY_LIMIT = 20;
  const trimmedHistory =
    history.length > COACH_HISTORY_LIMIT
      ? history.slice(-COACH_HISTORY_LIMIT)
      : history;
  const cacheState = flagOn("coach_state_cache", gate.user.id);
  const legacyTurnContent = `${renderCurrentState(contextPayload)}${guards}\n\n${message}`;
  const turn = cacheState
    ? buildCoachTurn({
        system,
        contextPayload,
        history: trimmedHistory,
        guards,
        message,
        nextPickLabel: built.nextPickLabel,
        standingCallName: built.standingCallName,
      })
    : {
        system: [
          {
            type: "text" as const,
            text: system,
            cache_control: { type: "ephemeral" as const },
          },
        ],
        messages: [
          ...trimmedHistory.map((m) => ({ role: m.role, content: m.content })),
          { role: "user" as const, content: legacyTurnContent },
        ] as Anthropic.MessageParam[],
      };

  const modelTimeout = coachModelTimeoutMs(Date.now() - startedAt);
  if (modelTimeout == null) {
    console.error(
      "[coach:slow]",
      JSON.stringify({ leagueId, stage: "context", ms: Date.now() - startedAt }),
    );
    return NextResponse.json(
      {
        error:
          "Coach took too long loading your league and stopped before answering. Your question is still in the box; send it again.",
      },
      { status: 503 },
    );
  }

  let response: Anthropic.Message;
  try {
    response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1500,
      temperature: 0.5,
      system: turn.system,
      // Web search lets the coach pull live KTC pricing, recent injury
      // news, and trade-market commentary when the user asks something
      // the snapshot can't answer. Capped at 3 searches per turn so a
      // single coach call can't burn the budget. The model decides when
      // to invoke; the system prompt tells it to prefer the snapshot's
      // authoritative data and reach for the web only on questions
      // that genuinely require fresh external context.
      tools: [
        {
          type: "web_search_20250305",
          name: "web_search",
          max_uses: 3,
        },
      ],
      messages: turn.messages,
    },
    // Bound the call by what is LEFT of the 60s function limit after the
    // context build, and never retry (a retry cannot fit). A fixed 50s
    // timeout plus the SDK's 2 default retries let a slow turn run past
    // the limit, so the platform killed the function with no log and the
    // browser showed "Failed to fetch" (2026-12-11). See time-budget.ts.
    { timeout: modelTimeout, maxRetries: 0 },
    );
  } catch (err) {
    // Log message + stack per the silent-catch invariant, not just a tag.
    const e = err as { message?: string; stack?: string };
    console.error("[coach]", e?.message, e?.stack);
    const timedOut =
      err instanceof Anthropic.APIConnectionTimeoutError ||
      /timeout|timed out|aborted/i.test(e?.message ?? "");
    return NextResponse.json(
      {
        error: timedOut
          ? "Coach took too long to answer and stopped. Your question is still in the box; send it again, or ask a narrower version."
          : "Coach couldn't reach its model just now. Your question is still in the box; send it again in a moment.",
      },
      { status: 502 },
    );
  }

  const rawText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

  // Post-model ownership check against the same live rosters. A reply
  // that pins a player on the wrong team, or splits one manager into
  // two, gets a correction appended and opens an incident.
  const ownershipIssues = findOwnershipContradictions(
    rawText,
    identities,
    rosteredPlayers,
  );
  if (ownershipIssues.length > 0) {
    console.error(
      "[coach:ownership]",
      JSON.stringify({ leagueId, issues: ownershipIssues.map((i) => i.kind) }),
    );
  }
  // Post-model lineup check against the same lineup call: a reply that puts
  // a bench player in the lineup gets a correction and opens an incident
  // (2026-12-06, 12 Man.: "Barkley ... is starting at RB" from the bench).
  const lineupIssues = findLineupContradictions(rawText, built.lineupCall);
  if (lineupIssues.length > 0) {
    console.error("[coach:lineup-contradiction]", JSON.stringify({ leagueId, players: lineupIssues.map((i) => i.name) }));
  }
  // #219: a matchup called soft against a bottom-3 defense, or a "bench him in case" with auto-subs on.
  const matchupIssues = findMatchupContradictions(rawText, built.lineupCall);
  if (matchupIssues.length > 0) {
    console.error("[coach:lineup-matchup]", JSON.stringify({ leagueId, players: matchupIssues.map((i) => i.name) }));
  }
  const lineupGuess = unreadLineupClaim(rawText, built.lineupUnread);
  if (lineupGuess) console.error("[coach:lineup-unread-claim]", JSON.stringify({ leagueId }));
  const closedTrade = replyRecommendsClosedTrade(rawText, leagueState);
  if (closedTrade) {
    console.error(
      "[coach:trade-closed]",
      JSON.stringify({ leagueId, reason: leagueState.trade_window.open ? null : leagueState.trade_window.reason }),
    );
  }
  // Post-model injury check (#563): a reply that calls an Out / IR player a
  // starter or usable piece this week gets a correction and opens an incident.
  const injuredStarters = findInjuredStarterClaims(rawText, built.statusedPlayers);
  if (injuredStarters.length > 0) {
    console.error(
      "[coach:injured-starter]",
      JSON.stringify({ leagueId, players: injuredStarters.map((i) => `${i.name} (${i.status})`) }),
    );
  }
  // Post-model offer-direction check (#761): a reply that calls the user's
  // stated deal one-sided for the wrong side gets a correction and opens
  // an incident.
  const offerDirection = findOfferDirectionIssue(rawText, built.liveOffer);
  if (offerDirection) {
    console.error(
      "[coach:offer-direction]",
      JSON.stringify({ leagueId, said: offerDirection.said, send: offerDirection.offer.send_value, receive: offerDirection.offer.receive_value }),
    );
  }
  // Post-model own-pick check (pick-stakes.ts): a reply that tells the user
  // to ask for their own pick back from the manager who holds it (and gains
  // when the user loses) gets a correction and opens an incident.
  const ownPickAsks = findOwnPickAsks(rawText, built.pickStakes, built.roundsYouHold);
  if (ownPickAsks.length > 0) {
    console.error("[coach:own-pick-ask]", JSON.stringify({ leagueId, picks: ownPickAsks.map((p) => p.pick) }));
  }
  const holderOf = (pick: { season: string; round: number }) => {
    for (const st of built.pickStakes.values()) {
      if (st.picks.some((p) => p.season === pick.season && p.round === pick.round)) {
        const id = identities.find((i) => i.roster_id === st.holder_roster_id);
        return id?.display ?? "The manager who holds it";
      }
    }
    return "The manager who holds it";
  };
  // Field names never reach the user (reply-hygiene.ts): rewrite, then log.
  const fieldScrub = scrubFieldNames(rawText, contextKeys(contextPayload));
  if (fieldScrub.leaked.length > 0) {
    console.error("[coach:field-leak]", JSON.stringify({ leagueId, fields: fieldScrub.leaked }));
  }
  // Stock framing lines ("The question behind the question is...") come out
  // before the reply ships; each one logged opens an incident.
  const framing = stripStockFraming(fieldScrub.text);
  if (framing.removed.length > 0) {
    console.error("[coach:stock-opener]", JSON.stringify({ leagueId, removed: framing.removed.map((r) => r.slice(0, 80)) }));
  }
  const scrubbed = { ...fieldScrub, text: framing.text };
  const voiceMisses = bannedPhrasesIn(scrubbed.text);
  if (voiceMisses.length > 0) {
    console.error("[coach:voice]", JSON.stringify({ leagueId, phrases: voiceMisses }));
  }
  const text = `${ownershipIssues.length
    ? `${scrubbed.text}\n\nCorrection from your Sleeper rosters: ${ownershipIssues
        .map((i) => i.detail)
        .join(" ")}`
    : scrubbed.text}${lineupIssues.length ? `\n\nCorrection from your Sleeper lineup: ${lineupIssues.map((i) => i.detail).join(" ")}` : ""}${matchupIssues.length ? `\n\nCorrection from this week's matchups: ${matchupIssues.map((i) => i.detail).join(" ")}` : ""}${lineupGuess ? UNREAD_LINEUP_CORRECTION : ""}${closedTrade ? tradeClosedCorrection(leagueState) : ""}${injuredStarterCorrection(injuredStarters)}${offerDirectionCorrection(offerDirection)}${ownPickAskCorrection(ownPickAsks, holderOf)}`;

  // Record spend AFTER the call succeeds. Best-effort; don't block
  // the response on a bookkeeping failure. web_search_requests is
  // billed separately from tokens by Anthropic (~$10 per 1k); pass
  // it through so the budget cap reflects real cost on search-
  // augmented turns.
  await recordSpend({
    model: "claude-sonnet-4-6",
    input_tokens: response.usage.input_tokens,
    output_tokens: response.usage.output_tokens,
    cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens:
      response.usage.cache_creation_input_tokens ?? 0,
    web_search_requests:
      response.usage.server_tool_use?.web_search_requests ?? 0,
    userId: gate.user.id !== "anonymous-dev" ? gate.user.id : null,
  }).catch(() => {});
  const turnMs = Date.now() - startedAt;
  if (turnMs > COACH_SLOW_TURN_MS) {
    console.error("[coach:slow]", JSON.stringify({ leagueId, stage: "turn", ms: turnMs }));
  }
  console.info(
    `[coach:usage] ms=${turnMs} layout=${cacheState ? "cached_state" : "legacy"} input=${response.usage.input_tokens} cache_read=${response.usage.cache_read_input_tokens ?? 0} cache_write=${response.usage.cache_creation_input_tokens ?? 0} output=${response.usage.output_tokens}`,
  );

  // Per-user daily counter. Records every successful Coach turn so
  // analytics + post-beta enforcement work. Best-effort.
  if (gate.user.id !== "anonymous-dev") {
    await recordUse(gate.user.id, "coach", gate.user.tier);
    // Activation and week-2 return (#365): fire-and-forget, never throws.
    void recordProductEvents([buildProductEventRow({ event: "coach_turn", userId: gate.user.id, leagueId, source: "direct" })]);
  }

  // Server-side chat history mirror. Pro-tier benefit: cross-device
  // continuity. Best-effort; localStorage on the client is the
  // Per founder direction 2026-05-14: Coach should remember
  // conversations across devices for ALL signed-in users (not just
  // Pro). Persistence is no longer the Pro perk; cross-device
  // continuity is a baseline expectation for an authenticated
  // product. The `anonymous-dev` synthetic user (dev-mode-only,
  // returned when Supabase is unconfigured locally) still skips
  // persistence so local development doesn't write rows under a
  // fake user_id.
  if (gate.user.id !== "anonymous-dev") {
    try {
      const supabase = await createClient();
      // supabase-js returns { error } instead of throwing, so check it: an
      // unchecked insert dropped turns silently and every Coach count read low.
      const { error: persistErr } = await supabase.from("chat_history").insert([
        {
          user_id: gate.user.id,
          league_id: leagueId,
          role: "user",
          content: message,
        },
        {
          user_id: gate.user.id,
          league_id: leagueId,
          role: "assistant",
          content: text || "(no response)",
        },
      ]);
      if (persistErr) console.error("[coach:persist]", persistErr.message, persistErr.code ?? "");
    } catch (err) {
      // Persistence failure shouldn't fail the chat reply. Log + move on.
      console.error("[coach:persist]", err);
    }
  }

  return NextResponse.json({
    reply: text || "(no response)",
    usage: {
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      cache_read: response.usage.cache_read_input_tokens ?? null,
      cache_creation: response.usage.cache_creation_input_tokens ?? null,
    },
  });
}
