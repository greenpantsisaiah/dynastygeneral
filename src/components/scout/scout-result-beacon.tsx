"use client";

/**
 * Counts "saw the email ask" on the league scout (#778): rendered only when
 * /my-league/{username} shows a scouted league, so the email ask is on the
 * page. One `scout_result_view` per visit (switching leagues on the page
 * sends nothing more); the ad's utm tags ride on the URL, so the row is
 * credited to the campaign. Renders nothing and never touches the page.
 */

import { useEffect } from "react";
import { beacon } from "@/components/landing/brief-signup-form";

const SENT_KEY = "dg_scout_result_sent";

export function ScoutResultBeacon() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SENT_KEY)) return;
      window.sessionStorage.setItem(SENT_KEY, "1");
    } catch {
      // Storage blocked: send anyway; the report counts one per visit id.
    }
    beacon("scout_result_view");
  }, []);
  return null;
}
