import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Trade Analysis",
  robots: { index: false, follow: false },
};
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { TradeForm } from "./trade-form";
import {
  getLeague,
  getLeagueUsers,
  getNflState,
  getRosters,
  getUserByUsername,
} from "@/lib/sleeper/client";
import { leagueManagerOptions } from "@/lib/trade/manager-options";
import { buildFormatRulesFromRosterPositions } from "@/lib/engine/llm-contract";
import { leagueTypeFromSettings } from "@/lib/strategy/league-state/snapshot";
import { tradeWindow, type TradeWindow } from "@/lib/strategy/verdict/trade-window";

/**
 * Best effort: whether trades can go through in this league right now
 * (canonical `tradeWindow`). Null when Sleeper is unreachable or it is
 * the offseason, so the page simply shows no note.
 */
async function loadTradeWindow(leagueId: string): Promise<TradeWindow | null> {
  try {
    const [league, nfl] = await Promise.all([getLeague(leagueId), getNflState()]);
    if (!league || !nfl) return null;
    if (nfl.season_type !== "regular" && nfl.season_type !== "post") return null;
    const rules = buildFormatRulesFromRosterPositions({
      rosterPositions: league.roster_positions ?? [],
      scoringHighlights: [],
      isSuperflex: false,
      leagueSettings: (league.settings ?? null) as Record<string, unknown> | null,
      leagueType: leagueTypeFromSettings((league.settings ?? null) as Record<string, unknown> | null),
    });
    return tradeWindow(rules, nfl.week ?? null);
  } catch (err) {
    const e = err as Error;
    console.error("[trade:window]", e.message, e.stack);
    return null;
  }
}

/** Best effort: the form still works as free text if Sleeper is slow or down. */
async function loadManagers(leagueId: string, username: string): Promise<string[]> {
  try {
    const [rosters, users, me] = await Promise.all([
      getRosters(leagueId),
      getLeagueUsers(leagueId),
      username ? getUserByUsername(username) : Promise.resolve(null),
    ]);
    return leagueManagerOptions({ rosters, users, mySleeperUserId: me?.user_id ?? null });
  } catch (err) {
    const e = err as Error;
    console.error("[trade:managers]", e.message, e.stack);
    return [];
  }
}

type PageProps = {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<{ mode?: string; username?: string; season?: string; send?: string; receive?: string; manager?: string }>;
};

export default async function TradePage({ params, searchParams }: PageProps) {
  const { leagueId } = await params;
  const { mode, username = "", season = "", send = "", receive = "", manager = "" } = await searchParams;
  // Prefill from a /home trade card: the opening offer the analysts priced.
  const clip = (v: string) => v.slice(0, 300);
  const prefill = { send: clip(send), receive: clip(receive), manager: clip(manager) };
  const outbound = mode === "outbound";
  const validId = /^[a-zA-Z0-9_-]{1,32}$/.test(leagueId);
  const [managers, window] = await Promise.all([
    outbound || !validId ? Promise.resolve([]) : loadManagers(leagueId, username),
    validId ? loadTradeWindow(leagueId) : Promise.resolve(null),
  ]);

  const back = `/leagues/${leagueId}${
    username || season
      ? `?${new URLSearchParams({
          ...(username ? { username } : {}),
          ...(season ? { season } : {}),
        }).toString()}`
      : ""
  }`;

  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto max-w-3xl px-6 py-16 sm:py-24">
          <div className="flex items-center justify-between">
            <Ticker
              label={outbound ? "Outbound trade · live" : "Incoming trade · live"}
            />
            <Link
              href={back}
              className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2 hover:text-foreground"
            >
              ← Back to hub
            </Link>
          </div>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {outbound ? "Attack a target." : "Should you take this deal?"}
          </h1>
          <p className="mt-4 max-w-2xl text-muted">
            {outbound
              ? "Name a target: a specific player, a manager whose roster you want to raid, or a specific draft pick. You'll get the attack angle, three tiered packages (conservative / fair / aggressive), a copy-ready opener, and the walk-away floor."
              : "Upload the Sleeper screenshot or type what you send and what you receive. You'll get accept / counter / decline / wait, three competing reads of the deal, the opponent read, leverage, and a copy-ready message for your league chat."}
          </p>

          {window && !window.open && (
            <p
              role="status"
              className="mt-4 max-w-2xl rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm text-foreground"
            >
              {window.reason === "deadline_passed" && window.league_type !== "redraft"
                ? `Trade deadline passed after week ${window.deadline_week}, so no trade can go through until the offseason. You can still check an offer to plan for then.`
                : window.label}
            </p>
          )}

          {!outbound && prefill.send && prefill.receive && (
            <p className="mt-4 max-w-2xl rounded-lg border border-accent/30 bg-accent/5 p-3 text-sm text-foreground">
              Filled in with your opening offer{prefill.manager ? ` to ${prefill.manager}` : ""}. Check it now, or when
              they answer, change it to their counter and check that.
            </p>
          )}

          <TradeForm
            leagueId={leagueId}
            sleeperUsername={username}
            mode={outbound ? "outbound" : "incoming"}
            prefill={prefill}
            managers={managers}
          />
        </div>
      </main>
    </>
  );
}
