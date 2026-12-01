# Email approval cadence (one approval per email per week)

Decided by Isaiah on 2026-12-01 (issue #281). Applies to every email that has a send guard: the weekly brief, game day and welcome.

## Why

Users only get the template version Isaiah approved in Vercel (`src/lib/email/send-guard.ts`). Each merge that changes an email bumps its version. When email PRs merge on different days, the version Isaiah approved falls behind main. Then the scheduled send goes to him alone as a preview, and nobody else gets the email. That happened on 2026-11-30, when #271 bumped desk17 to desk18 while desk17 was still waiting for approval.

## The rule

1. **Batch.** The merge thread holds email-touching PRs and lands them as one template version per email per week.
   - Weekly brief (sends Tuesday 7 AM CT): the last merge is Sunday 6 PM CT.
   - Game day (sends Sunday): the last merge is Thursday 6 PM CT.
   - Anything merged after the cutoff waits for the next week's version, unless it fixes wrong data. A data fix ships at once and gets its own approval ask.
2. **One ask.** After the cutoff, the chief of staff sends one approval ask per email: the version name, the preview, and what changed in plain words. The brief's ask goes in the Monday report. Game day's ask goes out Thursday evening.
3. **The preview is the email itself.** Send it to Isaiah's inbox as the rendered HTML body, exactly as subscribers will see it. A short note at the top says what changed and which env var to set. Never send it as an attachment, because Gmail shows an .html attachment as raw code. Never leave it as a draft only, because a draft looks like one Isaiah wrote himself. Post 390px and 680px screenshots in the thread too.
4. **Before the send.** Every hour the incident watch reads `/api/ops/email-approvals`. When an email's deployed version is not the approved one and its next send is within 48 hours, it opens a red incident issue naming the env var to set. The welcome email sends on every signup, so it alerts as soon as there is a mismatch. This catches a one-day lag like desk17 to desk18 before Tuesday, not after.
5. **After the send.** Every scheduled run that goes preview-only logs `[email:preview-only]` so the Monday report can count weeks that went dark.
6. **Detection.** When a scheduled send falls back to preview-only and the approved version is more than 7 days behind the deployed one (or nothing is approved), the cron logs `[email:approval-stale]`. That opens an amber incident, so the stale approval does not go unnoticed.

## Approving

In Vercel, set the env var to the exact version string, then redeploy, because env changes only take effect on the next deploy:

| Email | Env var | Version constant |
|---|---|---|
| Weekly brief | `EMAIL_BRIEF_APPROVED_VERSION` | `WEEKLY_BRIEF_TEMPLATE_VERSION` in `src/lib/email/weekly-brief.ts` |
| Game day | `EMAIL_GAME_DAY_APPROVED_VERSION` | `GAME_DAY_TEMPLATE_VERSION` in `src/lib/email/game-day/email.ts` |
| Welcome | `EMAIL_WELCOME_APPROVED_VERSION` | `WELCOME_BRIEF_TEMPLATE_VERSION` in `src/lib/email/welcome-brief.ts` |
