---
paths:
  - "docs/team/**"
  - ".claude/agents/**"
  - "CLAUDE.md"
  - "AGENTS.md"
  - ".claude/rules/**"
  - "docs/purpose/**"
---

# Editing team rules and prompts

The team runs Option A ("thin core, load on demand, enforce in code", Isaiah 2026-12-15).

- Every rule has one home: the file that loads when the rule applies. Edit that rule in place; never append a new dated rule beside an old one. Dated history goes to a log that does not auto-load.
- A rule that must hold every time becomes a test, lint or hook. Then its prose shrinks to one line naming the test.
- Two rules that disagree: delete the losing one in the same change.
- Sizes are capped by `evals/context-budget.test.ts`. Its ceilings only go down. Over a ceiling, cut or move content; never raise the ceiling.
- Purpose comes first: a seat prompt opens with the pillar it serves and that pillar's purpose (`docs/purpose/PURPOSE_CARD.md`).
