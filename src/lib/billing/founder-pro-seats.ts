import { getAdminClient } from "@/lib/supabase/admin";
import { founderProFull } from "@/lib/billing/founder-pro";

/**
 * Paying or trialing Founder Pro accounts. The one count /api/checkout
 * gates on and every surface with checkout buttons reads, so a page never
 * offers a seat that checkout would refuse (design-qa on #394). null when
 * the count cannot be read; callers then show the buttons and checkout
 * still refuses at the gate.
 */
export async function founderProSeatsTaken(): Promise<number | null> {
  try {
    const { count, error } = await getAdminClient()
      .from("subscriptions")
      .select("user_id", { count: "exact", head: true })
      .eq("tier", "pro")
      .in("status", ["active", "trialing"]);
    if (error) {
      console.error("[founder-pro:seat-count]", error.message);
      return null;
    }
    return count ?? 0;
  } catch (err) {
    const e = err as Error;
    console.error("[founder-pro:seat-count]", e.message, e.stack);
    return null;
  }
}

/** True only when the count is known and all seats are taken. */
export async function founderProSoldOut(): Promise<boolean> {
  const taken = await founderProSeatsTaken();
  return taken != null && founderProFull(taken);
}
