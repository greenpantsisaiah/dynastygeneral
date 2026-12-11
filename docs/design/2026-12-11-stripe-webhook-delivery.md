# Stripe webhook delivery (2026-12-11)

Pillar: billing. Purpose: let heavy users pay and never charge wrongly. A
paid user left on free, or a payment Isaiah never hears about, breaks both
the pillar and its parent (earn).

## What broke

Stripe emailed Isaiah on Dec 11: live endpoint "Dynasty Copilot Production"
failed 11 times since Dec 8 15:17 UTC, disabled on Dec 17. The endpoint is on
`https://dynastygeneral.app`. Vercel answers the apex with a 307 to
`https://www.dynastygeneral.app` (verified: `curl -X POST
https://dynastygeneral.app/api/stripe/webhook` returns 307, the www URL
returns the handler's own 400). Stripe does not follow redirects, so every
delivery fails. Same root as issue 169 / #291 (the apex redirect dropped the
incident watch's Authorization header).

## The class

Any inbound server-to-server call (Stripe today, any future webhook) that
reaches a redirect, an auth gate or deployment protection fails silently on
our side. Nothing on the team watched it; Stripe's email was the detector.

## Design

- One rule module, `src/lib/stripe/webhook-health.ts`: canonical URL (www),
  endpoint issues with the repair, a probe judge (3xx and 401/403 fail, the
  handler's 400 passes), undelivered events, unsynced paid subscriptions.
- One write path, `src/lib/billing/subscription-sync.ts`, used by the webhook
  and the reconcile, so a missed payment lands exactly as a delivered one.
- `/api/ops/stripe-webhook` (HEALTH_TOKEN): GET reports; POST repairs the
  endpoint URL through the Stripe API (signing secret unchanged), resends
  undelivered events of the last 30 days (the webhook dedups by event id and
  sends the money alert), and upserts any paid subscription still missing.
- The hourly incident watch POSTs it; still unhealthy is an incident.
- Webhook fix: a failed handler deletes its dedup row before the 500, so
  Stripe's retry runs the handler again instead of a "deduped" 200.
- Upsert errors now throw (they were ignored), so a Supabase failure gets a
  500 and a retry instead of a silent 200.

No owner step: the repair runs from the platform.
