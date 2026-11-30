# Critique: trade evaluator, 2027 3rd for Malachi Fields (2026-11-28)

Surface: `/leagues/[leagueId]/trade`, incoming offer, result card (`src/components/decision/result-card.tsx`, verdict from `runTradeIncoming` in `src/lib/engine/decisions.ts`). Source: four iPhone screenshots Isaiah shared at 3:35 PM CT, Week 12. League is most likely "12 Man." (Isaiah 7-4, WRs Tate and Higgins; per project notes). Written before Isaiah's own comments so the team can be graded against them.

Offer: you send a 2027 3rd, you receive Malachi Fields. Card: Accept, On strategy, Leverage: none, 78% confidence, then Why, Opponent read, Opportunity cost, Stronger ask, Walk-away floor.

## Fact check

| Claim on the card | Source | Verdict |
|---|---|---|
| Fields value 12, 2027 3rd value 11, +9%, fair band 9 to 13 | Priced offer block (`loadOfferValues`, `renderOfferValues`), ±15% band | True to our scale. 12/11 = +9%; 11 × 0.85 to 1.15 = 9.4 to 12.7. |
| "At 7-4", "Week 12" | Snapshot record + NFL state in the prompt | Matches project notes for 12 Man (7-4 at week 12). |
| "Tate 57% bust lean, Sarratt 83%, Douglas 83%" | Inflection rookie-debut resolutions in the prompt | Real numbers, but presented as facts. These reads are mostly prior-driven (base rates for rookies); the card drops the calibration note the hub shows. |
| "No TE trade market right now" | League read in the prompt | Probably in context, but irrelevant: nobody proposed using the 3rd for a TE. A non sequitur that reads as filler. |
| "A late 3rd in 2027" | Model inference | Unsupported. The pick's slot is unknown until standings lock, and it is priced as the slot-unknown average 3rd, not a late one. |
| "This one is two years away" / "a two-year wait" | Model | False. The 2027 rookie draft is about five months away (spring 2027). |
| "Fields is an established name who at least has a known floor" | Model | False or contradictory. Fields is a 2026 rookie, the same class as the three players the card calls bust risks, and the card itself sells him on "more trajectory". |
| "The manager ... is either clearing a bench logjam or prioritizing future pick capital ... undervaluing Fields" | Model | Invented. "Who's offering" was left blank, so the model had no opponent data. |
| "78% confidence" | Model self-report (schema field, no prediction type in `registry.ts`) | Not a registered or calibrated number. Fails Principle 0. |
| Three analysts row | `result.analysts` (#179, merged 2026-11-27) | Missing. Most likely dropped by the grounding guard (it nulls the whole row when any voice cites an unpriced number) or not emitted. No `incident` issue is open for it, so it may be dropping silently. |

Structural note: `checkGrounding` checks digits, not claims. Every false claim above contains either no number or a number that was in the prompt, so all of them passed.

## PM critique (product-steward lens)

1. **It is one verdict, not three voices.** The core principle (2026-11-23) is competing grounded voices; the card shows a single "Accept" with a self-reported 78%. The feature that fixes this shipped last night and is not on the card. Fix: never drop the analysts row as a whole; drop only the failing voice and rebuild it from a template over the priced facts; open an incident on every drop; remove the confidence percent or replace it with a registered quantity. Same flaw: any LLM surface where a guard can silently remove the part that makes the product distinct (F6).
2. **True-looking false claims.** "Two years away," "late 3rd," "established name with a known floor," the invented opponent motive. Each would make a sharp manager stop trusting the numbers that are right. Fix: claim checks after the model (pick year vs today, `years_exp` for "established/rookie," slot language only when the slot is known, opponent read only with a named manager); bust leans must carry the prior-driven label. Same flaw: Coach and the outbound trade card use the same model and the same digit-only check (F4 applied to our own model output).
3. **It skips the question a 7-4 team has.** Does Fields start for me in the playoffs, how many points a week, and who do I cut to fit him? The card says "no current starter is leaving your roster" but a 1-for-pick trade always costs a roster spot. No mention of the trade deadline either (12 Man's deadline is week 12 per our notes; if it has passed, the evaluator should say so up front, F3). Fix: add a lineup-impact line (weekly points vs the user's current WR3/flex, from the snapshot) and a roster-spot line (named cut or taxi move), plus the deadline date.
4. **The effort does not match the stakes.** A one-point decision gets about 450 words in seven sections, with "12 vs 11" stated five times. "Stronger ask" ends "Not worth it." "Walk-away floor" says the offer is already the floor. Fix: verdict line with the numbers, the three takes, the lineup and roster lines, then collapse sections that have nothing to say.
5. **It does not characterize the team or the league.** Beyond "7-4" and "same age cohort," nothing uses the team's identity or names a rival. Nothing here is worth forwarding. Fix: one line placing the move in the team's window ("you are the 3rd seed; Fields is a 2027 piece, not a playoff piece") and name the sender when known.

What is good and must survive: the offer is priced on one scale with the band shown; the record and week are right; the card commits to an answer.

## UX critique (design-qa lens)

1. **Floating bars cover the content on every screen.** The What's New ribbon and the Feedback pill sit over the recommendation, the Why list, the Opponent read and the Walk-away floor, cutting sentences mid-line, and crowd the Evaluate button on the form. Fix: hide the ribbon on result views (or dock it in the header after first view), make Feedback a small icon that never overlaps body text, and add bottom padding equal to the floating height.
2. **The first screen is chrome plus one paragraph.** Six badges and buttons wrap onto four rows before the verdict, then a 9-line paragraph at headline size fills the rest. Fix: one header line "Accept · you get 12 for 11 (+9%)" with a two-bar comparison and the band, the verdict sentence at body size, Copy and Share moved to the end.
3. **Wall of text with no numbers as numbers.** Every section is prose; the one comparison that matters (12 vs 11 inside 9 to 13) is never drawn. Fix: a small bar with the fair band shaded; prose sections capped at two sentences on a phone.
4. **Engine vocabulary in chrome.** "Leverage: none," "On strategy," "receive edge," "fair band," "lowest-upside asset class." Fix: plain words ("fair trade," "you win by 1 point"), engine terms behind a tap.
5. **The form fights the user.** Long letter-spaced mono-caps labels wrap to two lines; the context box placeholder ("I'm 0-3 and need win-now") reads like real input; "EO386 · TeamName" is cryptic. Fix: short sentence-case labels, a picker of the league's managers for "Who's offering" (it powers the opponent read), lighter placeholders.

## Combined top 5

1. Competing analysts missing; one verdict with an uncalibrated 78% (PM 1).
2. False claims that pass the number check: "two years away," "late 3rd," "established," invented opponent motive (PM 2).
3. Floating What's New and Feedback bars cover text on every screen (UX 1).
4. Misses the contender's question: playoff points, roster spot, deadline (PM 3).
5. Wall of text with an overloaded header; a 1-point call in seven sections (UX 2 + PM 4).

## Isaiah's critique

(Pending. Paste his comments here when he replies.)

## Gaps between Isaiah's critique and ours

(Pending. For each gap, add a rule to `docs/team/playbooks/pm-critique.md` or `ux-critique.md`.)
