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
import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { RoomGrid, TeamScoutCard, tradeNote } from "@/components/scout/league-scout-view";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/ratelimit";
import { getNflState } from "@/lib/sleeper";
import { loadLeagueScout, type LeagueScoutResult } from "@/lib/scout/league-scout";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { priceShort } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { SCOUT_EMAIL_BUTTON, SCOUT_EMAIL_HEADING, SCOUT_PATH, scoutEmailAsk } from "@/lib/landing/league-scout-copy";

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
      <p className="text-base text-foreground">{text}</p>
      <Link href={back} className="text-sm font-semibold text-accent">
        Try another username &rarr;
      </Link>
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

  const nfl = await getNflState().catch(() => null);
  if (!nfl) {
    console.error("[league-scout:nfl-state]", "Sleeper /state/nfl did not load");
    return <Problem back={back} text="Sleeper did not answer. Try again in a minute." />;
  }
  let res: LeagueScoutResult;
  try {
    res = await loadLeagueScout({
      username: cleaned,
      leagueId: typeof sp.league === "string" ? sp.league : null,
      season: nfl.season,
      nflWeek: nfl.week ?? null,
      seasonType: nfl.season_type ?? null,
      seasonStartDate: nfl.season_start_date ?? null,
    });
  } catch (err) {
    console.error("[league-scout:load]", cleaned, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return <Problem back={back} text="Sleeper did not answer. Try again in a minute." />;
  }
  if (!res.ok) {
    return (
      <Problem
        back={back}
        text={res.reason === "no_user" ? `No Sleeper account matches "${cleaned}". Check the spelling.` : `"${cleaned}" has no Sleeper football leagues this season.`}
      />
    );
  }

  const scout = res.scout;
  const picked = res.leagues.find((l) => l.leagueId === res.picked)!;
  const note = scout ? tradeNote(scout.trade) : null;
  const me = scout?.teams.find((t) => t.isMe) ?? null;
  const opponents = scout?.teams.filter((t) => !t.isMe) ?? [];

  return (
    <Shell>
      <Ticker label={`Scouted · ${picked.teams} teams`} />
      <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">{picked.name}, scouted.</h1>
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
      {!scout ? (
        <p className="text-base text-muted">This league did not load. Pick another above, or try again in a minute.</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            Your team first, then every opponent from most roster value to least. <a href="#start" className="font-semibold text-accent">Get this for all your leagues &darr;</a>
          </p>
          {me && <TeamScoutCard t={me} totalTeams={scout.totalTeams} />}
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
          <h2 className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">Every opponent</h2>
          {note && <p className="text-sm text-muted">{note}</p>}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {opponents.map((t) => (
              <TeamScoutCard key={t.rosterId} t={t} totalTeams={scout.totalTeams} />
            ))}
          </div>
        </>
      )}
      <section className="mt-2 rounded-xl border border-accent/40 bg-accent/5 p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-foreground">{SCOUT_EMAIL_HEADING}</h2>
        <p className="mt-1 text-sm text-muted">{scoutEmailAsk(GAME_DAY_WEEKDAY)}</p>
        <BriefSignupForm priceTag={priceShort(founderProOpen())} submitLabel={SCOUT_EMAIL_BUTTON} knownUsername={cleaned} />
      </section>
    </Shell>
  );
}
