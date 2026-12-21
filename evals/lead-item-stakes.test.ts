/**
 * #977 (council run 5, Sun Dec 20, week 15): the brief subject read "2 claims
 * worth making: add Jam Miller in Dynasty Disasters" (0-14, consolation) and
 * /home led with "If Douglas is ruled out Mon 5:45 PM CT, nobody on your
 * bench in Dynasty Disasters fits ... nothing to add", while Imaginary
 * Football and 777. played round-1 playoff games.
 *
 * One lead ranking (src/lib/decisions/lead-stakes.ts) now orders the brief
 * subject and the /home headline: the bigger game first, a move before a
 * hold before a contingency with no move. Real-league snapshot: the pinned
 * Sat Dec 19 capture (OR39_PIN), the one council run 5 read.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lead-item-stakes.test.ts
 */
import { readFileSync } from "node:fs";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { LIVE_PLAYOFF_TIER, playoffGameLeads, rankLead, stakesTier } from "../src/lib/decisions/lead-stakes";
import { classifyLint } from "../src/lib/email/lint-policy";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

console.log("The ranking (lead-stakes.ts)");
check("title game > live playoff game > consolation > none", stakesTier({ kind: "alive", final: true }) > stakesTier({ kind: "alive" }) && stakesTier({ kind: "alive" }) > stakesTier({ kind: "consolation" }) && stakesTier({ kind: "consolation" }) > stakesTier(null));
check("a consolation game the stakes object (#846) marks as no stakes ranks with none", stakesTier({ kind: "consolation", consolationStakes: false }) === 0);
check("bye, out and champion have no game this week", ["bye", "eliminated", "champion", "unknown"].every((k) => stakesTier({ kind: k as "bye" }) === 0));
{
  const xs = [
    { id: "contingency-alive", tier: 2, form: "contingency" as const },
    { id: "move-consolation", tier: 1, form: "move" as const },
    { id: "hold-alive", tier: 2, form: "hold" as const },
    { id: "move-alive-late", tier: 2, form: "move" as const },
    { id: "move-alive-later", tier: 2, form: "move" as const },
  ];
  const order = rankLead(xs, (x) => ({ tier: x.tier, form: x.form })).map((x) => x.id);
  check("inside a tier: move, then hold, then contingency; ties keep the surface's order", order.join(",") === "move-alive-late,move-alive-later,hold-alive,contingency-alive,move-consolation", order);
}
check("a consolation move never leads over a live playoff game", playoffGameLeads({ tier: 1, form: "move" }, [1, LIVE_PLAYOFF_TIER, 0]));
check("a contingency in the live game itself still yields to the game", playoffGameLeads({ tier: 2, form: "contingency" }, [2]));
check("a move in the live game leads", !playoffGameLeads({ tier: 2, form: "move" }, [2, 1]));
check("regular season: nothing changes", !playoffGameLeads({ tier: 0, form: "contingency" }, [0, 0]));

console.log("\nOne function, two readers");
for (const f of ["src/lib/email/game-day/panel.ts", "src/lib/email/trade-desk/render.ts", "src/lib/email/game-day/lineup.ts"]) {
  check(`${f} ranks through lead-stakes.ts`, /from "@\/lib\/decisions\/lead-stakes"/.test(readFileSync(f, "utf8")));
}

async function realLeague() {
  const ow = console.warn;
  const oe = console.error;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadOr39Snapshot();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { subjectLeadStakesFinding } = await import("../src/lib/email/trade-desk/lint");
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "lead-item-stakes", now, lastCalls: [] });
  const brief = (only?: string[]) =>
    composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username, tier: "free",
      leagues: only ? leagues.filter((l) => only.some((n) => l.leagueName.startsWith(n))) : leagues,
      resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1",
      mailingAddress: "1 Sample Street, Chicago, IL (sample render)", sendDate: now, preview: true,
    });

  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  // Sun Dec 20, 7:17 PM CT: council run 5's clock, after the Sunday games, Douglas's Monday game still ahead.
  const evening = new Date("2026-12-21T01:17:00Z");
  const res = await loadLineupPanel({ username: snap.user.username, season: ns.season, week: ns.week, now: evening, logTag: "lead-item-stakes" });
  const { buildLineupDesk, panelHeadline, liveLeagues } = await import("../src/lib/email/game-day/panel");
  console.warn = ow;
  console.error = oe;

  console.log("\nReal-league snapshot (Dec 19 capture, izzydabomb, 8 leagues): the brief subject");
  const b = brief();
  const live = leagues.filter((l) => l.playoff?.status.kind === "alive").map((l) => l.leagueName.trim());
  check("the capture has live playoff games (Imaginary Football, 777.)", live.includes("Imaginary Football") && live.includes("777."), live);
  check("the subject names a league with a live playoff game", live.some((n) => b.subject.includes(n)), b.subject);
  check("the subject does not lead with Dynasty Disasters (0-14, consolation)", !b.subject.includes("Dynasty Disasters"), b.subject);
  check("the consolation league still gets its claim in the body", /Add Jam Miller, drop /.test(b.text));
  check("the subject still counts the claims below", /2 claims worth making/.test(b.subject), b.subject);
  check("no lead-stakes lint finding, and the lint stays clean", !b.lint.some((x) => x.startsWith("[brief:lead-stakes]")) && classifyLint(b.lint).block.length === 0, b.lint);
  check("lint detection: a subject naming only the consolation league is flagged", (subjectLeadStakesFinding({ leagues }, "2 claims worth making: add Jam Miller in Dynasty Disasters") ?? "").startsWith("[brief:lead-stakes]"));
  check("the detection is a WARN, so a flagged subject still sends", classifyLint(["[brief:lead-stakes] x"]).warn.length === 1);

  console.log("\nOne-league readers");
  const dd = brief(["Dynasty Disasters"]);
  check("Dynasty Disasters alone: the claim leads (no live game to outrank it)", /add Jam Miller in Dynasty Disasters/.test(dd.subject), dd.subject);
  const imf = brief(["Imaginary Football"]);
  check("Imaginary Football alone: the subject names its playoff game", /Imaginary Football/.test(imf.subject) && /playoffs/i.test(imf.subject), imf.subject);

  console.log("\n/home headline (lineup desk), Sun Dec 20 7:17 PM CT");
  if ("error" in res) throw new Error(`lineup panel: ${res.error}`);
  const panel = res.panel;
  const h = buildLineupDesk(panel)?.headline ?? "";
  check("the /home desk headline is the lineup panel headline", h === panelHeadline(panel), { h, p: panelHeadline(panel) });
  const liveHome = liveLeagues(panel.leagues).map((l) => l.leagueName.trim());
  check("the lineup desk sees the live playoff leagues", liveHome.includes("Imaginary Football") && liveHome.includes("777."), liveHome);
  check("the headline names a live playoff league", liveHome.some((n) => h.includes(n)), h);
  check("the no-move contingency in Dynasty Disasters does not lead", !h.includes("Dynasty Disasters") && !/nothing to add/.test(h), h);
  check("brief subject and /home headline name the same live league", ["Imaginary Football", "777."].some((n) => h.includes(n) && b.subject.includes(n)), { h, s: b.subject });
}

realLeague()
  .catch((e) => { failed++; console.log(`  FAIL real-league run threw: ${e instanceof Error ? e.stack : e}`); })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
