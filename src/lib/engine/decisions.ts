import { runStructured, type RunResult } from "./anthropic";
import { assembleContext, renderContextForPrompt } from "./context";
import { repairAnalysts } from "./analyst-templates";
import { checkMotiveClaims, checkOfferFacts } from "./offer-claims";
import { checkGrounding, checkOfferClaims, groundingFeedback, mergeIssues, type GroundingIssue } from "./grounding";
import { loadOfferValues } from "./offer-pricing";
import { renderOfferValues, type OfferValues } from "./offer-values";
import {
  pickOutputJsonSchema,
  pickOutputSchema,
  strategyClarifyOutputJsonSchema,
  strategyClarifyOutputSchema,
  tradeIncomingOutputJsonSchema,
  tradeIncomingOutputSchema,
  tradeOutboundOutputJsonSchema,
  tradeOutboundOutputSchema,
  type AnalystTake,
  type PickOutput,
  type StrategyClarifyOutput,
  type StrategyState,
  type TradeIncomingOutput,
  type TradeOutboundOutput,
} from "./schemas";

function declaredLine(declared?: StrategyState | null): string {
  if (!declared || declared === "undetermined") return "";
  return `**Declared strategy: ${declared}** (locked by user; treat this as the source of truth and override inferred if they disagree)\n`;
}

/**
 * Decision entry points. Each function assembles context, builds a tight
 * user message, and asks the engine to invoke the matching tool.
 */

// ── Pick ──────────────────────────────────────────────────────────────────

export type PickDecisionInput = {
  leagueId: string;
  sleeperUsername?: string | null;
  currentPick: string; // "5.9" or "pick 57"; user-provided
  availablePlayers: string[]; // user-pasted names
  notes?: string | null;
  declaredStrategy?: StrategyState | null;
};

export async function runPickDecision(
  input: PickDecisionInput,
): Promise<RunResult<PickOutput>> {
  const ctx = await assembleContext({
    leagueId: input.leagueId,
    sleeperUsername: input.sleeperUsername ?? null,
  });

  const userMessage = [
    `# Decision: Pick`,
    ``,
    declaredLine(input.declaredStrategy),
    `I'm on the clock at **${input.currentPick}**.`,
    ``,
    `## Available players (I've typed what I can see)`,
    ...input.availablePlayers.map((p) => `- ${p}`),
    ``,
    input.notes ? `## Notes\n${input.notes}\n` : "",
    `## Context`,
    renderContextForPrompt(ctx),
    ``,
    `Make a decisive recommendation. Invoke the \`pick_decision\` tool with the structured result. Name the opportunity cost explicitly. No prose outside the tool call.`,
  ]
    .filter(Boolean)
    .join("\n");

  return runStructured({
    toolName: "pick_decision",
    toolDescription:
      "Emit a structured pick recommendation for the current slot, grounded in the provided league/roster/strategy context.",
    inputJsonSchema: pickOutputJsonSchema as unknown as Record<string, unknown>,
    outputSchema: pickOutputSchema,
    userMessage,
    model: "sonnet",
    maxTokens: 1200,
    temperature: 0.35,
  });
}

// ── Trade: incoming ───────────────────────────────────────────────────────

export type TradeIncomingInput = {
  leagueId: string;
  sleeperUsername?: string | null;
  offer: {
    you_send: string[];
    you_receive: string[];
    other_manager?: string | null;
  };
  notes?: string | null;
  declaredStrategy?: StrategyState | null;
};

// Trade run result extends the generic RunResult with the team
// display name from the snapshot. Used by the route handler to
// expose the team_display to the client (which forwards it to the
// share creation endpoint when the user clicks Share verdict).
// Snapshot already has the team name; we surface it here so the
// route doesn't need a duplicate fetch.
export type TradeRunResult<T> = RunResult<T> & {
  teamDisplay: string | null;
};

export async function runTradeIncoming(
  input: TradeIncomingInput,
): Promise<TradeRunResult<TradeIncomingOutput>> {
  const ctx = await assembleContext({
    leagueId: input.leagueId,
    sleeperUsername: input.sleeperUsername ?? null,
  });

  // Every piece of the offer priced on the one scale (#176 rebuild): the
  // analysts quote these numbers instead of inventing them. A failure here
  // degrades to no block; the grounding check below still holds.
  let offerBlock = "";
  let offer: OfferValues | null = null;
  try {
    offer = await loadOfferValues(ctx, { ...input.offer, other_manager: input.offer.other_manager ?? null });
    offerBlock = renderOfferValues(offer);
  } catch (err) {
    console.error("[trade:offer-values]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }

  const userMessage = [
    `# Decision: Incoming trade`,
    ``,
    declaredLine(input.declaredStrategy),
    `## Offer`,
    `**I send:** ${input.offer.you_send.join(", ")}`,
    `**I receive:** ${input.offer.you_receive.join(", ")}`,
    input.offer.other_manager ? `**From:** ${input.offer.other_manager}` : "",
    ``,
    offerBlock ? `${offerBlock}\n` : "",
    input.notes ? `## Notes\n${input.notes}\n` : "",
    `## Context`,
    renderContextForPrompt(ctx),
    ``,
    `Decide accept / counter / decline / wait. Invoke the \`trade_incoming_decision\` tool. Every output must include a walk-away floor and an explicit opportunity cost. If counter, include a copy-ready message.`,
  ]
    .filter(Boolean)
    .join("\n");

  const run = (message: string) =>
    runStructured({
      toolName: "trade_incoming_decision",
      toolDescription:
        "Emit a structured decision for an incoming trade offer, including walk-away floor and negotiation message when appropriate.",
      inputJsonSchema: tradeIncomingOutputJsonSchema as unknown as Record<
        string,
        unknown
      >,
      outputSchema: tradeIncomingOutputSchema,
      userMessage: message,
      model: "sonnet",
      maxTokens: 1800, // +300 for the three analysts (each one sentence)
      temperature: 0.35,
    });

  // Grounding: every number cited must be in the message we sent, and claims
  // about pick timing, slot, experience and motive must match the offer
  // facts. One retry names what failed; whatever still fails is repaired per
  // voice or bullet (repairVerdict), never by dropping the analysts row.
  let result = await run(userMessage);
  if (result.mode === "live") {
    let issues = tradeGroundingIssues(result.output, userMessage, offer, offerBlock, input.offer.other_manager ?? null);
    // Retry only when the first call left room under the route's limit.
    if (issues.length > 0 && result.latencyMs < 30_000) {
      console.warn("[trade:grounding-retry]", JSON.stringify(issues));
      const retry = await run(`${userMessage}\n\n${groundingFeedback(issues)}`);
      result = { ...retry, latencyMs: result.latencyMs + retry.latencyMs };
      issues = tradeGroundingIssues(result.output, userMessage, offer, offerBlock, input.offer.other_manager ?? null);
    }
    result = { ...result, output: repairVerdict(result.output, issues, offer, input.offer.other_manager ?? null) };
  }
  return { ...result, teamDisplay: ctx.me.team_name };
}

/** What the opponent read says when nobody was named as the sender. */
export const NO_OFFERER_READ = "No manager was named as the sender, so there is no read on their side. Judge the offer on its prices and your roster.";

/**
 * After the retry, fix only what still fails (#268, #269): a failing analyst
 * voice is rebuilt from the priced offer (the row never disappears), a
 * bullet with a false claim is dropped while two remain, and an opponent read
 * with an invented motive becomes the plain no-read line. Each repair logs a
 * tagged line (an incident opens). Other failures ship with a log.
 */
export function repairVerdict(out: TradeIncomingOutput, issues: GroundingIssue[], offer: OfferValues | null, offerer: string | null = null): TradeIncomingOutput {
  if (issues.length === 0) return out;
  let next = out;
  const failingVoices = new Set<AnalystTake["voice"]>();
  for (const i of issues) {
    const m = i.field.match(/^analysts\[\d+\] (\w+)$/);
    if (m) failingVoices.add(m[1] as AnalystTake["voice"]);
  }
  if (failingVoices.size > 0) {
    const rebuilt = repairAnalysts(out.analysts, failingVoices, offer);
    for (const v of failingVoices) {
      const issue = issues.find((i) => i.field.endsWith(` ${v}`));
      console.error(offer ? "[trade:analyst-rebuilt]" : "[trade:analyst-dropped]", JSON.stringify({ voice: v, numbers: issue?.numbers, claims: issue?.claims }));
    }
    next = { ...next, analysts: rebuilt };
  }
  const badBullets = new Set(
    issues.filter((i) => i.field.startsWith("reasoning[") && (i.claims?.length ?? 0) > 0).map((i) => Number(i.field.match(/\[(\d+)\]/)![1])),
  );
  if (badBullets.size > 0 && out.reasoning.length - badBullets.size >= 2) {
    console.error("[trade:reasoning-claim-dropped]", JSON.stringify(issues.filter((i) => i.field.startsWith("reasoning["))));
    next = { ...next, reasoning: out.reasoning.filter((_, idx) => !badBullets.has(idx)) };
  }
  if (issues.some((i) => i.field === "opponent_read" && (i.claims?.length ?? 0) > 0) && !(offer ? offer.offerer : offerer?.trim())) {
    console.error("[trade:opponent-read-reset]", JSON.stringify(issues.filter((i) => i.field === "opponent_read")));
    next = { ...next, opponent_read: NO_OFFERER_READ };
  }
  const handled = (f: string) =>
    f.startsWith("analysts") || f === "opponent_read" || (f.startsWith("reasoning[") && badBullets.size > 0 && next.reasoning !== out.reasoning);
  const left = issues.filter((i) => !handled(i.field));
  if (left.length > 0) console.error("[trade:reasoning-ungrounded]", JSON.stringify(left));
  return next;
}

/** The fields of an incoming-trade verdict that may cite numbers. */
export function tradeGroundingIssues(
  out: TradeIncomingOutput,
  context: string,
  offer: OfferValues | null = null,
  offerBlock = "",
  /** Who sent it: null = the user left it blank; undefined = the caller does not say (no motive check without a priced offer). */
  offerer?: string | null,
): GroundingIssue[] {
  const fields = [
    ...(out.analysts ?? []).map((a, i) => ({ field: `analysts[${i}] ${a.voice}`, text: a.line })),
    { field: "recommendation", text: out.recommendation },
    ...out.reasoning.map((r, i) => ({ field: `reasoning[${i}]`, text: r })),
    { field: "opportunity_cost", text: out.opportunity_cost },
    { field: "walk_away_floor", text: out.walk_away_floor },
  ];
  const general = checkGrounding(fields, context);
  if (!offer || !offerBlock) {
    // Unpriced: no facts to hold timing or experience to, but a motive for a manager nobody named is still invented.
    return offerer === undefined || offerer?.trim() ? general : mergeIssues(general, checkMotiveClaims([{ field: "opponent_read", text: out.opponent_read }, ...fields]));
  }
  // Claims about timing, slot, experience and motive also cover the opponent read.
  const claimFields = [...fields, { field: "opponent_read", text: out.opponent_read }];
  return mergeIssues(
    mergeIssues(general, checkOfferClaims(fields, [...offer.send, ...offer.receive], offerBlock)),
    checkOfferFacts(claimFields, offer),
  );
}

// ── Trade: outbound ───────────────────────────────────────────────────────

export type TradeOutboundInput = {
  leagueId: string;
  sleeperUsername?: string | null;
  target:
    | { kind: "player"; name: string }
    | { kind: "manager"; name: string }
    | { kind: "pick"; name: string };
  willingToMove?: string[];
  notes?: string | null;
  declaredStrategy?: StrategyState | null;
};

export async function runTradeOutbound(
  input: TradeOutboundInput,
): Promise<TradeRunResult<TradeOutboundOutput>> {
  const ctx = await assembleContext({
    leagueId: input.leagueId,
    sleeperUsername: input.sleeperUsername ?? null,
  });

  const targetLabel =
    input.target.kind === "player"
      ? `player **${input.target.name}**`
      : input.target.kind === "manager"
        ? `manager **${input.target.name}**`
        : `the **${input.target.name}** pick (rookie or current draft pick the user wants to acquire from its current owner; price it using the pricing.pick_values block, identify the current owner from snapshot.draft, and frame the angle around that manager's roster needs)`;

  const userMessage = [
    `# Decision: Outbound trade`,
    ``,
    declaredLine(input.declaredStrategy),
    `I'm targeting ${targetLabel}.`,
    input.willingToMove && input.willingToMove.length > 0
      ? `\n**I'm open to moving:** ${input.willingToMove.join(", ")}`
      : "",
    ``,
    input.notes ? `## Notes\n${input.notes}\n` : "",
    `## Context`,
    renderContextForPrompt(ctx),
    ``,
    `Build an attack. Invoke the \`trade_outbound_decision\` tool with 2-3 tiered packages (conservative / fair / aggressive), a copy-ready opener, and a walk-away floor. Lead with the opponent's incentive, not our ask.`,
  ]
    .filter(Boolean)
    .join("\n");

  const result = await runStructured({
    toolName: "trade_outbound_decision",
    toolDescription:
      "Emit a structured outbound trade attack: angle, packages, opener, walk-away floor.",
    inputJsonSchema: tradeOutboundOutputJsonSchema as unknown as Record<
      string,
      unknown
    >,
    outputSchema: tradeOutboundOutputSchema,
    userMessage,
    model: "sonnet",
    maxTokens: 1800,
    temperature: 0.4,
  });
  return { ...result, teamDisplay: ctx.me.team_name };
}

// ── Strategy clarify ──────────────────────────────────────────────────────

export type StrategyClarifyInput = {
  leagueId: string;
  sleeperUsername?: string | null;
  declaredStrategy?: StrategyState | null;
};

export async function runStrategyClarify(
  input: StrategyClarifyInput,
): Promise<RunResult<StrategyClarifyOutput>> {
  const ctx = await assembleContext({
    leagueId: input.leagueId,
    sleeperUsername: input.sleeperUsername ?? null,
  });

  const userMessage = [
    `# Decision: Strategy clarify`,
    ``,
    declaredLine(input.declaredStrategy),
    `What am I actually building? Which strategies remain open, and which have closed?`,
    ``,
    `## Context`,
    renderContextForPrompt(ctx),
    ``,
    `Invoke the \`strategy_clarify\` tool. Do not hedge. Be decisive about what's closed so I don't drift into it.`,
  ].join("\n");

  return runStructured({
    toolName: "strategy_clarify",
    toolDescription:
      "Emit a structured strategy assessment with state, signals, strengths, drift risks, next moves, and closed strategies.",
    inputJsonSchema: strategyClarifyOutputJsonSchema as unknown as Record<
      string,
      unknown
    >,
    outputSchema: strategyClarifyOutputSchema,
    userMessage,
    model: "opus", // deeper synthesis benefits from Opus
    maxTokens: 2000,
    temperature: 0.35,
  });
}
