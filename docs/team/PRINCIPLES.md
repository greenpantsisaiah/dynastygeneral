# DynastyGeneral product principles (the one list)

Written 2026-12-14 after Isaiah asked to see every UX and UI principle and found about 120 rules in 12 files, with duplicates, five conflicts, and the feel principles unscored. Full audit: https://claude.ai/artifact/H5SjU69uoa6zTy5638yEdj. Reusable template for any product: https://claude.ai/artifact/NBo3uK5Vn3cVsmmVyg6Mar.

This file does not replace the detailed sources; it is the index that says which rules exist, how each is checked, and who answers for it. A principle with no check and no owner is a wish. If you add a principle, it needs all five columns filled or it does not go in. At most 20.

How a principle takes effect:

1. **Statement**: one sentence in Isaiah's words where he gave them.
2. **Exemplar**: a screenshot or quote of "great" and of "bad". `[ISAIAH]` marks the ones he still owes; until filled, the judge scores the line and marks it `no exemplar yet`.
3. **Check**: a test, a lint, a measured budget, or a judged score with a quote.
4. **Gate**: what blocks (CI fail, design-qa block, reviewer block) or what is scored (part B ratchet).
5. **Owner**: the seat graded on it in `docs/team/RUBRICS.md`.

## Decide (the floor: pass or fail)

| # | Principle | Source | Check | Gate | Owner |
|---|---|---|---|---|---|
| D1 | Every item is a move (who, what, where the button lands, by when, why) or a hold (why, what would flip it). Never both, never neither. | ACTIONABLE_INTELLIGENCE.md AI1 to AI8 | `evals/actionable-intelligence.test.ts`, `scripts/audit-actionable.ts` | design-qa block | Product lead |
| D2 | A button's label matches where it lands. | OWNER_RULES CTA promise; PR #447 | journey `fix-lands-on-fix` | CI | Engineers |
| D3 | One source per number: email, /home, league page and Coach never disagree. | INVARIANTS "one engine"; CANONICAL_SOURCES | `evals/surface-parity.test.ts`, `league-page-parity.test.ts` | CI | Engineers |
| D4 | Close calls show who was compared, both numbers, and why it held. | OWNER_RULES (start/sit trust, 2026-12-06) | `evals/game-day.test.ts` projection blend | CI | Stats steward |
| D5 | The shipped screen matches the design Isaiah approved. | Design contracts, PR #453 | `evals/design-contracts/` | CI + design-qa side by side | Design QA |

## Trust (the floor)

| # | Principle | Source | Check | Gate | Owner |
|---|---|---|---|---|---|
| T1 | Every number has a source reachable on tap. A range appears only where a real model produces one, labeled by its cause ("if ADP is off by 3 picks"), never "CI". | REDESIGN P0 (updated 2026-12-14) | design-qa rubric; grep for "CI" in chrome | design-qa block | Stats steward |
| T2 | Voice A: plain league-mate language, no em dashes, no hedging, no AI-sounding filler, no status recitals. | BRAND_VOICE; OR20; voice rule 2026-11-28 | em-dash check, tagline lint, `owner-rules.test.ts` | CI | Marketing lead (copy), Design QA |
| T3 | Every tagline carries a fact. | BRAND_VOICE rule 8 | `evals/tagline-lint.test.ts` | CI | Design QA |
| T4 | Never show raw engine output, field names or ids to a user. | INVARIANTS; reply hygiene | `coach/reply-hygiene.ts`, rubric evidence labels test | CI | Engineers |
| T5 | A user is never the first to find a fault. | OPERATING_STANDARD | incident watch, journeys | incident opens | On-call engineer |

## Feel (the ceiling: graded, ratcheted)

These are the principles the team never scored until now. They live in QUALITY_BAR part B (P1 to P8) and are judged weekly.

| # | Principle | Isaiah's words | Check | Gate | Owner | Exemplar |
|---|---|---|---|---|---|---|
| F1 (P1) | Scan, focus, consume | "weather page" (2026-05-08) | `check:principles` first screen + length budget; judged | CI ratchet + weekly score | Product lead | `[ISAIAH]` a page you open every day and why |
| F2 (P2) | The information is the interface | "the information is the interface" | judged; every league named | weekly score | Design QA | `[ISAIAH]` |
| F3 (P3) | Fresh most visits, visible delta | REDESIGN P11 | judged; journey "second visit marks what changed" (not built) | weekly score | Product lead | `[ISAIAH]` |
| F4 (P4) | Make it fun: microcopy plus the occasional nerdy, cool or funny element, with a real number | 2026-12-14: "microcopy and occasional nerdy, cool or hilarious UI elements" | judged; monthly ideas pass | weekly score | Product lead | `[ISAIAH]` 2 to 3 things that made you smile |
| F5 (P5) | Characterize my teams | core principle 1 (2026-11-27) | judged; tagline lint | weekly score | Product lead | builds map (loved, 2026-12-05) |
| F6 (P6) | Competing voices, not a verdict | 2026-11-23 | judged | weekly score | Trade advisor | `[ISAIAH]` |
| F7 (P7) | The casual user feels like a genius | REDESIGN P5 | `check:principles` long paragraphs; judged | CI ratchet + weekly score | Design QA | `[ISAIAH]` |
| F8 (P8) | Built to be screenshotted | REDESIGN P9 | judged; journeys floating-element check | weekly score | Design QA | `[ISAIAH]` a screenshot you would post in a league chat |

Length budgets per surface (targets in `docs/team/principles/budgets.json`): email 3 phone screens, /home 2, league page 2. These are the team's proposal, not Isaiah's numbers; he has not ruled on them. The same goes for the 9-words-per-fact default in OR7.

## The three loops that make these take effect

1. **Feedback to check, same day.** Every Isaiah frustration becomes a codebook row (`FRUSTRATION_CODEBOOK.md`) and, where a machine can tell, a failing check in the same week. Rules left as prose recurred; rules turned into tests (OR5, OR12) did not.
2. **Weekly ceiling score (Monday).** A scheduled judge, on a different model from the builders, scores /home, the league page, the weekly email and Coach on F1 to F8 from real-league renders at 390px, appends to `docs/team/principles/scores.json`, and names the lowest line. The product lead owes one PR that week that raises it. The Monday report leads with the worst score, not the best.
3. **Ideas are owed, not hoped for.** The product lead ships one mockup a week aimed at the lowest score; the first Monday of each month, five fun ideas (F4) with a mockup each. A missed week is a fail on RUBRICS product lead line 10. Isaiah may run his own "make it more interesting" passes; those land here as exemplars.

## Retired or scoped (do not cite as current)

- REDESIGN P6 inline confidence bands: retired 2026-12-14.
- Voice B / Sloan register: retired 2026-12-14.
- REDESIGN P8 Value-vs-ADP row, P12 Plays, the stage table and section inventory: draft season only.
- "EV" in chrome: the written rule bans it bare; Isaiah said it was never meant as a hard ban and will rule after seeing examples. Open decision.
