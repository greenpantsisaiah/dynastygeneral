# Buyers are teams short at the position (issue #196)

Pillar: trade-desk (contend-or-sell verdict). Serves: help the manager win the sell decision with a buyer who actually needs the player.

## Problem
`rankBuyers` took the top 3 by title odds weighted by need, then the brief and /home filtered for short teams (`isShortAt`). Deep contenders filled the top 3, so the league card and Coach named teams with more startable players than starter slots, and when all three were deep the brief and /home said "No team is short at RB" while short teams existed. Real case, 12 Man. week 12, Saquon Barkley: Willfredson 6 for 4, MrFinance19 5 for 4, GrizzlyAdams 6 for 4; Mafew666 4 for 4 and rexrdot 3 for 4 were short.

## Change
`isShortAt` moves into `verdict/buyers.ts` (model.ts re-exports it) and `rankBuyers` applies it before the top 3 is taken. Every surface (league card, brief, /home, Coach) now names only short teams, and names them whenever one is eligible.

## Not in this change
The second question on #196 (Saquon is a starter yet the card says selling costs almost nothing) is a weekly-points-lost question for stats-steward.

## Proof
`evals/buyers-short-at.test.ts` on the real-league snapshot (live week and last open trade week).
