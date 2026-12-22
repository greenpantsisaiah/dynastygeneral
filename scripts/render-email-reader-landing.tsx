/**
 * Renders what a signed-out reader sees after tapping a welcome email link
 * (#951, #992), offline from the committed real-league snapshot:
 *   1. builds the recipient's reader link the way the welcome send does
 *      (`tagEmailLinks` with `emailReaderToken`),
 *   2. runs it through the real `src/proxy.ts` (303 to the same address
 *      without `r`, token moved into the HttpOnly `dg_email_reader` cookie),
 *   3. reads that cookie with `readEmailReader` the way /home does, and
 *   4. renders the /home preview for the username the cookie names: the
 *      preview banner (same markup and copy as `PreviewBanner` in
 *      src/app/home/page.tsx, which is not exported) over `DecisionHome`.
 *
 * Usage: npx tsx scripts/render-email-reader-landing.tsx <username> <outDir> [--css=path]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outDir = "render-out"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  process.env.EMAIL_UNSUBSCRIBE_SECRET ??= "render-only-key-not-a-secret-0123456789";
  const snap = loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const app = "https://www.dynastygeneral.app";

  // 1-3. The link, the proxy hop, the cookie read.
  const { emailReaderToken, readEmailReader, EMAIL_READER_COOKIE } = await import("../src/lib/auth/home-preview");
  const { tagEmailLinks } = await import("../src/lib/email/link-source");
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../src/proxy");
  const userId = "00000000-0000-4000-8000-000000000001";
  const token = emailReaderToken(userId, snap.user.username, Date.now());
  if (!token) throw new Error("no reader token (EMAIL_UNSUBSCRIBE_SECRET unset)");
  const html = tagEmailLinks(`<a href="${app}/home">Open your home</a>`, app, "email_welcome", { html: true, reader: token });
  const href = /href="([^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, "&");
  if (!href) throw new Error("tagEmailLinks returned no link");
  const res = await proxy(new NextRequest(href));
  const cookie = res.cookies.get(EMAIL_READER_COOKIE);
  const reader = readEmailReader(cookie?.value, Date.now());
  console.log(`email link: ${href.replace(/r=[^&]+/, "r=<token>")}`);
  console.log(`proxy: ${res.status} -> ${res.headers.get("location")} cookie=${cookie ? `${cookie.name} httpOnly=${cookie.httpOnly} maxAge=${cookie.maxAge}` : "none"}`);
  if (!reader) throw new Error("the proxy's cookie did not read back as a reader");
  console.log(`reader: ${reader.username} (account ${reader.userId === userId ? "matches" : "MISMATCH"})`);

  // 4. The /home preview for that username.
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const { attachFirstMove, teamTile } = await import("../src/lib/decisions/character");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: reader.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render-reader", now, withCharacter: true });
  const brief = composeWeeklyBrief({
    ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
    sleeperUsername: snap.user.username,
    tier: "free", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
    appUrl: app, unsubscribeUrl: `${app}/u`, mailingAddress: "1 Sample Street, Chicago, IL (sample render)",
    sendDate: now, preview: true,
  });
  const teams = leagues.flatMap((l) => {
    const t = l.character ? teamTile(l.leagueId, l.leagueName, l.character) : null;
    return t ? [attachFirstMove(t, { lineupMove: null, items: brief.items })] : [];
  }).sort((a, b) => b.order - a.order);
  const hrefs = {
    offer: (t: { league_id: string | null }) => `/leagues/${t.league_id}/trade`,
    coach: (t: { league_id: string | null }) => `/leagues/${t.league_id}/coach`,
    lineup: (id: string) => `/lineup/${id}`,
    league: (id: string) => `/leagues/${id}`,
    item: (i: { id: string }) => `/home?item=${encodeURIComponent(i.id)}`,
    allLeagues: null, // as /home passes on the preview
  };
  const banner = `<div class="border-b border-accent/30 bg-accent/10"><div class="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-3 text-sm"><p class="text-foreground">Preview built from ${reader.username}&apos;s public Sleeper leagues. Sign in to keep it, open Coach and draft offers.</p><a href="/login?next=%2Fhome" class="font-semibold text-accent underline">Sign in</a></div></div>`;
  const body = renderToStaticMarkup(<DecisionHome digest={brief.digest} items={brief.items} focusId={null} hrefs={hrefs} teams={teams} />);
  // Every link on the preview must open signed out: only Sign in and Coach may
  // lead to an account wall (design-qa, #996).
  const walls = [...body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => h === "/leagues" || h.startsWith("/login"));
  if (walls.length) throw new Error(`preview links that hit sign-in: ${walls.join(", ")}`);
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "reader_landing.html"),
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>reader landing</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="flex-1 bg-background">${banner}<div class="mx-auto max-w-3xl p-4">${body}</div></main></body></html>`,
  );
  console.log(`wrote ${join(outDir, "reader_landing.html")}: ${leagues.length} leagues, ${brief.items.length} items, ${teams.length} team tiles`);
}
main().catch((e) => { console.error(e); process.exit(1); });
