/**
 * The account page's email lists (issue #371): one row per list that has an
 * account toggle, on or off, with a button that flips it. Plain forms posting
 * to a server action, so it works with no client JavaScript. State comes from
 * `preferences` in `@/lib/email/subscriptions`, the same read every sender uses.
 */
import { LISTS, type ListId } from "@/lib/email/subscriptions";

export function EmailLists({
  prefs,
  action,
  status,
}: {
  /** null when the read failed: the panel says so instead of guessing. */
  prefs: Record<ListId, boolean> | null;
  action: (form: FormData) => void | Promise<void>;
  /** From the redirect after a toggle: "saved" or "failed". */
  status?: string;
}) {
  const rows = LISTS.filter((l) => l.accountToggle);
  return (
    <div id="emails" className="mt-8 rounded-lg border border-border-strong bg-surface px-5 py-5">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">Emails</div>
      <p className="mt-2 text-sm text-muted">Choose which emails we send. Sign-in links always arrive.</p>
      {status === "saved" && <p className="mt-2 text-sm text-foreground">Saved.</p>}
      {status === "failed" && <p className="mt-2 text-sm text-warning">That change did not save. Try again, or reply to any email from us.</p>}
      {prefs === null ? (
        <p className="mt-3 text-sm text-warning">Your email settings did not load. Refresh to try again, or reply to any email from us.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border-soft">
          {rows.map((l) => {
            const on = prefs[l.id];
            return (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-foreground">
                    {l.name} <span className={on ? "text-success" : "text-muted-2"}>· {on ? "On" : "Off"}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted">{l.blurb}</div>
                </div>
                <form action={action}>
                  <input type="hidden" name="list" value={l.id} />
                  <input type="hidden" name="on" value={on ? "0" : "1"} />
                  <button
                    type="submit"
                    className="inline-flex h-9 items-center rounded-md border border-border-strong bg-background px-3 text-sm text-foreground transition hover:border-accent/60"
                  >
                    {on ? "Turn off" : "Turn on"}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
