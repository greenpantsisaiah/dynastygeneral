"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  META_PIXEL_ID,
  adShareAllowed,
  type MetaPixelEvent,
} from "@/lib/ads/meta-pixel";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  loaded?: boolean;
  version?: string;
  push?: unknown;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
  interface Navigator {
    globalPrivacyControl?: boolean;
  }
}

function allowedHere(): boolean {
  return adShareAllowed({
    pathname: window.location.pathname,
    cookie: document.cookie,
    globalPrivacyControl: navigator.globalPrivacyControl,
  });
}

/** Meta's base snippet, with automatic configuration off before init. */
function loadPixel() {
  if (window.fbq) return;
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue!.push(args);
  } as Fbq;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  window.fbq = n;
  if (!window._fbq) window._fbq = n;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  // No button or form-field scraping: Meta gets the page and our two events only.
  n("set", "autoConfig", false, META_PIXEL_ID);
  n("init", META_PIXEL_ID);
}

/** Send one event when the pixel may run on this page. Never throws. */
export function metaPixelEvent(event: MetaPixelEvent) {
  try {
    if (!allowedHere()) return;
    loadPixel();
    window.fbq?.("track", event);
  } catch {
    // Measurement must never reach the page.
  }
}

/** Revoke after "Don't share my data" so an already loaded pixel stops sending. */
export function revokeMetaPixel() {
  try {
    window.fbq?.("consent", "revoke");
  } catch {
    // ignore
  }
}

/** Counts a page view on each allowed public page (client navigations included). */
export function MetaPixel({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  useEffect(() => {
    if (!enabled) return;
    metaPixelEvent("PageView");
  }, [enabled, pathname]);
  return null;
}
