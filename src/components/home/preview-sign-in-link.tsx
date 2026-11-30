"use client";

import { useState } from "react";

/**
 * The way back for a homepage signup: the sign-in link was emailed at signup,
 * and this sends a fresh one. The address stays server-side (signed cookie).
 */
export function PreviewSignInLink() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | { error: string }>("idle");

  async function send() {
    setState("sending");
    try {
      const res = await fetch("/api/auth/signin-link", { method: "POST" });
      if (res.ok) return setState("sent");
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setState({ error: body?.error ?? "The link didn't send. Retry in a moment." });
    } catch {
      setState({ error: "The link didn't send. Check your connection and retry." });
    }
  }

  return (
    <div className="text-foreground" data-testid="preview-way-back">
      <p>Sign in by email. New accounts already have a link in the inbox.</p>
      <button
        type="button"
        onClick={send}
        disabled={state === "sending"}
        className="mt-2 inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-black disabled:opacity-50"
      >
        {state === "sending" ? "Sending link." : "Email me a sign-in link"}
      </button>
      {state === "sent" && <p role="status" className="mt-2">New link sent. It works on any device.</p>}
      {typeof state === "object" && <p role="alert" className="mt-2 text-danger">{state.error}</p>}
    </div>
  );
}
