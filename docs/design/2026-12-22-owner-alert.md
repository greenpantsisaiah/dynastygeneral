# Design note: owner alert without agents

- **Pillar and purpose.** `email-delivery`: every scheduled email reaches every eligible person exactly once, on time. Parent: the weekly brief.
- **The user problem.** Isaiah, 2026-12-22, is switching the scheduled agents off once the product is safe. A broken send reaches him today through a GitHub issue, filed by a workflow whose hourly schedule GitHub skipped for over 7 hours the night before. With no agents and few merges, a missed send could go unseen.
- **Outside evidence.** Not needed: operations only, no advice to managers.
- **Designed from the purpose.** The host that sends the emails also tells the owner when they fail. Kept: the incident log, cron heartbeats, email send status and the GitHub watch (now the backstop). Extended: the hourly Vercel watch kick. Not built: a new service, token or schedule.
- **One source of truth.** Red paths and crons moved to `scripts/ops/red-tier.mjs`, read by both the GitHub watch and this alert. Holds come from `emailSendStatus`.
- **Failure modes.** Too many emails: one per fault per day, at most 3 a day. False alarm on a hold: a held run answers 200 and never raises `alert`. Silent alert: a one-time test email proves the path, and a failed send is logged as `[owner-alert:send]`.
- **What breaks at scale.** Nothing grows with users. If the store is down it cannot remember what it sent, so it falls back to one email a day. If Vercel is down it cannot send at all; the GitHub watch covers that.
- **How we will know it works.** `evals/owner-alert.test.ts`, and the test email arriving in Isaiah's inbox after deploy.
