"use client";

import { useEffect } from "react";

/**
 * Scrolls the card an email link points at (/home?item={id}) into view on
 * load, so a phone reader lands on it even when cards sit above it.
 */
export function FocusScroll({ id }: { id: string | null }) {
  useEffect(() => {
    if (!id) return;
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: "start" });
  }, [id]);
  return null;
}
