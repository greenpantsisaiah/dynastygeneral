/**
 * Loads every account's auth email once and plans the send audience
 * (audience.ts). Server only: reads auth users with the service role.
 */

import type { getAdminClient } from "@/lib/supabase/admin";
import { audienceConfigFromEnv, planAudience, type AudiencePlan } from "@/lib/email/audience";

type Admin = ReturnType<typeof getAdminClient>;
const PAGE = 1000;

export async function loadAudiencePlan(
  admin: Admin,
  profiles: ReadonlyArray<{ id: string; sleeper_username: string | null }>,
  /** Who turned this email off, and who already got this send. */
  state: { optedOut: ReadonlySet<string>; alreadySent: ReadonlySet<string> },
): Promise<{ emails: Map<string, string>; plan: Map<string, AudiencePlan> }> {
  const emails = new Map<string, string>();
  const account = new Map<string, { teamAccount: boolean; lastSignInAt: string | null }>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      if (!u.email) continue;
      emails.set(u.id, u.email.toLowerCase());
      account.set(u.id, { teamAccount: u.app_metadata?.dg_team === true, lastSignInAt: u.last_sign_in_at ?? null });
    }
    if (data.users.length < PAGE) break;
  }
  const plan = planAudience(
    profiles.map((p) => ({
      userId: p.id,
      email: emails.get(p.id) ?? null,
      sleeperUsername: p.sleeper_username,
      ...account.get(p.id),
      optedOut: state.optedOut.has(p.id),
      alreadySent: state.alreadySent.has(p.id),
    })),
    audienceConfigFromEnv(),
  );
  return { emails, plan };
}
