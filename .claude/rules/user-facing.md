---
paths:
  - "src/app/**"
  - "src/components/**"
  - "src/lib/email/**"
  - "src/lib/coach/**"
  - "src/lib/decisions/**"
  - "src/lib/home/**"
  - "src/lib/voice/**"
---

# Anything a user sees

Purpose served: the manager gets a true, plain, specific move (`win-the-decision`), and a visitor sees what they will get (`grow`).

- Done means: rendered from the committed real-league snapshot across league types, screenshots (390px and desktop) in the PR, scored by the `design-qa` agent against `docs/team/QUALITY_BAR.md`. Green tests are not done.
- Voice A (`BRAND_VOICE.md`, read it when writing copy): plain, decisive, numbers with units. No em dashes, no hedging openers, no exclamation points in chrome. Never show raw engine output (ids, integrity kinds, `?diagnose=1`) on a default view.
- Structural UI or layout changes: read the matching section of `REDESIGN_INTENTIONS.md` first (grep its headings), and keep stable shape with visible deltas.
- Coach consumes the engine's outputs and never re-derives them; a new board-visible field goes to the Coach payload, the prompt and `REQUIRED_IN_COACH` in `evals/anti-patterns.test.ts`.
- Every failure path logs with a `[tag]` so an incident opens; a page reachable from an email link is in the hourly incident probes.
