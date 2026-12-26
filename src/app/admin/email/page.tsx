import { redirect } from "next/navigation";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { getAdminUser } from "@/lib/auth/admin";
import { getAdminClient } from "@/lib/supabase/admin";
import { BRIEF_CRON, GAME_DAY_CRON, nextWeeklySend } from "@/lib/email/brief-schedule";
import { sealedVersion, shortVersion } from "@/lib/email/sealed-read/seal";
import { GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { EMAIL_LABEL, readSendGate, sendLabel, slotDate, type SendSlot } from "@/lib/email/holds";

/**
 * Email controls for admins (2026-12-02). Shows each weekly email's live
 * version, its next scheduled send, whether its preview went out and
 * whether it is held, with a Send now button for each. Send now runs the
 * normal send on the server, so sending outside the schedule never needs a
 * laptop, a terminal or SQL. Gated by ADMIN_EMAILS.
 */
export const metadata = {
  title: "Email · Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const EMAILS = [
  { email: "weekly-brief" as const, version: sealedVersion(), cron: BRIEF_CRON },
  { email: "game-day" as const, version: GAME_DAY_TEMPLATE_VERSION, cron: GAME_DAY_CRON },
];

export default async function EmailAdminPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/login?next=/admin/email");

  const now = new Date();
  const db = getAdminClient();
  const rows = await Promise.all(
    EMAILS.map(async (e) => {
      const next = nextWeeklySend(e.cron, now);
      const slot: SendSlot = { email: e.email, version: e.version, slot: slotDate(e.cron, next) };
      const gate = await readSendGate(db, slot).catch((err) => {
        console.error("[admin:email:gate]", err instanceof Error ? err.message : err);
        return null;
      });
      return { ...e, slot, gate, when: sendLabel(slot.slot, e.cron.hourUtc) };
    }),
  );

  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <section className="mx-auto max-w-3xl px-6 py-12">
          <Ticker label="Admin · email" />
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">Email sends.</h1>
          <p className="mt-3 max-w-2xl text-sm text-muted">
            Each email sends on its schedule after a preview reaches you. The weekly email also needs your approval once
            for each version: tap Approve in its preview. Send now sends an approved version to everyone right away.
          </p>
          <div className="mt-8 space-y-4">
            {rows.map((r) => (
              <div key={r.email} className="rounded-lg border border-border bg-surface px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold capitalize text-foreground">{EMAIL_LABEL[r.email]}</h2>
                  <span className="font-mono text-xs text-muted">version {shortVersion(r.version)}</span>
                </div>
                <p className="mt-2 text-sm text-muted">
                  Next scheduled send: {r.when}.{" "}
                  {r.gate == null
                    ? "Status unavailable (database did not answer)."
                    : r.gate.held
                      ? r.email === "weekly-brief" && !r.gate.approved
                        ? "Waiting for your approval: it will not send."
                        : "Held: it will not send."
                      : r.gate.noticeSentAt
                        ? "Preview sent; it goes out on schedule."
                        : "Preview not sent yet."}
                </p>
                <a
                  href={`/api/email/send-now?e=${r.email}`}
                  className="mt-3 inline-block rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
                >
                  Send now
                </a>
              </div>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
