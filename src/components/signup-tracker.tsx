"use client";

import { useEffect } from "react";
import { track } from "@/lib/analytics";
import { readSignupFlag } from "@/lib/growth/signup-event";

/**
 * Sends GA4 `sign_up` once when a server-side sign-in (Google, emailed
 * link) created a brand-new account. The server marks that with a one-time
 * `dg_signup` query flag (src/lib/growth/signup-event.ts); this strips the
 * flag right away so a reload or a shared URL never counts twice.
 * Renders nothing and never throws.
 */
export function SignupTracker() {
  useEffect(() => {
    try {
      const { method, cleanHref } = readSignupFlag(window.location.href);
      if (cleanHref !== window.location.href) {
        window.history.replaceState(window.history.state, "", cleanHref);
      }
      if (method) track({ event: "sign_up", method });
    } catch {
      // Measurement must never reach the page.
    }
  }, []);
  return null;
}
