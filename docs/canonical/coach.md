# Canonical sources: Coach

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

### Coach injured-player check (no Out / IR player called a starter)

- **Canonical**: `findInjuredStarterClaims(reply, players)`, `injuredStarterCorrection(issues)`, `isUnavailable(status)` in `src/lib/coach/injured-starter.ts`; the unavailable set is `UNAVAILABLE_STATUSES` (`strategy/verdict/ask.ts`), the trade desk's.
- **Returns**: one issue per unavailable player a reply calls a starter or usable piece this week without saying his status; the route logs `[coach:injured-starter]` (opens an incident) and appends the correction.
- **Inputs**: `CoachPrompt.statusedPlayers`: `me.players[]` and every `opponents[i].roster[]` entry, each with `injury_status` from the same Sleeper read (`resolvePlayers`) the lineup call uses. Prompt rule "Injured players in trades" names the field; lint-mirrored in `REQUIRED_IN_COACH`.
- **Anti-pattern**: an opponent roster entry shipped to Coach without `injury_status`, or a second "can he play" status set.
- **Bug class avoided**: issue #563 (coach-quality r003, Dynasty Disasters): a trade answer called Drake Maye a usable starter while Sleeper listed him Out. Locked by `evals/coach-injured-starter.test.ts` (real-league snapshot).

### Coach trade direction (a stated offer's sides, checked after the reply)

- **Canonical**: `buildLiveOffer({ message, players, identities, myRosterId, valueOf })`, `findOfferDirectionIssue(reply, offer)` and `offerDirectionCorrection(issue)` in `src/lib/coach/live-offer.ts`; built in `buildCoachPrompt` as `CoachPrompt.liveOffer`.
- **Returns**: for a turn that names a trade, which named players the user sends (his roster) and receives (one other roster), both sums on the trade-pricing scale (`pricing.player_values`), the direction through `offerFairness(..., "incoming")`, and who gains past `FAIR_BAND`. Sides come from ownership, never grammar; a surname alone counts only capitalized and unambiguous; a pick named beside the received side marks the offer incomplete, and an incomplete offer never fires the check.
- **Rule**: a reply that calls the deal one-sided for the wrong side logs `[coach:offer-direction]` (opens an incident) and gets the correction appended. The offer is NOT shown to the model: a `[LIVE OFFER]` block lost the paired gate 6 of 6 (2026-12-20), because Coach padded the user's side to "balance" a deal that favored him.
- **Anti-pattern**: a second "who wins this trade" reader, or reading sides from "for" / "send" wording.
- **Bug class avoided**: issue #761 (test-set r019): Coach priced 28.0 sent for 42.6 received and called it "lopsided in Chris's favor". Locked by `evals/coach-live-offer.test.ts` (real-league snapshot).

### Coach conversation boundary (what history Coach reads)

- **Canonical**: `conversationStartIndex(messages, { now, startedAt })` and `currentConversation(messages, opts)` in `src/lib/coach/conversation.ts` (`CONVERSATION_GAP_MS`, 6 hours).
- **Returns**: the messages of the current conversation: after the last pause of 6 hours or more, after the New conversation tap (`conversation_started_at`), and after any untimed message ahead of timed ones; nothing when the last message is older than the gap. A history with no times is kept whole (older clients).
- **Consumers**: the Coach route (the history sent to the model) and the chat (`coach-chat.tsx`, the "Coach does not read the messages above" divider and the New conversation button). Messages carry `ts`; `parseCoachRequest` keeps it.
- **Anti-pattern**: sending a league's whole stored chat to the model, or a client-only trim the server does not enforce.
- **Bug class avoided**: 2026-12-14 Isaiah, Dynasty Disasters: a Loveland offer answered with his Dec 11 Stroud talk. Locked by `evals/coach-conversation.test.ts`.

### Coach reply hygiene (no field names on a phone)

- **Canonical**: `scrubFieldNames(reply, keys)` + `contextKeys(payload)` in `src/lib/coach/reply-hygiene.ts`, run on every Coach reply; leaks log `[coach:field-leak]` (opens an incident). Prompt rule "Write for a phone" in the Coach route.
- **Anti-pattern**: a reply that cites a context key (`taxi_advisable`) instead of plain words.
- **Bug class avoided**: 2026-12-03 Isaiah, Europa: "it's almost incomprehensible". Locked by `evals/drop-call.test.ts`.
- **Stock framing lines**: `stripStockFraming(reply)` in the same file drops any sentence that restates or reframes the question ("the question behind the question", "what you're really asking", "great question", "here's both"); removals log `[coach:stock-opener]`. Prompt rule "Answer first, no framing line". The route, `coach-eval.ts` and `coach-probe.ts` all run it, so the scored reply is the shipped one. Bug: 2026-12-14 Isaiah, "the question behind the question" literally every time; the old prompt rule mandated it. Locked by `evals/coach-stock-opener.test.ts`.

### Trade window and season clock for Coach (league_state)

- **Canonical**: `tradeWindow(rules, nflWeek)` in `src/lib/strategy/verdict/trade-window.ts`, wrapped for Coach by `buildLeagueState` + `tradeClosedGuard` / `seasonClockGuard` / `replyRecommendsClosedTrade` in `src/lib/coach/trade-closed.ts`.
- **Returns**: `LeagueState` = `{ season, week, season_type, trade_window }`, shipped to Coach as `league_state` on every turn.
- **Rule**: while `trade_window.open` is false, no surface recommends a trade, partner, offer or ask; Coach gets a pre-model [GUARD] on every turn and a post-model check logs `[coach:trade-closed]` (opens an incident) and appends a correction. During the season Coach never names training camp as the next checkpoint.
- **Anti-pattern**: reading the trade window only from a flagged object (`contend_or_sell.trade_window`), or re-parsing `settings.trade_deadline` in a surface.
- **Bug class avoided**: 2026-12-01 Isaiah, Europa: Coach said "offer Waller to jonfromchicago" after the week-12 deadline, and "hold through training camp" on December 1. Locked by `evals/coach-trade-closed.test.ts`, lint-mirrored in `REQUIRED_IN_COACH`, eval case r009.

### Coach lineup call (this week's start/sit for Coach)

- **Canonical**: `loadCoachLineupCall(args)` / `coachLineupCall(l, week)` in `src/lib/coach/lineup-call.ts`, a thin adapter over the game-day canonicals (`loadLineupPanel`, `rowLine`, `lineupMoves`, `actionVerb`).
- **Returns**: `{ week, verb, verdict, moves, locks, starters }`, shipped to Coach as `me.lineup_call`; `verdict` is the exact line /home's lineup card prints beside the league's button, `moves` the Game Day email's moves.
- **Rule**: Coach opens a lineup answer with this call and never says the lineup or matchup is out of its context while it is present; the unread-surface guard skips lineup questions then. Every `me.players` entry carries `injury_status`. Lint-mirrored in `REQUIRED_IN_COACH`.
- **Anti-pattern**: Coach re-deriving a start/sit, or a Coach payload with no lineup call while /home shows one.
- **Bug class avoided**: launch gate 2026-12-04 (Dynasty Disasters, 390px): /home said start LeQuint Allen over Tank Bigsby; Coach said the matchup was not in its context and listed Jayden Higgins (IR) as a starter. Locked by `evals/coach-lineup-call.test.ts`.

### Coach prompt (system prompt, current_state payload, guards)

- **Canonical**: `buildCoachPrompt(args)` in `src/lib/coach/build-prompt.ts` (with `COACH_CONTRACT`, `CONTEND_OR_SELL_PROMPT`)
- **Returns**: `{ system, contextPayload, guards, identities, rosteredPlayers, leagueState, nextPickLabel, standingCallName }`, or `{ ok: false, status, error }` when the league is missing.
- **Consumers**: the Coach route (`api/coach/[leagueId]/route.ts`, which keeps auth, caps, the model call and post-model checks) and the Coach eval harness (`scripts/coach-eval.ts`, CI `coach-eval.yml`).
- **Anti-pattern**: building Coach context or prompt text inside the route, or a harness that re-creates the prompt. The scored prompt must be the shipped prompt. `evals/coach-prompt.test.ts` checks the route calls the builder, builds no payload of its own, and that the harness uses the route's model, sampling and tools.
- **Bug class avoided**: 2026-12-01 Coach could not be scored: the route built the prompt inline, so nothing outside an HTTP request could produce it (PR #89 closed stale), and every Coach PR merged without a score.
