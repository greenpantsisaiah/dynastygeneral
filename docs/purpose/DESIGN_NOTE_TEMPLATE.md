# Design note: <name>

Copy to `docs/design/<yyyy-mm-dd>-<slug>.md` and link it from the PR body (`Design note: docs/design/...`). Write it before the code. One page.

- **Pillar and purpose.** Which pillar (`evals/purpose/pillars.ts`), its purpose sentence, and the parent it serves.
- **The user problem.** Who, in what situation, and what goes wrong for them today (quote the report or issue).
- **Outside evidence (OR37).** When the change sets how the product treats managers in general, what managers outside Isaiah's leagues do and want: rulebooks, commissioner guides, surveys, strategy writing, our users' stored answers. Say where it is thin and how we would learn more. Isaiah's leagues are one sample, not the norm.
- **Designed from the purpose.** How this should work if built from scratch. Then what exists, and what you keep, extend or replace.
- **One source of truth.** Which canonical (`CANONICAL_SOURCES.md`) owns each fact this touches. If you are about to compute a fact that another surface also shows, stop and use or extend that canonical.
- **Failure modes.** Wrong, contradictory, stale, unactionable, broken, unreadable: which can this produce, for which users (dynasty, redraft, best ball, deadline passed, no leagues, many leagues, phone, signed out)?
- **What breaks at scale.** Many users, many leagues, Sleeper down, a cron running long.
- **How we will know it works.** The journeys (new or existing) that prove it, and how a production failure opens an incident.
