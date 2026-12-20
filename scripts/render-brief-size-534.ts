// Renders the builds card of the brief at size-fallback steps 4 and 5 (390 and 1280) for #534.
import fs from "node:fs";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  process.env.EMAIL_UNSUBSCRIBE_SECRET ||= "render-secret";
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { renderDeskHtml } = await import("../src/lib/email/trade-desk/render");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { mapToken } = await import("../src/lib/strategy/build/map-image");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render", now });
  restore();
  const model = buildTradeDeskModel({ ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", resultsWeek, leagues, seasonStartDate: ns.season_start_date, now });
  const r = { model, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "1 Sample Street", sendDate: now, season: ns.season };
  const token = mapToken(model.builds!.map!)!;
  const out: Record<string, string> = {};
  for (const [name, compact, t] of [["step4", 4, null], ["step5", 5, token]] as const) {
    const html = renderDeskHtml({ ...r, compact, mapToken: t });
    const k = html.indexOf("See the map");
    const start = html.lastIndexOf("<table", html.lastIndexOf("letter-spacing:.14em", k));
    const end = html.indexOf("</table>", k) + 8;
    out[name] = `<html><body style="margin:0;background:#f4f4f4;font-family:Arial">${html.slice(start, end)}</body></html>`;
  }
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const [name, html] of Object.entries(out)) for (const w of [390, 1280]) {
    const pg = await b.newPage({ viewport: { width: w, height: 600 } });
    await pg.setContent(html);
    await pg.screenshot({ path: `docs/team/screens/brief-size-534/${name}-${w}.png`, fullPage: true });
    await pg.close();
  }
  await b.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
