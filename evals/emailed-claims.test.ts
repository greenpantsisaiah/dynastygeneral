/**
 * The email's "Worth claiming" cards on /home (Isaiah, 2026-12-01: the email
 * named Dulcich and Shedeur Sanders, /home later named Sam Roush and Anthony
 * Richardson Sr.). Reads the pinned Dec 19 capture: the case needs a week with
 * claims, and a fresh capture can have none (#1009).
 *
 *   npx tsx --tsconfig tsconfig.json evals/emailed-claims.test.ts
 *
 * Builds the brief at capture time, saves its rows the way the cron does,
 * then rebuilds /home's model with a different live claim set: /home must
 * show the emailed claims (headline and cards), drop one once its add is
 * rostered, and fall back to the live claims after the next brief.
 */

import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const origLog = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { buildDecisionItems } = await import("../src/lib/decisions/items");
  const { briefItemRows } = await import("../src/lib/decisions/emailed-calls");
  const { emailedClaimsFromRows, pinEmailedClaims, withLiveDrop } = await import("../src/lib/decisions/emailed-claims");
  const { claimDrop, claimAsk, holdAsk } = await import("../src/lib/email/trade-desk/render");
  const { nextBriefSend } = await import("../src/lib/email/brief-schedule");
  type ClaimItem = import("../src/lib/decisions/items").ClaimItem;

  const username = "izzydabomb";
  const snap = loadOr39Snapshot();
  installSnapshotFetch(snap);
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  console.log = () => {};
  const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  console.log = origLog;
  const owner = briefOwnerName(snap.user.display_name, snap.user.username);
  const brief = composeWeeklyBrief({
    ownerName: owner, sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week,
    seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
    unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
  });
  const emailedClaimItems = brief.items.filter((i): i is ClaimItem => i.kind === "claim");
  console.log("\n1. The brief's claims are items, saved with a deadline");
  check("the fixture brief names at least one claim", emailedClaimItems.length > 0, String(emailedClaimItems.length));
  for (const c of emailedClaimItems) check(`email prints claim "${c.title}"`, brief.html.includes(c.title.replace(/'/g, "&#39;")) || brief.text.includes(c.title));
  const rows = briefItemRows({ userId: "u", items: brief.items, templateVersion: "eval", sendMode: "preview", sentAt: now });
  const claimRows = rows.filter((r) => (r.item as { decision_kind?: string }).decision_kind === "claim");
  check("one saved row per claim", claimRows.length === emailedClaimItems.length);
  check("a claim row lives until the next brief send", claimRows.every((r) => r.deadline === nextBriefSend(now).toISOString()));

  console.log("\n2. /home shows the emailed claims, not a later live rebuild");
  const emailed = emailedClaimsFromRows(claimRows.map((r) => ({ item: r.item, sent_at: r.sent_at })));
  check("rows read back as the emailed claims", !!emailed && emailed.claims.length === emailedClaimItems.length);
  // A later live rebuild that picked a different add in every league.
  const drifted = leagues.map((l) => ({ ...l, waivers: (l.waivers ?? []).map((w) => ({ ...w, add: { ...w.add, id: `${w.add.id}-later`, name: `${w.add.name} Later` } })) }));
  const live = buildTradeDeskModel({ ownerName: owner, tier: "pro", resultsWeek, leagues: drifted, seasonStartDate: ns.season_start_date, now });
  const pinned = pinEmailedClaims({ model: live, emailed });
  const home = buildDecisionItems({ model: pinned, season: ns.season });
  const everyClaim = home.items.filter((i): i is ClaimItem => i.kind === "claim");
  const homeClaims = everyClaim.filter((c) => c.delivery.emailed);
  // The leagues the email's cap left out show their own claim, after the emailed ones (#989).
  const appOnly = everyClaim.filter((c) => !c.delivery.emailed);
  check("app-only claims come last, one per league the email named no claim in", everyClaim.slice(homeClaims.length).every((c) => appOnly.includes(c)) && appOnly.every((c) => !emailedClaimItems.some((e) => e.league_id === c.league_id)), appOnly.map((c) => c.title).join(" | "));
  check("/home claim titles equal the email's", JSON.stringify(homeClaims.map((c) => c.title)) === JSON.stringify(emailedClaimItems.map((c) => c.title)), homeClaims.map((c) => c.title).join(" | "));
  check("/home claim ids equal the email's (email links land)", homeClaims.every((c, i) => c.id === emailedClaimItems[i].id));
  check("/home headline names no live-only add", !/ Later\b/.test(home.digest.headline) && !/ Later\b/.test(home.digest.subline ?? ""), home.digest.headline);

  console.log("\n3. A claim someone already made drops off");
  const first = emailed!.claims[0];
  const taken = live.leagues.map((l) => (l.leagueId === first.leagueId ? { ...l, rosteredIds: [...(l.rosteredIds ?? []), first.add.id] } : l));
  const afterTaken = pinEmailedClaims({ model: { ...live, leagues: taken }, emailed });
  check("the rostered add is gone", !(afterTaken.claims ?? []).some((c) => c.add.id === first.add.id));
  check("no live claim fills its place until the next brief", !(afterTaken.claims ?? []).some((c) => c.leagueId === first.leagueId && c.add.id.endsWith("-later")));
  if (first.drop) {
    const dropped = live.leagues.map((l) => (l.leagueId === first.leagueId ? { ...l, myPlayerIds: (l.myPlayerIds ?? []).filter((id) => id !== first.drop!.id) } : l));
    check("a claim whose drop already left the roster drops off", !(pinEmailedClaims({ model: { ...live, leagues: dropped }, emailed }).claims ?? []).some((c) => c.add.id === first.add.id));
  }

  console.log("\n5. The drop order changed after the brief (Isaiah, 2026-12-03): the add stays, the drop follows the engine");
  const withDrop = emailed!.claims.find((c) => !!c.drop && !(c.extraDrops ?? []).length);
  if (withDrop) {
    const other = { id: "zz-watson", name: "Deshaun Watson", value: 12.7 };
    const liveClaim = { ...withDrop, add: { ...withDrop.add, id: "zz-add" }, drop: other, dropWhy: "Deshaun Watson is healthy but scored in 1 of his last 4 weeks: he has lost his job.", dropVoices: null, dropAlt: null };
    const lg = { leagueId: withDrop.leagueId, myPlayerIds: [withDrop.drop!.id, other.id] } as unknown as Parameters<typeof withLiveDrop>[2];
    const moved = withLiveDrop(withDrop, [liveClaim], lg);
    check("the add is still the email's", moved.add.id === withDrop.add.id);
    check("the drop is the engine's", moved.drop?.id === other.id);
    check("the card says what the brief said", /^Updated since the brief, which said drop /.test(claimDrop(moved)) && claimDrop(moved).includes(withDrop.drop!.name), claimDrop(moved));
    check("the Coach prefill names the new drop, not 'the brief says'", claimAsk(moved).startsWith(`Add ${withDrop.add.name}, drop Deshaun Watson`), claimAsk(moved));
    check("same drop: the emailed claim is untouched", withLiveDrop(withDrop, [{ ...liveClaim, drop: withDrop.drop }], lg) === withDrop);
    check("a live drop no longer on the roster is ignored", withLiveDrop(withDrop, [liveClaim], { ...lg, myPlayerIds: [withDrop.drop!.id] } as typeof lg) === withDrop);
  } else check("fixture has a one-drop emailed claim", false);

  console.log("\n6. The engine withdrew an emailed stash (every drop projected to score): /home says so, no stale move");
  if (withDrop) {
    const hold = { leagueId: withDrop.leagueId, leagueName: withDrop.leagueName, position: withDrop.position, add: withDrop.add, keep: withDrop.drop ? { id: withDrop.drop.id, name: withDrop.drop.name } : null, line: `No claim in ${withDrop.leagueName.trim()}: keep ${withDrop.drop?.name}.` };
    const pinnedHold = pinEmailedClaims({ model: { ...live, claimHolds: [hold] }, emailed });
    check("the withdrawn claim is not shown as a move", !(pinnedHold.claims ?? []).some((c) => c.leagueId === withDrop.leagueId && c.add.id === withDrop.add.id));
    const ph = (pinnedHold.claimHolds ?? []).find((h) => h.leagueId === withDrop.leagueId);
    check("the updated hold's Coach prefill says what the brief said, not 'the brief says no claim'", !!ph && holdAsk(ph).startsWith(`The brief said add ${withDrop.add.name}`), ph ? holdAsk(ph) : "");
    check("the hold says what the brief said", (pinnedHold.claimHolds ?? []).some((h) => h.leagueId === withDrop.leagueId && (h.changedFrom ?? "").startsWith(`add ${withDrop.add.name}, drop ${withDrop.drop!.name}`)), JSON.stringify(pinnedHold.claimHolds));
    // Two emailed adds withdrawn by one merged hold: /home cites both, not the last one.
    const second = { ...withDrop, add: { ...withDrop.add, id: "zz-second", name: "Second Add" } };
    const merged = { ...hold, alsoAdds: [second.add] };
    const both = pinEmailedClaims({ model: { ...live, claimHolds: [merged] }, emailed: { ...emailed!, claims: [...emailed!.claims, second] } });
    const mh = (both.claimHolds ?? []).find((h) => h.leagueId === withDrop.leagueId);
    check("a merged hold cites every emailed add it replaces", !!mh && (mh.changedFrom ?? "").includes(`add ${withDrop.add.name}`) && (mh.changedFrom ?? "").includes("add Second Add"), mh?.changedFrom ?? "");
    check("neither withdrawn add is shown as a move", !(both.claims ?? []).some((c) => c.leagueId === withDrop.leagueId && [withDrop.add.id, "zz-second"].includes(c.add.id)));
  }

  console.log("\n4. No emailed claims: /home reads the live claims");
  const unpinned = pinEmailedClaims({ model: live, emailed: null }).claims ?? [];
  check("the live claims pass through first, untouched", (live.claims ?? []).every((c, i) => unpinned[i] === c));
  check("then every claim the email's cap would cut (#989)", unpinned.length === (live.claims ?? []).length + (live.appClaims ?? []).length && unpinned.length === live.leagues.flatMap((l) => l.waivers ?? []).length, String(unpinned.length));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
