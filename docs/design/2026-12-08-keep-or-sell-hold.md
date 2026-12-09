# Design note: the keep-or-sell card reads the week's one call (issue #564)

Pillar: decision-engine. Serves: help dynasty managers win the decision in front of them; one league never says act and don't act (AI2).

**Goal.** On a league page, the keep-or-sell card and the plan card give one answer about trading this week.

**Cause.** The plan card moves only when the week's call is a sell trade card (`planSale`). The keep-or-sell card printed the raw verdict headline and voices, so a sell lean with no sale that clears the bar read "Lean sell ... cash the chips" over "Hold".

**Fix (shared layer).** `keepOrSellView` reads the same week call. A sell trade card is the move; anything else is a hold: the league call's "Hold" chip, its hold-voiced analysts, what would flip it, and the trade clock from `tradeBy`, the plan card's clock. The scale's ends read "Would sell" and "Would keep going" under a hold.

**Class check.** /home prints league calls as holds already (#499), and the brief prints voices only on trade cards (the move). The parity test now checks both cards on every real league, and checks /home's league calls.
