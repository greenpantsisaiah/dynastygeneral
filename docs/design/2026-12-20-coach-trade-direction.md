# Design note: Coach trade direction (a stated offer's sides)

Pillar: coach. Issue #761 (test-set r019).

Purpose: when a manager asks Coach about a specific trade, Coach must say who the deal favors the right way round. A reply that prices 28.0 sent for 42.6 received and calls it lopsided for the other manager breaks the decision in front of him.

Facts and their one source:
- Sides: `buildLiveOffer` (src/lib/coach/live-offer.ts) reads the named players from the message, the user's roster and one other roster (`managerIdentities`), never "for" or "send" wording.
- Values: `pricing.player_values`, the same trade-pricing scale Coach already cites.
- Direction words: `offerFairness(..., "incoming")` (verdict/ask.ts), the pasted-offer check's wording.

Check: after the reply, `findOfferDirectionIssue` flags a reply that calls the deal one-sided for the wrong side; the route logs `[coach:offer-direction]` (opens an incident) and appends `offerDirectionCorrection`, totals printed with their unit ("28.0 value").

Not shipped: a pre-model `[LIVE OFFER]` block. It lost the paired gate 7 comparison 6 of 6, so the offer is not shown to the model; the prompt bytes are unchanged.

Failure modes checked (evals/coach-live-offer.test.ts, real-league snapshot): the r019 three-for-one Loveland offer read both ways round, a message with no trade words (no offer), a surname two players share (left out), a named pick (offer incomplete, never fires), an even deal described either way (left alone), and the offer prices matching the Coach pricing block.
