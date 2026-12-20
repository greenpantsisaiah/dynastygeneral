# Brief scorecard: say what ignoring a call did

Pillar: weekly-brief (parent: help managers win the decision in front of them; a scorecard the reader misreads teaches nothing).

Isaiah, Dec 15, on the week-14 brief: a Wrong call he ignored ("Start Michael Mayer over Oronde Gadsden", Mayer 7.2, Gadsden 11.3) printed "4.1 pts saved" under the grade, which reads as the call saving points. A Right call he ignored printed "9.7 pts left".

Rule: the points under a grade are always from the manager's side, signed. Followed: "+3.8 pts" (unchanged). Ignored: "+4.1 pts by ignoring it" when ignoring scored more, "-9.7 pts by ignoring it" when it cost points. A tie stays "same score".

One source: `gradeGameDayCalls` (look-back.ts) writes the line; the brief HTML and text twin print it through `subOf`. No other surface prints the scorecard today (/home and the league page do not show it), so there is nothing else to change. The pill now wraps instead of `nowrap` overflowing its 92px column.

Proof: `evals/look-back.test.ts` grades the exact Mayer/Gadsden numbers (+4.1 pts by ignoring it) and checks no line reads "saved" or "left". Brief template version bumped.
