# Design note: the offseason homepage mounts only what an offseason reader gets (issue #904)

Pillar: marketing-site. Serves: an offseason visitor signs up on true promises (get managers in the door).

Purpose: every section and headline on `/` in the offseason describes something an offseason reader actually gets.

The class: a homepage section or arm headline written for the regular season that stays mounted after it. #808 and #903 fixed the email line, the samples and the subheads; this closes the last two.

1. The keep-or-sell analysts section (`AnalystsSection`) mounts only in season. The three analysts weigh a call from the season simulator, and `loadContendOrSellVerdict` reads only finished regular-season weeks, so no offseason reader gets one. The offseason brief section already says what the offseason brief carries.
2. Arm C after Sleeper's rollover. The hero then shows the team-type sample, a new-season team with no playoffs behind it, so "Out of the playoffs?" no longer fits. One source, `armHeadline(arm, read)` in `message-test.ts`, prints the arm's `rolloverHeadline` ("New season, same dynasty roster. Is it built to win?"; "dynasty" because redraft rosters empty at the rollover, claims steward on #910) when the season is the offseason and the offseason card is not showing. Before the rollover the playoffs headline stays over the offseason card.

Not changed: in-season copy, arm B and arm D (they have no rollover headline). The arm read compares arms within one phase, so the new headline does not mix with the old one's counts.

Locked in `evals/landing-season-lead.test.tsx`: every offseason page (card showing and after the rollover, every arm) has no analysts section; arm C reads the playoffs headline over the card and the rollover headline over the team-type sample; in season both stay. The new checks fail 10 times on the old code.
