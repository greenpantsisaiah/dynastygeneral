"use client";

import { useEffect, useState } from "react";
import { AD_OPT_OUT_COOKIE, hasAdOptOut } from "@/lib/ads/meta-pixel";
import { revokeMetaPixel } from "@/components/meta-pixel";

/** The "Don't share my data" control on /privacy. Sets a one-year cookie the pixel checks. */
export function AdShareOptOut() {
  const [state, setState] = useState<"unknown" | "sharing" | "off" | "gpc">("unknown");
  useEffect(() => {
    if (navigator.globalPrivacyControl === true) setState("gpc");
    else setState(hasAdOptOut(document.cookie) ? "off" : "sharing");
  }, []);
  if (state === "gpc") {
    return (
      <p className="mt-3 text-sm">
        Your browser sends Global Privacy Control, so this site does not share your visits with Meta.
      </p>
    );
  }
  if (state === "off") {
    return <p className="mt-3 text-sm">Done. This browser no longer shares visits with Meta.</p>;
  }
  return (
    <button
      type="button"
      className="mt-3 rounded border border-border-soft px-3 py-2 text-sm hover:text-foreground"
      onClick={() => {
        document.cookie = `${AD_OPT_OUT_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
        revokeMetaPixel();
        setState("off");
      }}
    >
      Don&apos;t share my data
    </button>
  );
}
