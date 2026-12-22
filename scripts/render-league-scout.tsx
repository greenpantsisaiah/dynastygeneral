/**
 * Renders the league scout result (/my-league/{username}) offline from the
 * committed real-league snapshot, with the same loader and components the
 * page uses (loadLeagueScout, BuildMap, RoomGrid, TeamScoutCard,
 * ScoutEmailAsk). Cloud sessions cannot reach Sleeper, so this is how the
 * PR screenshots are made on real league data (docs/team/QUALITY_BAR.md).
 *
 * Usage: npx tsx scripts/render-league-scout.tsx <username> <outFile> --css=path --html-class="..." [--league=name-prefix] [--base=http://localhost:3100/] [--season-type=post --week=19] [--undrafted=alone|beside]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { UNDRAFTED_ID, withUndrafted } from "../evals/fixtures/real-leagues/undrafted";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outFile = "league-scout.html"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const css = arg("css") ? readFileSync(arg("css")!, "utf8") : "";
  const htmlClass = arg("html-class") ?? "";
  const base = arg("base") ?? "";
  const leaguePick = arg("league");
  // --undrafted opens the league of #1059, alone or beside the real ones, through the real loader.
  const undrafted = arg("undrafted");
  const real = loadRealLeagueSnapshot(username);
  const snap = undrafted ? withUndrafted(real, 1, 0, undrafted === "alone") : real;
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { OffseasonCard, RoomGrid, ScoutOpponents, TeamScoutCard } = await import("../src/components/scout/league-scout-view");
  const { BuildMap } = await import("../src/components/home/build-map");
  const { ScoutEmailAsk } = await import("../src/components/scout/scout-email-ask");
  const { landingReadFor } = await import("../src/lib/landing/season-lead-load");
  const { Ticker } = await import("../src/components/ui/ticker");
  const { BUILD_DOTS } = await import("../src/lib/strategy/build/geometry");
  const { priceShort } = await import("../src/lib/landing/pricing-includes");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  // --season-type / --week: render another phase of the same rosters (e.g. post at week 19 or 1, #264).
  const seasonType = arg("season-type") ?? ns.season_type;
  const nflWeek = arg("week") != null ? Number(arg("week")) : ns.week;
  const args = { username, season: ns.season, nflWeek, seasonType, seasonStartDate: ns.season_start_date ?? null, now: new Date(snap.captured_at) };
  const wrap = (inner: React.ReactNode) =>
    `<!doctype html><html class="${htmlClass}"><head>${base ? `<base href="${base}">` : ""}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground">${renderToStaticMarkup(
      <main className="flex-1 bg-grid"><div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 sm:pt-12">{inner}</div></main>,
    )}</body></html>`;
  // --problem=<username>: the view a username that does not scout gets, through the real loader.
  const problemUser = arg("problem");
  if (problemUser) {
    const { ScoutProblem } = await import("../src/components/scout/league-scout-view");
    const { scoutProblemText } = await import("../src/lib/landing/league-scout-copy");
    const r = await loadLeagueScout({ ...args, username: problemUser }).catch(() => null);
    console.warn = quiet.warn;
    console.error = quiet.error;
    const text = scoutProblemText(r == null ? "sleeper_down" : r.ok ? (() => { throw new Error(`${problemUser} scouts fine`); })() : r.reason, problemUser);
    writeFileSync(outFile, wrap(<ScoutProblem text={text} back="/my-league" />));
    console.log(`problem view: ${text}`);
    return;
  }
  const first = await loadLeagueScout(args);
  if (!first.ok) throw new Error(first.reason);
  const pickId = undrafted ? UNDRAFTED_ID : leaguePick ? first.leagues.find((l) => l.name.startsWith(leaguePick))?.leagueId : first.picked;
  const res = await loadLeagueScout({ ...args, leagueId: pickId });
  console.warn = quiet.warn;
  console.error = quiet.error;
  const leagueNav = (r: Extract<typeof first, { ok: true }>) => (
    <nav className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {[...r.leagues].sort((a, b) => Number(b.leagueId === r.picked) - Number(a.leagueId === r.picked)).map((l) => (
        <a key={l.leagueId} className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs ${l.leagueId === r.picked ? "border-foreground bg-foreground text-background" : "border-border-strong text-muted"}`}>
          {l.name}
        </a>
      ))}
    </nav>
  );
  if (res.ok && res.undrafted) {
    const { undraftedScoutCopy } = await import("../src/lib/landing/league-scout-copy");
    const copy = undraftedScoutCopy(res.leagues.find((l) => l.leagueId === res.picked)!, res.leagues.length);
    writeFileSync(outFile, wrap(<><Ticker label={copy.ticker} /><h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">{copy.heading}</h1>{res.leagues.length > 1 && leagueNav(res)}<p className="text-base text-muted">{copy.line}</p></>));
    console.log(`undrafted view: ${copy.heading} ${copy.line}`);
    return;
  }
  if (!res.ok || !res.scout) throw new Error("no scout");
  const s = res.scout;
  const me = s.teams.find((t) => t.isMe)!;
  const picked = res.leagues.find((l) => l.leagueId === res.picked)!;
  const body = renderToStaticMarkup(
    <main className="flex-1 bg-grid">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 sm:pt-12">
        <Ticker label={`Scouted · ${picked.teams} teams`} />
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">{picked.name}, scouted.</h1>
        {leagueNav(res)}
        <p className="text-sm text-muted">
          Your team first, then every opponent from most roster value to least. <a href="#start" className="font-semibold text-accent">Get this for all your leagues &darr;</a>
        </p>
        <TeamScoutCard t={me} totalTeams={s.totalTeams} thisSeason={s.trade.open === false} />
        {s.offseason && <OffseasonCard read={s.offseason} />}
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
        <ScoutOpponents scout={s} />
        {/* The page's own season read (#881), so --season-type=post renders the offseason ask. */}
        <ScoutEmailAsk username={username} priceTag={priceShort(true)} season={landingReadFor({ season_type: seasonType, week: nflWeek }, true).season} />
      </div>
    </main>,
  );
  const html = `<!doctype html><html class="${htmlClass}"><head>${base ? `<base href="${base}">` : ""}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground">${body}</body></html>`;
  writeFileSync(outFile, html);
  console.log(`${s.leagueName}: ${s.teams.length} teams, trade ${JSON.stringify(s.trade)}`);
  if (s.offseason) console.log(`offseason: ${JSON.stringify(s.offseason)}`);
  for (const t of s.teams) console.log(`  ${t.isMe ? "*" : " "} ${t.label} | ${t.plan ?? "-"} | ${t.build?.nameLine ?? "-"} | ${t.angles.map((a) => a.text).join(" / ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
