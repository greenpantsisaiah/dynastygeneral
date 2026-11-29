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
    <p className="text-foreground" data-testid="preview-way-back">
      New account? A sign-in link is in your inbox. Already had one? Go to{" "}
      <a href="/login" className="font-semibold text-accent underline">Sign in</a> and ask for a link, or{" "}
      <button
        type="button"
        onClick={send}
        disabled={state === "sending"}
        className="font-semibold text-accent underline disabled:opacity-50"
      >
        {state === "sending" ? "sending a new one" : "email me a link"}
      </button>
      .
      {state === "sent" && <span role="status"> New link sent. It works on any device.</span>}
      {typeof state === "object" && <span role="alert" className="text-danger"> {state.error}</span>}
    </p>
  );
}
