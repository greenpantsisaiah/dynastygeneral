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
): Promise<{ emails: Map<string, string>; plan: Map<string, AudiencePlan> }> {
  const emails = new Map<string, string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    for (const u of data.users) if (u.email) emails.set(u.id, u.email.toLowerCase());
    if (data.users.length < PAGE) break;
  }
  const plan = planAudience(
    profiles.map((p) => ({ userId: p.id, email: emails.get(p.id) ?? null, sleeperUsername: p.sleeper_username })),
    audienceConfigFromEnv(),
  );
  return { emails, plan };
}
