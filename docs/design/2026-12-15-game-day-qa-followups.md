# Game Day QA follow-ups to #694 (2026-12-15)

Pillar: game-day-email, lineup-waivers, decision-engine. Purpose: help a manager win the lineup decision in front of them. One page never argues with itself.

design-qa on #694 found three older faults. Each is fixed at the shared layer:

1. **The drop analysts argued to cut a player who plays this week (OR35).** /home's Imaginary Football claim read "Gambler would cut Caleb Douglas instead of Raheim Sanders", and the lineup card beside it had an inactives check on Douglas, who starts. A first fix that skipped only Sleeper's starters moved the dissent to Braelon Allen, the player the lineup move starts. The rule is therefore "plays this week": Sleeper's starters after the lineup moves, plus the players those moves start (`playingThisWeek`, `LineupDesk.playing`). Each analyst keeps his own cut order (`DropVoiceRead.order`) and skips anyone who plays (`lineupVoices`). The engine's call never changes. The brief and Coach skip Sleeper's starters (`dropVoices(..., { lineup })`, `RosterSnapshot.starter_player_ids`), because they have no lineup plan.
2. **The too-late line split one league into two sentences.** "Dynasty Disasters plays without a QB: every bench fit has kicked off. Tank Bigsby is on IR and locked in" left the second fact without a league. `missedLine` now joins every too-late fact into its league's one sentence with a semicolon.
3. **One pair, said twice.** The 12 Man. Johnson and Mumpfield pair showed under "Where the analysts split" and again under "No clear swap". `seasonLeaders` now skips a bench player who is already a role hold, as it already did for close calls, so every surface (email, /home verdict, league page) says the pair once.

Proof: `evals/game-day-too-late-and-claims.test.ts` sections 5 and 6, on the week-14 regular-season pin, plus known-input checks for the re-read.
