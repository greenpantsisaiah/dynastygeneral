# Email sending: auto-send unless Isaiah holds it

**The weekly email is sealed (Isaiah, 2026-12-22).** Emails in `HELD_UNTIL_APPROVED` (`src/lib/email/holds.ts`) do the opposite of this page: silence means nothing sends. Today that is the Tuesday email.

- It is one frozen file, `sealed/team-read.cjs`, that imports nothing from `src/`. Its fingerprint is its version. `scripts/sealed/build.mjs` makes a new one from `src/lib/email/sealed-read/`; that is a new version and starts unapproved.
- It sends only while a row `email_approved:weekly-brief:{version}` exists. Only the Approve button in Isaiah's own preview writes it (`/api/email/approve`). Never insert it by hand.
- An approved version keeps sending each Tuesday, with a preview and Hold the day before, as below.
- If player values or projections are missing, it does not send; the next hourly run tries again (`[email:sealed-waiting]`).
- A seal keeps good fixes out too. To fix a wrong number: change the source, reseal, show Isaiah old and new side by side.

Decided by Isaiah on 2026-12-01. This replaces the env-var approvals from issue #281: Isaiah never sets a Vercel variable for an email again. It applies to every guarded email: the weekly brief, game day and welcome.

## Why

Before this, users only got the template version Isaiah had approved in a Vercel env var, followed by a redeploy. Each merge bumped the version, so the approval kept falling behind main. When it did, the scheduled send went to Isaiah alone as a preview (desk17 to desk18, 2026-11-30). He was setting a variable for every email.

## The rule

1. **Passing review is the approval.** A template version on main has passed design QA and the reviewer, so it sends on schedule. The merge thread still batches email PRs into one version per email per week:
   - weekly brief: the last merge is Sunday 6 PM CT
   - game day: the last merge is Thursday 6 PM CT
   - data fixes are exempt
2. **A day ahead, Isaiah gets the email itself with a Hold button.** The preview notice is the rendered email in his inbox (never an attachment, never a draft only), with a dark banner on top that says when it sends and which version.
   - Weekly brief: `/api/cron/weekly-brief/notice`, first at Monday 7 AM CT, then hourly until the send (`inNoticeWindow`: the 24 hours before it) so a version merged after the first preview still gets its own preview. A version merged after the send time goes out with Send now on `/admin/email`. A notice never repeats for the same version and send.
   - Game day: `/api/cron/game-day/notice`, first at Saturday 10 AM CT, then hourly until the send, same rule.
   - Welcome: `/api/cron/welcome-notice`, hourly (since #444; a flag flip such as Founder Pro's `.fp` suffix changes the version at any hour). The notice goes once per new version. The same run then sends every signup that was held while the version waited out its Hold window (`sendPendingWelcomes`): a held signup is marked `pending` in `notifications`, never dropped, and every homepage signup since the welcome shipped (Nov 28) with no welcome row is enqueued too.
3. **Send now (2026-12-02).** The preview also carries a Send now button (`/api/email/send-now`, signed like Hold, writes only on POST). One tap sends the live version to everyone immediately through the normal cron run (same lint, opt-outs, per-week dedupe), using the server's own secrets. Admins can do the same from `/admin/email` without a preview. The tap (`email_sendnow:{email}:{version}:{slot}`) counts for 6 hours only (`SEND_NOW_WINDOW_HOURS`), so it can never pre-approve a later scheduled send. A version no longer deployed, or a preview link whose send has passed, is refused. A tokenless admin POST must be same-origin. Every broadcast claims each recipient before sending (`claimSend`, `src/lib/email/send-claim.ts`), so overlapping runs never email anyone twice. This replaced the 2026-12-02 manual workaround (hand-inserting a notice row in Supabase plus a Vercel cron Run).
4. **One tap holds.** The button opens a signed page (`/api/email/hold`) with one Hold button. Only that button writes, because mail scanners open links. The hold covers one email, one version and one send. The same page can release it.
5. **What the send does** (`resolveSendMode`):
   - held: nothing sends
   - Send now tapped within the last 6 hours: broadcast
   - no preview notice for this version and send: a preview goes to Isaiah only, and `[email:preview-only]` opens an incident
   - notice younger than 12 hours (`HOLD_LEAD_HOURS`): no broadcast yet; for welcome, signups wait
   - otherwise: broadcast
   
   A version merged after its preview has no notice, so it cannot reach users unseen. The cron preflight checks are unchanged: Resend key, mailing address, reply-to, unsubscribe secret, content lint.
6. **Detection.** Every hour the incident watch reads `/api/ops/email-approvals`. When a weekly send is within 20 hours and its notice has not gone out, or a signup has waited more than 24 hours for its welcome (`WELCOME_WAIT_ALERT_HOURS`), it opens a red issue. The welcome rule reads real waiting signups, not the version's date prefix, which a flag flip leaves unchanged (#444). The fix is for the team to re-run the notice path. Isaiah does nothing.

## Where it lives

- Notices and holds are rows in `notifications` (no migration): `email_notice:{email}:{version}:{slot}` (weekly brief: `email_notice_owner:...`, written only when the preview went to the owner's own inbox) and `email_hold:{email}:{version}:{slot}`.
- `slot` is the send date (YYYY-MM-DD, UTC) for weekly emails, or `live` for welcome. Code: `src/lib/email/holds.ts`.
- The `EMAIL_*_APPROVED_VERSION` env vars are no longer read and can be deleted from Vercel.
