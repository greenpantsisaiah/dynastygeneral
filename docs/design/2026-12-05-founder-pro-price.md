# Founder Pro: one price, every surface

Pillar: billing (parent: earn). Purpose: let heavy users pay and never charge wrongly.

## Problem

The 2026-12-04 funnel audit found /account offering "$99/yr" and "$14" while Isaiah's decision (card, 2026-12-02) is Founder Pro at $10 a month or $90 a year, price locked, first 100 accounts, nothing gated. /pricing already printed $10 / $90 behind flag `founder_pro_offer`. Two surfaces, two prices: the class is "a price written in more than one place."

## Design

- One module, `src/lib/billing/founder-pro.ts`, holds the numbers, the seat count and the flag unit.
- /account prints its buttons from it and shows them only while `founder_pro_offer` is on (unit "pricing", the same read /pricing makes), so the two pages flip together.
- /api/checkout refuses a Pro plan when the flag is off (403), when the Stripe price behind the plan id does not charge exactly $10/month or $90/year in USD (503, logs `[checkout:price-mismatch]`, which opens an incident), and when 100 accounts already hold an active or trialing Pro subscription (409). The Stripe price id lives in env, so the code cannot see a wrong price; checking the amount at checkout is the only place a wrong env value can be caught before a charge.
- Tracking events report revenue from the same constants.

## Failure modes covered

- Env points at the old $14 / $99 prices: checkout refuses, incident opens, no charge.
- Flag off: no buttons, and a hand-built POST is refused.
- 101st buyer: refused with a plain reason.

## Not in this change

- Founder Pro mention on /home and in the welcome email: needs claims C-028 / C-029 approved and design-qa; it will read the same module and flag.
- A browser walk through Stripe test mode (journey `founder-pro-one-price` stays partial).
