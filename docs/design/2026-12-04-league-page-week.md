# Design note: the league page shows /home's week moves

- **Pillar and purpose.** `league-page`: characterize one team and give its moves, with the reasoning one tap away. Its parent is `win-the-decision`. It also touches `home` (which decision to make first, and where) and `decision-engine` (the one build of the week's decisions).
- **The user problem.** Launch gate, Dec 4, izzydabomb on prod at 390px and 1280px. 6 of 8 league pages led with "Nothing to trade this week" while /home named a lineup move in the same league: LeQuint over Bigsby in Dynasty Disasters, Monangai over Price in Finders Keepers, and the Caleb Douglas contingency in 12 Man. This is issue #298.
- **Designed from the purpose.** A league page is one league's slice of the same week /home shows. Build the week once, then slice it per league. The page shows the moves first (lineup, claims, waiver checks, trade), then the keep-or-sell call. The page used `leagueDecision`, a one-league model with no league week, so it could never see a lineup move or a claim. That model is replaced in season. It is kept outside the regular season, where the week has no moves.
- **One source of truth.** `src/lib/decisions/week-decisions.ts` (CANONICAL_SOURCES "The week's decisions") composes the existing canonicals:
  - `buildBriefLeagues` and the lineup panel
  - `buildTradeDeskModel`, `pinEmailedClaims`, `buildDecisionItems` and `overlayEmailedTrades`

  Claims (`topClaims`) and trade cards (`MAX_CARDS`) are capped across leagues, so the page reads all leagues, not just its own. Building from one league named claims that /home had dropped. A lint bans app-side `buildTradeDeskModel`.
- **Failure modes.**
  - **Stale or contradictory:** prevented by the single build. Emailed overlays apply only when the signed-in user views their own team.
  - **Broken:** if the week fails to load, the page logs `[hub:week]` and falls back to the keep-or-sell call. If the lineup panel is slow, it gives up after 20 seconds.
  - **Edge cases:** redraft, dynasty, and the deadline having passed all go through the same path.
- **What breaks at scale.** The league page now builds every league the user has, as /home already does. If page latency becomes a problem, the next step is to share one cached build between /home and the league page.
- **How we will know it works.**
  - `evals/league-page-parity.test.ts`: on the real-league snapshot, every league page matches /home and leads with a move when there is one.
  - Journey `league-page-first-move`: #298 is no longer a known-open issue, so the journey fails if it comes back.
  - Journey `league-page-same-call`: now partially covered.
  - Logs: `[hub:week]` and `[hub:week:lineups]` open incidents.
