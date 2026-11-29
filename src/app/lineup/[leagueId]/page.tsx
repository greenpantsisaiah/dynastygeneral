/**
 * Per-league lineup page. Public, no auth (a Sleeper username and league id
 * are public, like /scout). Every Game Day email "Fix / Open lineup" button
 * and every /home lineup button lands here, because a direct sleeper.com link
 * opens the last-viewed league in Sleeper's phone app (Isaiah, 2026-11-29).
 * See src/lib/email/game-day/links.ts.
 */

import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { getLeague, getNflState } from "@/lib/sleeper";
import { loadLineupPanel } from "@/lib/email/game-day/load";
import type { LeagueLineup } from "@/lib/email/game-day/lineup";
import { buildLineupLanding } from "@/lib/email/game-day/landing";
import { LineupLandingView } from "@/components/lineup/lineup-landing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your lineup", robots: { index: false, follow: false } };

const USERNAME = /^[A-Za-z0-9_.-]{1,40}$/;
const LEAGUE_ID = /^\d{5,25}$/;

export default async function LineupPage({ params, searchParams }: { params: Promise<{ leagueId: string }>; searchParams: Promise<{ u?: string }> }) {
  const { leagueId } = await params;
  const { u } = await searchParams;
  const username = (u ?? "").trim().replace(/^@/, "");
  if (!LEAGUE_ID.test(leagueId)) return <Shell><p className="mx-auto max-w-xl px-4 py-8 text-sm text-muted">No league at that link.</p></Shell>;

  let lineup: LeagueLineup | null = null;
  let skipped: string | null = null;
  let week: number | null = null;
  let leagueName = "this league";
  try {
    const [nfl, league] = await Promise.all([getNflState(), getLeague(leagueId)]);
    if (league?.name) leagueName = league.name;
    week = nfl?.week ?? null;
    if (nfl?.week && USERNAME.test(username)) {
      const res = await loadLineupPanel({ username, season: nfl.season, week: nfl.week, now: new Date(), logTag: "lineup-page", onlyLeagueId: leagueId });
      if ("error" in res) console.error("[lineup-page]", leagueId, res.error);
      else {
        lineup = res.panel.leagues.find((l) => l.leagueId === leagueId) ?? null;
        skipped = res.panel.skipped[0]?.reason ?? null;
      }
    }
  } catch (err) {
    console.error("[lineup-page]", leagueId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  const miss = lineup || skipped ? undefined : USERNAME.test(username) ? "unreadable" : "no_username";
  const v = buildLineupLanding({ leagueId, leagueName, week, lineup, skipped, miss });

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
