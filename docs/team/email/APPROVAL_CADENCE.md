# Email sending: auto-send unless Isaiah holds it

Decided by Isaiah on 2026-12-01. This replaces the env-var approvals from issue #281: Isaiah never sets a Vercel variable for an email again. It applies to every guarded email: the weekly brief, game day and welcome.

## Why

Before this, users only got the template version Isaiah had approved in a Vercel env var, followed by a redeploy. Each merge bumped the version, so the approval kept falling behind main. When it did, the scheduled send went to Isaiah alone as a preview (desk17 to desk18, 2026-11-30). He was setting a variable for every email.

## The rule

1. **Passing review is the approval.** A template version on main has passed design QA and the reviewer, so it sends on schedule. The merge thread still batches email PRs into one version per email per week:
   - weekly brief: the last merge is Sunday 6 PM CT
   - game day: the last merge is Thursday 6 PM CT
   - data fixes are exempt
2. **A day ahead, Isaiah gets the email itself with a Hold button.** The preview notice is the rendered email in his inbox (never an attachment, never a draft only), with a dark banner on top that says when it sends and which version.
   - Weekly brief: `/api/cron/weekly-brief/notice`, Monday 7 AM CT.
   - Game day: `/api/cron/game-day/notice`, Saturday 10 AM CT.
   - Welcome: `/api/cron/welcome-notice`, daily 9 AM CT. It runs once per new version.
3. **One tap holds.** The button opens a signed page (`/api/email/hold`) with one Hold button. Only that button writes, because mail scanners open links. The hold covers one email, one version and one send. The same page can release it.
4. **What the send does** (`resolveSendMode`):
   - held: nothing sends
   - no preview notice for this version and send: a preview goes to Isaiah only, and `[email:preview-only]` opens an incident
   - notice younger than 12 hours (`HOLD_LEAD_HOURS`): no broadcast yet; for welcome, signups wait
   - otherwise: broadcast
   
   A version merged after its preview has no notice, so it cannot reach users unseen. The cron preflight checks are unchanged: Resend key, mailing address, reply-to, unsubscribe secret, content lint.
5. **Detection.** Every hour the incident watch reads `/api/ops/email-approvals`. When a weekly send is within 20 hours and its notice has not gone out, or a welcome version is 2+ days old with no notice, it opens a red issue. The fix is for the team to re-run the notice path. Isaiah does nothing.

## Where it lives

- Notices and holds are rows in `notifications` (no migration): `email_notice:{email}:{version}:{slot}` and `email_hold:{email}:{version}:{slot}`.
- `slot` is the send date (YYYY-MM-DD, UTC) for weekly emails, or `live` for welcome. Code: `src/lib/email/holds.ts`.
- The `EMAIL_*_APPROVED_VERSION` env vars are no longer read and can be deleted from Vercel.
