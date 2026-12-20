# Design note: branch journeys against production open no incident (issue #588)

Pillar: ops (journeys workflow). Serves: the one detector meant to beat users to a fault does not cry wolf.

Incident #585 was a branch's new journey checks (#579) dispatched against main's live site; they failed because main had not shipped the fix yet. #415 covered previews only.

Rule: `prod=true` only when the URL is the live site and `github.ref` is `refs/heads/main` (schedule and dispatch from main). Any other branch on the live site still walks it and uploads screenshots, with a notice instead of an incident. INCIDENTS.md names the rule.

Checked in `evals/journeys-workflow.test.ts`, which runs the workflow's own step under bash: main nightly and main dispatch are production, the #585 branch dispatch walks production but is not production, a run with no ref is not production.
