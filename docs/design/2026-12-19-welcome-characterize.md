# Design note: characterize-first welcome (welcome12)

Pillar: signup-onboarding. Parent purpose: help a new dynasty manager win the decision in front of him, then pay.

Goal: a new signup opens the welcome and sees, per dynasty team, what kind of team it is against his league, what research says that means long term, and the one move. Isaiah approved mockup v2 on 2026-12-18 ("This is perfection").

Order per league card (Isaiah's first principles, 2026-12-18):
1. Characterize: plan chip, roster value and future picks rank bars, room chips, builds map (signed PNG), plan mix of the league.
2. Research: one cited finding (RB age, WR age, WR draft round) with the reader's players placed on it. No citation, no line (`WELCOME_RESEARCH` in `src/lib/email/welcome-read.ts`).
3. Move: the scout's sell or hold line with the trade clock.

Sources: `DeskLeague.plan`, `DeskLeague.builds`, `loadLeagueScout` (offseason sells, buyers, `myRoster`), `peakWindow` / `peakPosition` (`age-curve.ts`), `slotLabel`, `planName`. No new computation of plans, builds or sells.

Email safety: tables only, no SVG, `background-color` plus `bgcolor`, map is an `<img>`.

Proof: `evals/welcome-characterize.test.ts` (real-league snapshot, every league alone and together).
