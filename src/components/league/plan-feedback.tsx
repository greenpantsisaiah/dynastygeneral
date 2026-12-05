"use client";

/**
 * "Wrong read? Say why": one text box that posts to the existing feedback
 * route (POST /api/feedback), tagged so the admin feedback list shows which
 * plan read the reader disputes. No new table, no new route.
 */

import { useState } from "react";

export function PlanFeedback({ leagueName, planName }: { leagueName: string; planName: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function send() {
    if (!text.trim()) return;
    setStatus("sending");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: `[plan-read] ${leagueName} reads ${planName}. Reader says: ${text.trim()}`.slice(0, 4000),
          page_url: window.location.href.split("#")[0],
        }),
      });
      setStatus(res.ok ? "sent" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") return <p className="mt-3 text-xs text-muted">Logged. The read is checked against what you said.</p>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-block rounded-lg border border-border-strong px-3.5 py-2 text-sm font-semibold text-foreground hover:bg-surface-2"
        aria-expanded={open}
      >
        Wrong read? Say why
      </button>
      {open && (
        <div className="mt-3 w-full">
          <label className="block text-xs text-muted" htmlFor="plan-feedback-text">
            What does the {planName} read miss about this team?
          </label>
          <textarea
            id="plan-feedback-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={1000}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface p-2 text-base text-foreground sm:text-sm"
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={send}
              disabled={status === "sending" || !text.trim()}
              className="rounded-lg bg-foreground px-3.5 py-2 text-sm font-semibold text-background disabled:opacity-50"
            >
              {status === "sending" ? "Sending" : "Send"}
            </button>
            {status === "error" && <span className="text-xs text-danger">Could not send. Try again.</span>}
          </div>
        </div>
      )}
    </>
  );
}
