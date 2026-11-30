"use client";

/**
 * The fixed bottom row ("What's new" bottom-left, "Feedback"
 * bottom-right) floats over the page. On a phone it sat on top of the
 * Coach input: the Send button and the right edge of the textarea were
 * under the Feedback pill, and the start of the textarea under the
 * What's new pill. With the keyboard open the pills ride up with the
 * viewport and cover the line being typed.
 *
 * Rule (one place, both pills read it): below the lg breakpoint, step the
 * pills aside while any element marked with `data-floating-avoid` overlaps
 * the bottom band the pills occupy; on phone widths, also while a text
 * field has focus (keyboard up). They
 * come back as soon as the field blurs or scrolls away, so neither
 * feature is removed.
 */

import { useEffect, useState } from "react";

/** Mark an element (a chat input, a form footer) the pills must never cover. */
export const FLOATING_AVOID_ATTR = "data-floating-avoid";

/** Tailwind `sm` breakpoint. Below it a focused text field means the phone keyboard is up. */
export const FLOATING_PHONE_MAX_WIDTH = 640;

/**
 * Tailwind `lg` breakpoint. Below it the Coach panel stacks inline with the
 * page (it becomes a sticky side column only at lg), so its Send button can
 * land under the Feedback pill on tablets too (820x1180, 1023x768). The
 * avoid-band check runs below this width; the focus rule stays phone-only.
 */
export const FLOATING_STACKED_MAX_WIDTH = 1024;

/**
 * Height of the bottom band the pills occupy: bottom-4 (16px) plus the
 * h-10 pill (40px) plus a 16px breathing gap.
 */
export const FLOATING_BAND_PX = 72;

export interface FloatingPillsInput {
  viewportWidth: number;
  viewportHeight: number;
  /** A text input, textarea, or contenteditable has focus (phone keyboard up). */
  textFieldFocused: boolean;
  /** Bounding rects of every `data-floating-avoid` element. */
  avoidRects: Array<{ top: number; bottom: number }>;
}

/** Pure decision, so it is testable without a DOM. */
export function shouldHideFloatingPills(i: FloatingPillsInput): boolean {
  if (i.viewportWidth >= FLOATING_STACKED_MAX_WIDTH) return false;
  if (i.textFieldFocused && i.viewportWidth < FLOATING_PHONE_MAX_WIDTH) return true;
  const bandTop = i.viewportHeight - FLOATING_BAND_PX;
  return i.avoidRects.some((r) => r.bottom > bandTop && r.top < i.viewportHeight);
}

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
]);

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

function readState(): boolean {
  const avoidRects = Array.from(
    document.querySelectorAll(`[${FLOATING_AVOID_ATTR}]`),
  ).map((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  });
  return shouldHideFloatingPills({
    viewportWidth: window.innerWidth,
    viewportHeight: window.visualViewport?.height ?? window.innerHeight,
    textFieldFocused: isTextField(document.activeElement),
    avoidRects,
  });
}

/** True while the floating pills should step aside. */
export function useFloatingPillsHidden(): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setHidden(readState());
      });
    };
    update();
    const vv = window.visualViewport;
    window.addEventListener("scroll", update, { passive: true, capture: true });
    window.addEventListener("resize", update);
    vv?.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update, { capture: true });
      window.removeEventListener("resize", update);
      vv?.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);

  return hidden;
}
