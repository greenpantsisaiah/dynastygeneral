/**
 * Renders the league scout result (/my-league/{username}) offline from the
 * committed real-league snapshot, with the same loader and components the
 * page uses (loadLeagueScout, BuildMap, RoomGrid, TeamScoutCard,
 * BriefSignupForm). Cloud sessions cannot reach Sleeper, so this is how the
 * PR screenshots are made on real league data (docs/team/QUALITY_BAR.md).
 *
 * Usage: npx tsx scripts/render-league-scout.tsx <username> <outFile> --css=path --html-class="..." [--league=name-prefix] [--base=http://localhost:3100/]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outFile = "league-scout.html"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const css = arg("css") ? readFileSync(arg("css")!, "utf8") : "";
  const htmlClass = arg("html-class") ?? "";
  const base = arg("base") ?? "";
  const leaguePick = arg("league");
  const snap = loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { RoomGrid, TeamScoutCard, tradeNote } = await import("../src/components/scout/league-scout-view");
  const { BuildMap } = await import("../src/components/home/build-map");
  const { BriefSignupForm } = await import("../src/components/landing/brief-signup-form");
  const { Ticker } = await import("../src/components/ui/ticker");
  const { BUILD_DOTS } = await import("../src/lib/strategy/build/geometry");
  const copy = await import("../src/lib/landing/league-scout-copy");
  const { GAME_DAY_WEEKDAY } = await import("../src/lib/email/brief-schedule");
  const { priceShort } = await import("../src/lib/landing/pricing-includes");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const args = { username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now: new Date(snap.captured_at) };
  const first = await loadLeagueScout(args);
  if (!first.ok) throw new Error(first.reason);
  const pickId = leaguePick ? first.leagues.find((l) => l.name.startsWith(leaguePick))?.leagueId : first.picked;
  const res = await loadLeagueScout({ ...args, leagueId: pickId });
  console.warn = quiet.warn;
  console.error = quiet.error;
  if (!res.ok || !res.scout) throw new Error("no scout");
  const s = res.scout;
  const me = s.teams.find((t) => t.isMe)!;
  const picked = res.leagues.find((l) => l.leagueId === res.picked)!;
  const note = tradeNote(s.trade);
  const body = renderToStaticMarkup(
    <main className="flex-1 bg-grid">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 sm:pt-12">
        <Ticker label={`Scouted · ${picked.teams} teams`} />
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">{picked.name}, scouted.</h1>
        <nav className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[...res.leagues].sort((a, b) => Number(b.leagueId === res.picked) - Number(a.leagueId === res.picked)).map((l) => (
            <a key={l.leagueId} className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs ${l.leagueId === res.picked ? "border-foreground bg-foreground text-background" : "border-border-strong text-muted"}`}>
              {l.name}
            </a>
          ))}
        </nav>
        <p className="text-sm text-muted">
          Your team first, then every opponent from most roster value to least. <a href="#start" className="font-semibold text-accent">Get this for all your leagues &darr;</a>
        </p>
        <TeamScoutCard t={me} totalTeams={s.totalTeams} />
        <div className="grid items-start gap-4 lg:grid-cols-2">
        <BuildMap
          teamAnchors
          myLabel="You"
          heading="How every team is built"
          intro={<>Each dot is a team in {s.leagueName}; yours is colored. Left is younger, higher means more value in the top 3 players. Tap a dot to see that team.</>}
          leagues={[{ leagueId: s.leagueId, leagueName: s.leagueName, oneSeason: s.kind === "redraft" || s.kind === "best_ball", dot: BUILD_DOTS[2], href: "", builds: s.builds }]}
        />
        <RoomGrid scout={s} />
        </div>
        <h2 className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">Every opponent</h2>
        {note && <p className="text-sm text-muted">{note}</p>}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {s.teams.filter((t) => !t.isMe).map((t) => (
            <TeamScoutCard key={t.rosterId} t={t} totalTeams={s.totalTeams} />
          ))}
        </div>
        <section className="mt-2 rounded-xl border border-accent/40 bg-accent/5 p-4 sm:p-5">
          <h2 className="text-lg font-semibold text-foreground">{copy.SCOUT_EMAIL_HEADING}</h2>
          <p className="mt-1 text-sm text-muted">{copy.scoutEmailAsk(GAME_DAY_WEEKDAY)}</p>
          <BriefSignupForm priceTag={priceShort(true)} submitLabel={copy.SCOUT_EMAIL_BUTTON} knownUsername={username} />
        </section>
      </div>
    </main>,
  );
  const html = `<!doctype html><html class="${htmlClass}"><head>${base ? `<base href="${base}">` : ""}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground">${body}</body></html>`;
  writeFileSync(outFile, html);
  console.log(`${s.leagueName}: ${s.teams.length} teams, trade ${JSON.stringify(s.trade)}`);
  for (const t of s.teams) console.log(`  ${t.isMe ? "*" : " "} ${t.label} | ${t.plan ?? "-"} | ${t.build?.nameLine ?? "-"} | ${t.angles.map((a) => a.text).join(" / ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
