/**
 * What the Send now page says after a send (Isaiah, 2026-12-05: "frankly I
 * cannot tell if it did or didn't send"). The old page titled every run
 * "Sent" and then listed counts and engine wording. The rule now: the title
 * is the verdict in numbers ("Sent to 20 of 22"), the next line says who
 * still needs it and what happens to them, and the check's own wording sits
 * below as detail. Pure, so evals/send-now-result.test.ts reads the same copy
 * the page prints.
 */

export interface SendRunCounts {
  sent?: number;
  failed?: number;
  skipped?: number;
  deferred?: number;
  lint_blocked?: number;
  lint_warned?: number;
  lint_reasons?: Record<string, number>;
  /**
   * Everyone the content check held this week whose email has still not
   * gone out, from the send ledger (held-ledger.ts), this run or earlier.
   * null: the ledger could not be read. Absent: an older cron result.
   */
  held_without_send?: Array<{ user: string; reasons: string[] }> | null;
}

export interface SendNowResultView {
  /** "Sent to 20 of 22", "Sent to everyone (22)", "Nothing new to send". */
  title: string;
  /** "done": everyone this run reached got it. "partial": someone still needs it. */
  tone: "done" | "partial";
  /** The status chip above the lines: "Done", "Sent, 2 still to go", "Not sent yet". */
  status: string;
  /** One plain sentence per group of people, what happened and what happens next. */
  lines: string[];
  /** The content check's own findings, for the detail list under the verdict. */
  details: Array<{ reason: string; count: number }>;
  /** Label for the retry button, or null when a retry would do nothing. */
  retry: string | null;
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

export function sendNowResultView(r: SendRunCounts): SendNowResultView {
  const n = (x: number | undefined) => Math.max(0, x ?? 0);
  const sent = n(r.sent);
  const failed = n(r.failed);
  const held = n(r.lint_blocked);
  const later = n(r.deferred);
  const skipped = n(r.skipped);
  const owed = failed + held + later;
  const total = sent + owed;

  const stillHeldCount = r.held_without_send?.length ?? 0;
  const title =
    owed === 0 && stillHeldCount > 0
      ? `Sent to ${sent}, ${stillHeldCount} held this week`
      : total === 0
      ? skipped > 0
        ? "Nothing new to send"
        : "Nobody to send to"
      : owed === 0
        ? `Sent to everyone (${total})`
        : `Sent to ${sent} of ${total}`;

  const lines: string[] = [];
  if (total === 0 && skipped > 0) lines.push(`Everyone already has this week's email or opted out (${people(skipped)}). Nobody was emailed twice.`);
  if (owed > 0) lines.push(`${people(owed)} still ${owed === 1 ? "needs" : "need"} it.`);
  if (failed > 0) lines.push(`${people(failed)}: the mail service did not take the email. Tap the button below to try again; anyone who already has it is skipped.`);
  if (later > 0) lines.push(`${people(later)}: the send ran out of time before reaching them. Tap the button below to send to them.`);
  if (held > 0) lines.push(`${people(held)}: held by the content check, so nothing wrong went out. The team has an alert; once it is fixed, Send now again reaches just ${held === 1 ? "that person" : "them"}.`);
  if (total > 0 && skipped > 0) lines.push(`${people(skipped)} already had it or opted out, so they were skipped.`);
  const stillHeld = r.held_without_send;
  if (stillHeld === null) lines.push("The list of people held this week could not be read. The daily stats count them tomorrow morning.");
  else if (stillHeld && stillHeld.length > 0) {
    const names = stillHeld.map((h) => (h.reasons[0] ? `${h.user} (${h.reasons[0]})` : h.user)).join("; ");
    lines.push(`Held this week and still without it: ${names}. Nobody is dropped: once the check is fixed, Send now reaches ${stillHeld.length === 1 ? "this person" : "them"}.`);
  }
  if (n(r.lint_warned) > 0) lines.push(`${people(n(r.lint_warned))} got it with a line the team will reword next week.`);

  const details = Object.entries(r.lint_reasons ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([reason, count]) => ({ reason, count }));
  const retryable = failed + later;
  const missing = owed > 0 || (stillHeld?.length ?? 0) > 0;
  return {
    title,
    tone: missing ? "partial" : "done",
    status: owed === 0 ? (missing ? `Done, ${stillHeld!.length} held this week` : "Done") : sent === 0 ? "Not sent yet" : `Sent, ${owed} still to go`,
    lines,
    details,
    retry: retryable > 0 ? `Send to the ${retryable === 1 ? "1 person" : `${retryable} people`} it missed` : null,
  };
}

// ---------- the page (shared by every Send now state) ----------

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function sendNowPage(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;background:#EFEBE3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#15181D;">
<main style="max-width:520px;margin:16px auto;padding:22px 20px;background:#fff;border-radius:10px;">
<div style="font:700 11px/1 'SFMono-Regular',Menlo,monospace;letter-spacing:.16em;color:#B8730B;">DYNASTY GENERAL</div>
<h1 style="font:700 28px/1.2 Georgia,serif;margin:12px 0 0;">${esc(title)}</h1>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

export const p = (t: string) => `<p style="font-size:17px;line-height:1.5;color:#46505E;margin:12px 0 0;">${t}</p>`;
export const btn = (label: string) =>
  `<form method="post" style="margin-top:18px;"><button type="submit" style="font:700 15px -apple-system,Helvetica,Arial,sans-serif;padding:12px 18px;border-radius:6px;border:1px solid #15181D;background:#15181D;color:#fff;cursor:pointer;">${esc(label)}</button></form>`;

/** The result page body: status chip, one line per group, the retry button, then the check's detail. */
export function sendNowResultHtml(view: SendNowResultView): string {
  const color = view.tone === "done" ? "#1F7A4D" : "#B8730B";
  const status = `<div style="margin-top:6px;font:700 14px/1.4 -apple-system,Helvetica,Arial,sans-serif;color:${color};">${esc(view.status)}</div>`;
  const lines = view.lines.map((l) => p(esc(l))).join("");
  const details = view.details.length
    ? `<details style="margin-top:16px;"><summary style="font-size:14px;color:#46505E;cursor:pointer;">What the content check flagged</summary><ul style="font-size:14px;line-height:1.5;color:#46505E;margin:8px 0 0;padding-left:20px;">${view.details.map((d) => `<li>${esc(d.reason)} (${d.count} ${d.count === 1 ? "email" : "emails"})</li>`).join("")}</ul></details>`
    : "";
  return status + lines + (view.retry ? btn(view.retry) : "") + details;
}
