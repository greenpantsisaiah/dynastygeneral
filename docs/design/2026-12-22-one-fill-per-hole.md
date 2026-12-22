# Design note: one answer per lineup hole

Pillars: lineup-waivers, game-day-email, home. Issue #1036 (follows #1041/#1042, PR 1051).

Purpose: a manager whose starter can't play, or whose starting spot is empty, gets one move for that spot. The lineup card and the claim card on the same page must never name two different adds or drops for it ("nobody outside this week's lineup can be cut for Colby Parkinson" beside "Add Colby Parkinson, drop Bucky Irving", 777., Dec 20).

One source: the lineup builder (`buildLeagueLineup`) answers each hole: a bench fit, a slide, a free agent and his drop, or no pickup worth a cut. `holeCalls(l)` (src/lib/decisions/hole-calls.ts) reads those answers; `claimsBesideLineup` keeps a claim for a hole (an empty-slot claim, or one that starts this week) only when it names the same add and drop. Two exceptions: a claim the lineup fix already explains (the #476 note) stays, with that note, and value stashes are not about this week's lineup, so they stay.

Consumers: `composeWeekDecisions` (/home and the league page) and `composeGameDayEmail`. The Tuesday brief builds its claims before any lineup exists and is unchanged.

Not in scope: making waiverClaims call the lineup builder directly (a larger merge of two engines, logged for the rearchitecture).

Failure modes checked on the Dec 22 real-league capture: Isaiah's seat in every league plus lincolnenglish (12 Man.) and thomas798354 (777.); the real 12 Man. RB claim against four changed lineup answers (pass over, different drop, different free agent, bench fill), the agreeing claim, an explained claim, a stash.
