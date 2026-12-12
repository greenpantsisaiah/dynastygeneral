/**
 * Per-league lineup page. Public, no auth (a Sleeper username and league id
 * are public, like /scout). Every Game Day email "Fix / Open lineup" button
 * and every /home lineup button lands here, because a direct sleeper.com link
 * opens the last-viewed league in Sleeper's phone app (Isaiah, 2026-11-29).
 * Its main action is our own league page, not Sleeper (Isaiah, 2026-12-04).
 * See src/lib/email/game-day/links.ts.
 */

import type { Metadata } from "next";
import { headers } from "next/headers";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/ratelimit";
import { SiteNav } from "@/components/site-nav";
import { getLeague, getNflState } from "@/lib/sleeper";
import { loadLineupPanel } from "@/lib/email/game-day/load";
import type { LeagueLineup } from "@/lib/email/game-day/lineup";
import { buildLineupLanding } from "@/lib/email/game-day/landing";
import { LineupLandingView } from "@/components/lineup/lineup-landing";
import { getOptionalUser } from "@/lib/auth/session";
import { flagOn } from "@/lib/flags/server";
import { recordEmailClick } from "@/lib/growth/product-events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your lineup", robots: { index: false, follow: false } };

const USERNAME = /^[A-Za-z0-9_.-]{1,40}$/;
const LEAGUE_ID = /^\d{5,25}$/;

export default async function LineupPage({ params, searchParams }: { params: Promise<{ leagueId: string }>; searchParams: Promise<{ u?: string; src?: string }> }) {
  const { leagueId } = await params;
  const { u, src } = await searchParams;
  const username = (u ?? "").trim().replace(/^@/, "");
  if (!LEAGUE_ID.test(leagueId)) return <Shell><p className="mx-auto max-w-xl px-4 py-8 text-sm text-muted">No league at that link.</p></Shell>;
  // Game Day lineup buttons land here (#365): count the email click for a
  // signed-in reader. Fire-and-forget; a session read failure never blocks the page.
  if (src) {
    const viewer = await getOptionalUser().catch(() => null);
    if (viewer) recordEmailClick({ userId: viewer.id, leagueId, src, enabled: flagOn("product_events", viewer.id) });
  }
  const rate = await checkRateLimit("lineup-page", clientIpFromHeaders(await headers()));
  if (!rate.allowed) {
    return <Shell><p className="mx-auto max-w-xl px-4 py-8 text-sm text-muted">Too many lineup pages opened from this connection. Try again in {Math.ceil(rate.reset_ms / 1000)} seconds.</p></Shell>;
  }

  let lineup: LeagueLineup | null = null;
  let skipped: string | null = null;
  let week: number | null = null;
  let leagueName = "this league";
  let season: string | null = null;
  let unknownUser = false;
  let notMember = false;
  try {
    const [nfl, league] = await Promise.all([getNflState(), getLeague(leagueId)]);
    if (league?.name) leagueName = league.name;
    week = nfl?.week ?? null;
    season = nfl?.season ?? null;
    if (nfl?.week && USERNAME.test(username)) {
      const res = await loadLineupPanel({ username, season: nfl.season, week: nfl.week, now: new Date(), logTag: "lineup-page", onlyLeagueId: leagueId });
      // A username Sleeper doesn't know is the link's problem, not ours: no incident (reviewer, 2026-11-29).
      if ("error" in res) {
        if (res.error === "Sleeper user not found") {
          unknownUser = true;
          console.warn("lineup-page: unknown username", leagueId);
        } else console.error("[lineup-page]", leagueId, res.error);
      }
      else {
        lineup = res.panel.leagues.find((l) => l.leagueId === leagueId) ?? null;
        skipped = res.panel.skipped[0]?.reason ?? null;
        notMember = !lineup && !skipped && !res.userNames.length;
      }
    }
  } catch (err) {
    console.error("[lineup-page]", leagueId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  const miss = lineup || skipped ? undefined : !username ? "no_username" : !USERNAME.test(username) || unknownUser ? "unknown_username" : notMember ? "not_member" : "unreadable";
  const v = buildLineupLanding({ leagueId, leagueName, week, lineup, skipped, miss, username: USERNAME.test(username) ? username : null, season });

  return (
    <Shell>
      <LineupLandingView v={v} />
    </Shell>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        {children}
      </main>
    </>
  );
}
