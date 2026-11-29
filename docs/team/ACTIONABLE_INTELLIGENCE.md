# Actionable intelligence (product guideline)

Status: adopted 2026-11-29 from Isaiah's feedback. Ranks with `QUALITY_BAR.md` and the owner rules: a user-facing output that breaks a hard rule below is blocked, whatever its rubric total.

> "Then it says spend my time on 12 Man, opens the app not the DG page for 12 Man, doesn't go to 12 Man in the app, but also says I'm good, so what time / action am I spending? We need to apply a principle here product wide: actionable intelligence." (Isaiah, 2026-11-29, game-day email on his phone)

## The rule in one line

**Every item we show is either a move the user can make now (who, what, where, by when, why) or an explicit hold ("no change, because X; we'll flag it if Y"). Never both, never neither.**

An item that only describes ("this game matters", "this season is the whole story") is not intelligence yet. It is raw material. Finish it into a move or a hold, or cut it.

## Where the term comes from

"Actionable intelligence" is information processed far enough that a decision maker can act on it without doing more analysis. The professions that depend on it converge on the same few rules:

| Source | What it requires | What it means for us |
|---|---|---|
| The intelligence cycle (requirements, collection, processing, analysis, dissemination, feedback) | Intelligence starts from the decision maker's question and ends with a product they use, then feedback. Collection without a requirement is noise. | Start every surface from the user's decision ("what do I change before 12:00 PM?"), not from the data we happen to have. |
| US Intelligence Community analytic standards ([ICD 203](https://www.dni.gov/files/documents/ICD/ICD-203.pdf)) | Express uncertainty properly; separate information from assumptions; weigh alternatives; show relevance and implications for the customer; explain changes in judgment; use clear visuals. | Every call says what it means for this user's team, names the competing view, and says what changed since we last said it. |
| Sherman Kent, [Words of Estimative Probability](https://www.cia.gov/resources/csi/static/Words-of-Estimative-Probability.pdf) (CIA, 1964) | Words like "probable" must map to agreed odds, or readers hear anything from 20% to 80%. | Confidence is a number from a registered prediction, or a fixed word mapped to one. No vibes words ("good shape", "you're fine") standing in for odds. Matches owner rule OR4. |
| BLUF, bottom line up front ([US Army writing standard](https://en.wikipedia.org/wiki/BLUF_(communication)); [plainlanguage.gov action-officer guidance](https://PlainLanguage.Gov/media/actionoff.pdf)) | The first line is the conclusion or the request, so a busy reader can stop there. | The first line of every surface and every item is the move, or the hold, with its count. Matches OR6 and QUALITY_BAR line 5. |
| Warning intelligence (indications and warnings) | A "no threat" judgment names the indicators being watched and what would change it. | A hold is not silence. It says why nothing needs doing and what would flip it ("Kittle is Questionable; we recheck at the 11:30 AM inactives"). |
| Military orders (who, what, when, where, why; decision points) | An order a subordinate cannot execute without asking a question is a bad order. | If the user has to ask "which league?", "where do I tap?" or "by when?", the item failed. |
| Decision-support analytics (descriptive, diagnostic, predictive, prescriptive) | Dashboards stall at "what happened"; value arrives at "what to do." | We are a prescriptive product. A chart or a number earns its place only as evidence for a move or a hold. |
| Sports betting and DFS tools | A bet card names the book, the line, the stake and how long the price holds; a lineup tool says when each slot locks. "Pass" (no bet) is a legitimate, stated output. | Our moves name the exact player, the exact league, the lock or deadline. "No changes" is a real verdict we state plainly, never a filler under a call to act. |

## The item contract

Every surfaced item is exactly one of these two kinds.

### Move

| Field | Must say | Example |
|---|---|---|
| Who | The player(s), the league, and the other manager if a trade | "Kittle, in Dynasty Disasters" |
| What | The verb and the pieces | "Bench Kittle, start Kincaid" |
| Where | The place the user does it, and the button lands exactly there | Button "Open Dynasty Disasters lineup" opens that league's lineup, not the app home |
| By when | The lock, deadline or kickoff, in the user's time zone | "before 12:00 PM CT" |
| Why | One fact, under 9 words per fact (OR7), plus the competing view if the analysts split | "Kittle Questionable; Kincaid 11.2 PPG vs NYJ's 28th-ranked TE defense" |

### Hold (no action)

| Field | Must say | Example |
|---|---|---|
| Verdict | That nothing should change, in words that cannot read as an order (OR5) | "No changes: your lineup is already your best" |
| Why | The fact that makes it a hold | "every starter beats his backup this week" |
| Watch | What would flip it and when we recheck, when such a trigger exists | "Rechecked at 11:30 AM inactives" |

A hold never carries a primary call-to-action button. If you show a link on a hold, it is labeled as optional reading ("See the lineup"), styled secondary, and lands on the named place.

Context (stakes, a team's character, a rivalry hook) is welcome when it hangs off a move or a hold. It is never an item of its own.

## Hard rules (block on any)

These extend the five-rule summary that shipped in `QUALITY_BAR.md` with the lineup-link work (PR #224): (1) a verb with an object and a place, or an explicit "do nothing" plus what to watch; (2) a deadline or trigger; (3) stakes once; (4) the path lands on the thing; (5) no contradiction between emphasis and verdict. Mapping: rule 1 is AI1 and AI6, rule 2 is AI7, rule 3 sits in AI1, rule 4 is AI4, rule 5 is AI2 and AI3. AI5 and AI8 are new.

- **AI1. Move or hold, never neither.** A line that states stakes or a slogan with no move and no hold attached is cut. ("This season is the whole story." Cut, or finish it into the move.) Stakes appear once per screen, attached to the item they explain.
- **AI2. Never both.** One item never pairs a call to act with a no-action verdict. "Spend your time on 12 Man" above "nothing to fix" tells the user to act and not to act. Decide which it is. Emphasis (a highlight box, a primary button, "your time", a lead position) is reserved for moves.
- **AI3. Counts match the items.** A headline that says "1 decision" has exactly one move below, and does not also say that the same league "needs no changes." "No decisions" has zero moves below.
- **AI4. Every button lands where it says.** "Open 12 Man" opens 12 Man (our league page or the lineup page for that league), never the app's home screen and never a generic sleeper.com. If no deep link exists, the label says what the user will see and where to tap next.
- **AI5. Every item stands alone.** No pointers to other sections ("See the Gambler above", "as noted below"). Restate the verdict in a few words. Phones scroll; email clients clip.
- **AI6. Priority names the decision, not a place.** "Spend your time on X" is allowed only when it names the move in X ("Your one decision is in 12 Man: start Penix over Shough by 12:00 PM CT"). If nothing in any league needs doing, the first line says so: "No decisions today."
- **AI7. Every move has a clock.** A move without a by-when is incomplete; an expired move is removed or flipped to "this window closed" (OPERATING_STANDARD principle 3).
- **AI8. Confidence comes from the model, not the tone.** No reassurance words standing in for odds ("you're good", "solid spot"). Use the registered number, or say what we do not know. Competing analysts each end in a move or a pass; when they split, name the recommended move first, then the dissent (OR4, C2).

## Do and don't (real screens)

| Don't (shipped) | Why it fails | Do |
|---|---|---|
| Game-day email, 2026-11-29: "Spend your time on 12 Man." Button "Open 12 Man. →" (opened the app home, not 12 Man). Under it: "nothing to fix". | AI2 (act and don't act), AI4 (wrong landing), AI6 (place, not decision). The user cannot tell what to spend time on. | "No decisions today. Your biggest game is 12 Man: 95% playoffs with a win, 55% without. Lineup already your best (every starter beats his bench backup)." Secondary link "See 12 Man" lands on the 12 Man page. |
| Game-day headline: "1 Big game: 12 Man, playoffs 95% with a win, 55% with a loss; 12 Man needs no changes." | AI3: a count of one with no move behind it, then a no-change verdict on the same league. | Zero moves: "No decisions today. Biggest game: 12 Man, 95% playoffs with a win." One move: "1 decision: start Penix over Shough in 12 Man by 12:00 PM CT." |
| Game-day league row: "Lineup: See the Gambler above." | AI5: points elsewhere instead of answering. | "Lineup: No changes (already your best)." or "Lineup: Swap Kittle for Kincaid by 12:00 PM CT." |
| /home and league tile tagline: "This season is the whole story." (`src/lib/decisions/character.ts`) | AI1: no fact, no move. Reads as AI filler (voice rule). | "Redraft, 7-4: 62% to make the playoffs. No trade needed this week." or the league's one move. |
| Weekly brief: "Ask ladovina11 for draft picks." (2026-11-25) | Move without what and by when. | "Offer Warren to Revolver420 for Waddle plus Barner, about even by our values, before Thu 11:30 AM CT." |

## What a machine checks, and what a judge checks

| Rule | Automated check | Judged by |
|---|---|---|
| AI2 call to act next to a no-action verdict | `actAndHoldTogether` in `src/lib/copy/actionable.ts` | design-qa |
| AI3 count vs no-change contradiction | `countContradictsHold` (same file) | design-qa |
| AI4 button lands on the named league | `linkLandsOnNamedLeague` (same file) | design-qa opens every button on a phone |
| AI5 pointer to another section | `crossReference` (same file) | design-qa |
| AI1 factless, moveless summary line | `factlessLine` (same file), for headlines and taglines | design-qa, customer council |
| AI6, AI7, AI8 | partly: `actAndHoldTogether` catches "spend your time" with a hold | design-qa, evaluator |

`evals/actionable-intelligence.test.ts` runs the checks on the real bad examples above (they must fail) and on their rewrites (they must pass), in CI.

`scripts/audit-actionable.ts` runs the same checks over rendered output (the game-day email, the weekly brief, and the /home and league renders from `scripts/render-*-from-snapshot.*`) and exits non-zero on a hard finding. AI1 there is a review list for the judge, because names and provenance lines can trip it. Every user-facing PR pastes its output. As each open violation is fixed, the fixing PR wires the checks into that renderer's real-snapshot test so the class stays fixed.

First audit (2026-11-29, snapshot of 2026-11-26, main at 3dedb03): 16 hard findings across the game-day email and /home weekend lineups, 0 in the weekly brief and the league trade card. The headline (AI3), "See the Gambler above" (AI5), sleeper.com buttons (AI4) and the "spend your time on 12 Man." priority over "nothing to fix" (AI2, AI6) are fixed in PR #224; the remaining classes are filed as issues labelled `actionable-intelligence`: #226 ("Sell now" voices under a hold), #228 (redraft "Keep going" cards with no move), #229 (brief "League shifts" with no move).

## Who owns what

- **Product steward (PM):** every spec and acceptance criterion names the move or hold each item produces, with its who, what, where, by when.
- **Engineer:** builds items through the item contract (OPERATING_STANDARD principle 1); runs the actionable checks on every new renderer; deep-links every button to the named target.
- **Design QA (UX):** scores QUALITY_BAR rubric line 4 and line 5 against this file; taps every button on a phone width render and confirms where it lands.
- **Customer council:** the "so what do I do?" test per persona: after 10 seconds, can the persona say the one move or the hold?
- **Reviewer:** blocks any user-facing PR that breaks AI1 to AI8.
- **Evaluator:** counts any repeat of these failures as a repeat of Isaiah's feedback.
