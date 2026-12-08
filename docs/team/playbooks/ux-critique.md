# UX critique playbook (design-qa)

How the UX reviewer critiques a live surface or a screenshot. Use it with the rubric in `docs/team/QUALITY_BAR.md`; this file adds the checks that rubric does not spell out. design-qa scores PRs; this playbook is also for founder-shared screenshots, where there is no PR to block.

This file is the UX reviewer's memory. Agents do not learn between sessions; a lesson exists only once it is written here. After every critique Isaiah also grades, add his gaps to "Rules learned from Isaiah" below.

## Read it the way the user does

Phone first (390 px wide, iPhone status bar, browser bottom bar). Ten seconds. A sharp manager who plays in several leagues and came for an answer. Scroll the whole thing; screenshots in a set usually show the scroll path.

## The checks

### 1. First screen

- Does the first screen say what to do, in one line, with the key number? (QUALITY_BAR line 5)
- Count the elements above the answer: badges, buttons, labels. More than three before the verdict is clutter.
- Is the verdict a sentence or a paragraph? A paragraph at headline size pushes everything else off screen.

### 2. Things covering the content

- Floating chrome (What's New ribbon, Feedback pill, cookie or install banners, sticky footers): does it cover text or a primary button on any screen in the scroll? Text cut mid-sentence under a floating bar is a fail on every screen it happens.
- Does floating chrome compete with the primary action (two pills of similar weight next to the submit button)?

### 3. Hierarchy and scanning

- Numbers as numbers: a comparison of two values (send vs receive) is clearer as a bar or a pair of chips than as a sentence repeated across sections.
- Section count against content: a section whose body says "nothing to add" or "not worth it" should collapse or vanish.
- The same fact repeated in several sections is a hierarchy failure, not emphasis.
- Body length: more than about 60 words in one block on a phone is a wall.

### 4. Readability

- Labels in letter-spaced monospace caps are hard to read on a phone past two or three words; long form labels ("YOU RECEIVE (THEIR ASSETS COMING TO YOU)") should be short sentence-case labels with a hint below if needed.
- Contrast: gray label text on near-black at 10 to 12 px.
- Engine words in chrome ("Leverage: none," "On strategy," "receive edge," "fair band") fail unless a sharp non-analyst gets them in one read.

### 5. Actions

- Is the next step obvious and reachable with a thumb (copy the reply, send the counter, open the other manager)?
- Copy and Share before the user has read the verdict is the wrong order; put them after the content.
- Placeholders must not read like real data (a sample note in a text box can be mistaken for the user's own input).

### 6. Voice on the surface

Apply Isaiah's voice rule (2026-11-28) to every visible line: no AI-sounding phrasing, no line without a fact, lead with the move. Flag rhetorical closers ("Let them." "Not worth it.").

## Output format

1. One-line verdict.
2. Findings ranked by how badly they block the user, each with: the screen it appears on, a quote or location, the fix.
3. A sketch of the fixed first screen in words (what goes in the top 600 px).

## Rules learned from Isaiah

Record each gap between Isaiah's critique and ours here: what he caught that we missed, or what we flagged that he did not care about, and the rule that would have caught it. Date every entry.

- (none yet; first graded critique is the trade evaluator, 2026-11-28, `docs/team/critiques/2026-11-28-trade-evaluator.md`)
- 2026-12-01 (OR12, OR15): look at the email in Gmail itself, not only the HTML file. Gmail strips the CSS `background:` shorthand, so every dark button went blank in the Tuesday brief while the browser render looked fine. Also judge layout at 390px: a three-column table of managers read as clutter.
- 2026-12-03 (OR22): test every link that prefills an input on a real 390px phone render: the whole prefill is visible, the text is 16px so iOS does not zoom, the cursor can reach the end, and a long prefill scrolls inside a capped box. Read the reply too: a snake_case field name in Coach copy is a fail.
- 2026-12-08 (OR25, OR26): tap every CTA in the render and judge the page it opens: the action named on the button must be the first thing there. And score a surface with its approved design open beside it, section by section; a drift is a block.
