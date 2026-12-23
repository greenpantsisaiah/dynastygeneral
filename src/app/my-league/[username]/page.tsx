/**
 * The scouted league (/my-league/{username}?league={id}): the payoff of the
 * "Scout every team" ad. Public, no account, no email: the visitor's own
 * team, the builds map of every roster, the room grid, and a card per
 * opponent with its plan, odds, build and how to beat it. The email ask
 * comes after the payoff (issue #591), and the signup opens /home with every
 * league.
 *
 * Data: loadLeagueScout (lib/scout/league-scout.ts), the same canonicals the
 * brief and /home run. No LLM call. Rate-limited per IP because each view
 * runs Sleeper, the value pool and the season sim for one league.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { BuildMap } from "@/components/home/build-map";
import { ScoutEmailAsk } from "@/components/scout/scout-email-ask";
import { ScoutResultBeacon } from "@/components/scout/scout-result-beacon";
import { OffseasonCard, RoomGrid, ScoutOpponents, ScoutProblem, TeamScoutCard } from "@/components/scout/league-scout-view";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/ratelimit";
import { getNflState } from "@/lib/sleeper";
import { loadLeagueScout, scoutTimingLine, type LeagueScoutResult } from "@/lib/scout/league-scout";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { priceShort } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { SCOUT_PATH, SCOUT_SLOW_MS, scoutProblemText, undraftedScoutCopy } from "@/lib/landing/league-scout-copy";
import { tradeClockWeek } from "@/lib/strategy/verdict/trade-window";
import { landingReadFor } from "@/lib/landing/season-lead-load";
import { flagOn } from "@/lib/flags/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }): Promise<Metadata> {
  const { username } = await params;
  return {
    title: `League scout: ${decodeURIComponent(username)}`,
    robots: { index: false, follow: false },
  };
}

type PageProps = {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The ad's utm tags, kept on every link so the email step is credited to the campaign. */
function keepUtm(sp: Record<string, string | string[] | undefined>, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k.startsWith("utm_") && typeof v === "string") q.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 sm:pt-12">{children}</div>
      </main>
    </>
  );
}

function Problem({ text, back }: { text: string; back: string }) {
  return (
    <Shell>
      <ScoutProblem text={text} back={back} />
    </Shell>
  );
}

export default async function ScoutedLeaguePage({ params, searchParams }: PageProps) {
  const { username } = await params;
  const sp = await searchParams;
  const cleaned = decodeURIComponent(username).trim().replace(/^@/, "");
  if (!cleaned || cleaned.length > 40) notFound();
  const back = `${SCOUT_PATH}${keepUtm(sp)}`;

  const ip = clientIpFromHeaders(await headers());
  const rate = await checkRateLimit("league-scout", ip);
  if (!rate.allowed) {
    return <Problem back={back} text={`Too many scouts from this network in a few minutes (${rate.limit} per 10 minutes). Try again in ${Math.ceil(rate.reset_ms / 60000)} minutes.`} />;
  }

  const t0 = Date.now();
  const nfl = await getNflState().catch(() => null);
  if (!nfl) {
    console.error("[league-scout:nfl-state]", "Sleeper /state/nfl did not load");
    return <Problem back={back} text={scoutProblemText("sleeper_down", cleaned)} />;
  }
  let res: LeagueScoutResult;
  try {
    res = await loadLeagueScout({
      username: cleaned,
      leagueId: typeof sp.league === "string" ? sp.league : null,
      season: nfl.season,
      nflWeek: tradeClockWeek(nfl),
      seasonType: nfl.season_type ?? null,
      seasonStartDate: nfl.season_start_date ?? null,
    });
  } catch (err) {
    console.error("[league-scout:load]", cleaned, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return <Problem back={back} text={scoutProblemText("sleeper_down", cleaned)} />;
  }
  // A slow scout costs ad money quietly: over SCOUT_SLOW_MS the tag opens an incident (#758),
  // naming the time per stage (#813); numbers are normalized out of the fingerprint, so it stays one incident.
  const loadMs = Date.now() - t0;
  if (loadMs > SCOUT_SLOW_MS) {
    console.error("[my-league:slow]", `scout took ${loadMs} ms (over ${SCOUT_SLOW_MS} ms)`, res.ok ? scoutTimingLine(res.timings) : res.reason);
  }
  if (!res.ok) {
    return (
      <Problem
        back={back}
        text={scoutProblemText(res.reason === "no_user" ? "no_user" : "no_leagues", cleaned)}
      />
    );
  }

  const scout = res.scout;
  const picked = res.leagues.find((l) => l.leagueId === res.picked)!;
  const me = scout?.teams.find((t) => t.isMe) ?? null;

  return (
    <Shell>
      <Ticker label={res.undrafted ? undraftedScoutCopy(picked, res.leagues.length).ticker : `Scouted · ${picked.teams} teams`} />
      <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">{res.undrafted ? undraftedScoutCopy(picked, res.leagues.length).heading : `${picked.name}, scouted.`}</h1>
      {res.leagues.length > 1 && (
        <nav aria-label="Your leagues" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[...res.leagues].sort((a, b) => Number(b.leagueId === res.picked) - Number(a.leagueId === res.picked)).map((l) => (
            <Link
              key={l.leagueId}
              href={`/my-league/${encodeURIComponent(cleaned)}${keepUtm(sp, { league: l.leagueId })}`}
              className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs ${l.leagueId === res.picked ? "border-foreground bg-foreground text-background" : "border-border-strong text-muted"}`}
            >
              {l.name}
            </Link>
          ))}
        </nav>
      )}
      {res.undrafted ? (
        <p className="text-base text-muted">{undraftedScoutCopy(picked, res.leagues.length).line}</p>
      ) : !scout ? (
        <p className="text-base text-muted">This league did not load. Pick another above, or try again in a minute.</p>
      ) : (
        <>
          <ScoutResultBeacon dynasty={res.leagues.some((l) => l.kind === "dynasty" || l.kind === "keeper")} />
          <p className="text-sm text-muted">
            Your team first, then every opponent from most roster value to least. <a href="#start" className="font-semibold text-accent">Get this for all your leagues &darr;</a>
          </p>
          {me && <TeamScoutCard t={me} totalTeams={scout.totalTeams} thisSeason={scout.trade.open === false} />}
          {scout.offseason && <OffseasonCard read={scout.offseason} />}
          <div className="grid items-start gap-4 lg:grid-cols-2">
          {scout.builds.some((b) => b.isMe) && (
            <BuildMap
              teamAnchors
              myLabel="You"
              heading="How every team is built"
              intro={<>Each dot is a team in {scout.leagueName}; yours is colored. Left is younger, higher means more value in the top 3 players. Tap a dot to see that team.</>}
              leagues={[{ leagueId: scout.leagueId, leagueName: scout.leagueName, oneSeason: scout.kind === "redraft" || scout.kind === "best_ball", dot: BUILD_DOTS[2], href: "", builds: scout.builds }]}
            />
          )}
          <RoomGrid scout={scout} />
          </div>
          <ScoutOpponents scout={scout} />
        </>
      )}
      {/* The homepage's season read on the same Sleeper state (#881): the offseason ask sells only the offseason brief. */}
      <ScoutEmailAsk username={cleaned} priceTag={priceShort(founderProOpen())} season={landingReadFor(nfl, flagOn("landing_season_lead", "homepage")).season} />
    </Shell>
  );
}
