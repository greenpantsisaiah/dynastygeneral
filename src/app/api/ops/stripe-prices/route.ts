/**
 * Founder Pro price check for the hourly incident watch
 * (scripts/ops/incident-watch.mjs, docs/team/INCIDENTS.md).
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>`.
 * GET reports, per plan, the Stripe price that charges the Founder Pro amount
 *   ($10 a month, $90 a year), whether Stripe is in live mode, and `ready`.
 * POST does the same and creates any missing price (by lookup key), so the
 *   watch can make checkout ready without anyone opening the Stripe dashboard.
 */

import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe/client";
import type { ProPlan } from "@/lib/billing/founder-pro";
import {
  ensureFounderProPrice,
  findFounderProPrice,
  type FounderProPrice,
} from "@/lib/billing/founder-pro-stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PLANS: ProPlan[] = ["pro_monthly", "pro_annual"];

function authorized(req: Request): boolean {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  return Boolean(token) && auth === `Bearer ${token}`;
}

async function report(ensure: boolean) {
  const prices: Record<string, FounderProPrice | null> = {};
  const errors: Record<string, string> = {};
  let stripe;
  try {
    stripe = getStripe();
  } catch (err) {
    const e = err as Error;
    console.error("[stripe-prices:config]", e.message);
    return { ok: false, ready: false, livemode: null, prices, errors: { stripe: e.message } };
  }
  for (const plan of PLANS) {
    try {
      prices[plan] = ensure ? await ensureFounderProPrice(stripe, plan) : await findFounderProPrice(stripe, plan);
    } catch (err) {
      const e = err as Error;
      console.error("[stripe-prices:resolve]", plan, e.message, e.stack);
      prices[plan] = null;
      errors[plan] = e.message;
    }
  }
  const found = PLANS.map((p) => prices[p]).filter((p): p is FounderProPrice => p != null);
  const livemode = found.length ? found.every((p) => p.livemode) : null;
  return { ok: true, ready: found.length === PLANS.length, livemode, prices, errors };
}

export async function GET(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await report(false), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await report(true), { headers: { "Cache-Control": "no-store" } });
}
