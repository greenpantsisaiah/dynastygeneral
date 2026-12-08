# PM critique playbook (product-steward)

How the product manager critiques a live surface. Use it when Isaiah shares a screenshot, when a user-facing PR needs a product read, and in the weekly frustration review. It sits on top of `docs/team/OPERATING_STANDARD.md` (flaws F1 to F6) and `docs/team/QUALITY_BAR.md`; it does not replace them.

This file is the PM's memory. Agents do not learn between sessions; a lesson exists only once it is written here. After every critique Isaiah also grades, add his gaps to "Rules learned from Isaiah" below.

## The order of the checks

Run them in this order. Stop and report as soon as one fails badly; the later ones matter less if the first ones fail.

### 1. Is every fact true? (wrong beats everything)

For each number and each factual sentence on the surface, write down where it came from and whether it is right.

- Trace each number to the code that put it there (a canonical, the priced offer block, the LLM). An LLM-written number with no canonical behind it is suspect even if it passed the digit check.
- The digit check in `checkGrounding` only proves a number appeared in the prompt. It does not prove the sentence around it is true. Check claims, not only digits:
  - **Calendar claims.** "Two years away," "this week," "before the deadline." Compute them from today's date and the league's settings (trade deadline week, playoff week, rookie draft season).
  - **Player status claims.** "Established," "rookie," "known floor," "starter." Check `years_exp`, age and role against the roster data.
  - **Pick claims.** "Late 3rd," "early 1st." A future pick's slot is unknown until standings lock; the price we use is the slot-unknown average.
  - **Model reads stated as facts.** A bust lean, a story-A probability or a confidence that is mostly prior-driven must say so (`isRubricPriorDriven`, `confidence_summary.evidence_basis`).
  - **Motive claims about another manager.** "They are clearing a logjam." Allowed only when the context holds evidence (trade history signature, stated plan, roster count). Otherwise it is invention.
- A sentence that contradicts another sentence on the same surface is a fact failure (QUALITY_BAR line 3).

### 2. Does it serve the core principles?

From project memory, ranked above feature work:

1. **Characterize my team.** Does the surface use what we know about this roster (contender, 7-4, WR room, window) to change the answer, or would the same text appear for any team?
2. **Competing grounded voices, not one verdict.** Are the Strategist, Moneyballer and Gambler shown, each citing a real number, free to disagree? A single verdict with a confidence percent is the pattern Isaiah rejected on 2026-11-23. If the voices were dropped by a guard, that is a failure the user should never see; fix the guard, do not ship the verdict alone.
3. **Fun.** Is there a rival, a named manager, a moment worth forwarding? Would Isaiah screenshot it for his league chat?

### 3. Does it answer the question the user actually has?

Name the literal question and the real one (system prompt "two layers"). Then check the answer covers what decides it in this situation. For a trade:

- **This season:** does the incoming player start for me, in which weeks, and how many points does that add? For a contender this is the question.
- **Roster spot:** who do I drop or move to taxi to fit him? A 1-for-pick trade always costs a roster spot.
- **Clock:** trade deadline, playoff start, rookie draft date. Say how long the user has.
- **The other manager:** who sent it, what their record and trade history say. If "who's offering" was blank, say what the read would add and ask for it.
- **The better move:** is there a stronger ask or a better partner in the league, named?

### 4. Is the effort proportional to the stakes?

A 1-point decision (12 vs 11 on the trade scale) deserves three lines, not seven sections. Sections that say "not worth it" or "nothing to add" should collapse. Repeating the same number in four sections is filler (QUALITY_BAR line 4).

### 5. Does every number have provenance and a grade?

Principle 0 and the operating standard's item contract: every number shown is either from a canonical with provenance on tap or a registered prediction in `src/lib/predictions/registry.ts`. A model-reported "78% confidence" is neither; it should be removed, replaced by a registered quantity, or labeled for what it is.

### 6. Voice

Isaiah's voice rule (2026-11-28): copy that sounds like AI breeds distrust. Plain league-mate language, no line without a fact, lead with a named move or the most interesting fact. Watch for: "clean," "needle," "let them," "lowest-upside asset class," dramatic one-word closers.

## Output format

1. One-line verdict on the surface.
2. Fact table: each claim, source, true / false / unsupported.
3. Ranked problems (most damaging first), each tagged with its flaw (F1 to F6) and a concrete fix, plus where else the same flaw shows.
4. What is good and must survive the fix.

## Rules learned from Isaiah

Record each gap between Isaiah's critique and ours here: what he caught that we missed, or what we flagged that he did not care about, and the rule that would have caught it. Date every entry.

- (first graded critique is the trade evaluator, 2026-11-28, `docs/team/critiques/2026-11-28-trade-evaluator.md`)
- 2026-12-01 (OR11, #293): when a surface says nothing needs doing ("Already optimal", "No changes", "Hold"), check what the rule behind it actually tested and look for the nearest alternative it rejected. If a reader could find a bench player with a better season average, or a better offer, in one glance, the verdict overclaims. The week 12 game-day email missed Monangai over Allen this way.
- 2026-12-01 (OR13, OR14): for every league, ask what the user cannot field this week and whether the email says how to fix it. Both 12 Man. TEs were Out and no TE pickup showed because two upgrade claims used the cap. And a line that names a player without a reason, an offer and who he replaces is not a move.
- 2026-12-02 (OR16, OR17): after a league's trade deadline, a surface with only trade reads has nothing to say, so check two things on every "nothing to do" verdict: did it look at free agents (and name the drop), and did anything on the page or in Coach still suggest a trade? Coach proposed a Waller trade in Europa on Dec 1, a week after the deadline, because the window fact only reached it behind a flag.
- 2026-12-02 (OR18): a look-back or a lineup call earns credit only when it could have changed the user's lineup. Before praising a "Right" call, check the lineup saved at send; before listing a call, ask whether a reader would ever have done otherwise ("obviously I'll play JSN").
- 2026-12-02 (OR19, OR20): before trusting a points-per-game call, ask "when did he score those points, and who was out?" A backup's line while the starter was hurt is not his line once the starter is back. And read every analyst card for roll calls: a list of who is Questionable is Sleeper's job; ours is the "if X sits, start Y" move.
- 2026-12-03 (OR21, OR22): for every add/drop line, ask "will the player we cut ever score for this team, and will the one we keep?" Value alone cut McMillan (IR, back soon) over Watson (healthy, no job). Then open the same question in Coach on a phone: it must give the same call in plain words, and the prefilled box must be editable at 390px.
- 2026-12-08 (OR23 to OR26): four owner reports from Dec 5 to 7 had surface fixes and no rule. For every "optimal" or "starting" line, ask what lineup and projection it read (Barkley sat benched while Coach called him starting). For every player fact, check his roster slot (a taxi QB printed Out). For every button, open its landing and ask whether the action happens there. For every surface built from an approved design, put the approved file next to the render.
