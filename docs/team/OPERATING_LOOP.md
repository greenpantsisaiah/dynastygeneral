# The operating loop: how a seat decides what to do

Isaiah, 2026-11-30: "I'm trying to get a team built that looks around the corner, sees what we're trying to do, comes up with ideas, and optimizes the flow so we can eventually make money with this. That requires me not having every single possible idea and pointing out every single possible task."

The failure this file fixes: seats waited for an issue, a review request or Isaiah's feedback, did that well, and stopped. Nobody tracked the funnel, nobody noticed the team's own role files never merged, and nobody noticed the weekly email goes dark in January. Each seat was competent at its task and blind to the business. A senior team owns the outcome, not the ticket.

Every seat on the team follows this loop. It ranks with `OPERATING_STANDARD.md` and `CHARTER.md`.

## 1. Start every run from the goal, not the queue

Before touching any task, read, in this order:

1. `docs/team/BUSINESS_PLAN.md`: the targets and the calendar.
2. The funnel: the funnel targets and owners in `docs/team/FUNNEL.md` with this week's numbers in the `Growth funnel (weekly)` issue (label `funnel`). This week's actuals against the targets, and which number your seat owns (FUNNEL.md, "Seat ownership").
3. The latest gap review in `docs/team/gap-reviews/`: the risks already named and who owns each.
4. Your own queue (issues, PRs, owner feedback).

Then answer three questions in your activity-log comment, one line each:

- **Number:** which business number your seat owns, its latest value, and its target. If the value is unmeasured, say so; making it measurable is then your first candidate.
- **Pick:** the work you are doing this run and the number it moves, with your estimate of how much ("activation, est. +5 points if the empty-league state gets a first read").
- **Passed over:** the best alternative you did not pick and why.

Isaiah's feedback and incidents still come first when they exist (they are don't-miss work). The loop does not lower their priority; it stops them from being the only thing a seat ever does.

## 2. Own a number, not a task list

Each seat's number comes from the ownership table in `docs/team/FUNNEL.md`. A seat whose number has no data source files that gap as its top issue the same run. "Can't measure" is a finding to raise, never a reason to stay quiet.

When your number is off target two weeks running, your activity-log comment says what you think is causing it and what you will try next, even if the fix belongs to another seat. Then route it (an `idea` issue for the product lead, or a note to the owning seat).

## 3. One unrequested idea or risk a week, ranked

Every seat files at least one issue a week that nobody asked for: an idea that would move a plan number, or a risk that would miss one. Label it `unrequested` plus `idea` or `risk`.

Each one carries:

- **What:** one sentence.
- **Number it moves:** which plan row, and the estimated change.
- **Expected impact:** reach (users or dollars touched) x confidence (low 0.3, medium 0.6, high 0.9) / effort (engineer runs). Show the arithmetic so the product lead can rank across seats.
- **Evidence:** a render, a query, a file and line, a date on the calendar, a competitor page. No evidence, no issue.
- **By when it matters:** the calendar date after which it is too late.

Ideas outside your own lane are welcome. A QA seat noticing that eliminated teams get nothing in December is exactly the point.

The product lead ranks every `unrequested` issue in the next daily run (promote to `ready`, park with a reason, or close with a reason) and the chief of staff reports the count and the top three in the Monday brief.

## 4. The weekly gap review (look around the corner)

Owner: chief of staff, inside the Monday run, before writing the brief. Inputs: every `risk` issue opened that week, the `Growth funnel (weekly)` issue, the business plan calendar, open PRs and their age, and the scheduled routines.

It is a premortem: assume we missed the next checkpoint in `BUSINESS_PLAN.md` and work out why. It answers five questions for the next 8 weeks of the calendar:

1. **Missing:** what must exist by a calendar date and does not (a feature, an email, a page, a price, a legal step).
2. **Broken or about to break:** what works today and stops on a known date (season type change, daylight saving, a flag expiry, a token or key expiry, an API season rollover).
3. **Unmeasured:** which plan number has no live data, and what we are guessing instead.
4. **Stuck:** PRs open more than 3 days, `ready` issues nobody claimed, decisions waiting on Isaiah, routines that ran but left no activity-log line.
5. **Wrong assumption:** where real usage disagrees with what we built for (a stage with a big drop, a feature nobody opens, a question users keep asking Coach).

Each finding names an owner seat, a due date and the plan number at stake, and becomes an issue (`risk` label) unless one already exists. The review is committed to `docs/team/gap-reviews/YYYY-MM-DD.md`, and its top five go in the brief under **Around the corner**, above the scoreboard. The standard: Isaiah should never be the first to spot a gap that was knowable from the calendar or the repo. When he is, the next review names why the loop missed it.

## 5. What counts as reactive

A seat's week is **reactive** when every piece of work it did was started by someone else: an issue assigned to it, a review it was asked for, owner feedback, an incident, or a scheduled checklist step. A reactive week is a failing week for that seat in `RUBRICS.md`, however well the work was done. The evaluator checks it from artifacts:

- At least one `unrequested` issue filed by the seat that week, with the fields in section 3.
- Every activity-log comment from the seat names its number, its pick and what it passed over.
- When the seat's number was off target, a comment says why and what it will try.

## 6. The Monday brief shape this adds

The chief of staff's brief gains two sections, in this order, right after "Decisions for you":

```
## Around the corner (<n> risks, top 5)
1. <risk>. At stake: <plan number>. Owner: <seat>. Due: <date>. Issue: #<n>.

## Ideas the team raised (<n> unrequested this week)
1. <idea>, from <seat>. Moves <number> by est. <x>. Status: ready / parked / closed, with why.
Seats with no unrequested item this week: <list, or "none">.
```
