# 2026-11-29: "This season is the whole story" stayed live after it was banned

## What happened
On 2026-11-28 Isaiah named "This season is the whole story" as copy that sounds like AI and causes distrust (VOICE RULE, project memory). On 2026-11-29 it was still the note under every redraft tile on /home, and it reached the welcome email tile through the same `teamTile` builder.

## Why the 11-28 rule did not catch it
1. The rule lived only in project memory. No file in the repo, no test, and no lint knew the phrase was banned, so nothing failed when it shipped or stayed.
2. The fix on 11-28 went to the surfaces in front of the agent that day (the email, the "Your 8 teams, read" headline). Nobody searched the repo for the other quoted phrases.
3. The tile note had no fact requirement. A constant string was a legal value for `TeamTile.note`, so the class of bug (a line true of every team) was never guarded, only the instance.

## Fix (PR for this postmortem)
- `characterSentence` (src/lib/decisions/character.ts) writes the tile note from facts: room ranks, record, simulator odds, the top rival. Yearless posture headlines (filler) are dropped; "War year projects 2028" stays. Each tile also names its first move when there is one (lineup move first, else the top trade).
- QA: `evals/tagline-lint.test.ts` (in `npm test`) fails the build when a banned phrase appears anywhere in src/, or when any generated tile note, across every league kind, posture, and standing, carries no number and no position. The homepage sample is built by the same `teamTile`, and checked too.
- PM: BRAND_VOICE.md hard rule 8 (every tagline carries a fact). Banned phrases are added to `src/lib/voice/tagline-rules.ts` the day they are flagged.

## Standing rule
When Isaiah flags a phrase, the fix is three things in one PR: the instance, the phrase in `tagline-rules.ts`, and a repo-wide search for the other phrases he quoted.
