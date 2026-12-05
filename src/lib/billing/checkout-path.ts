import { isPlan } from "@/lib/stripe/client";

/**
 * Where /api/checkout sends a signed-out buyer: sign in, then straight back
 * into checkout for the plan they tapped (GET /api/checkout?plan=...), so
 * one tap still reaches Stripe (design-qa on #394). An unknown plan goes to
 * /pricing instead. The path must pass safeNextPath (src/lib/auth/safe-next.ts).
 */
export function checkoutLoginPath(plan: unknown): string {
  const next = isPlan(plan) ? `/api/checkout?plan=${plan}` : "/pricing";
  return `/login?next=${encodeURIComponent(next)}`;
}
