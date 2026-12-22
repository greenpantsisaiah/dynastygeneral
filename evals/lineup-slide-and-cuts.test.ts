/**
 * Two lineup-card faults a customer seat found in production on Dec 22 2026:
 *
 *  - #1041, The Final Countdown (12-2, a title semifinal): "If Bijan Robinson is ruled out, start DJ Herman" at
 *    0.7 points a game, with Rashee Rice on the bench and two backs in FLEX. The fallback only looked at bench
 *    players who fit the hurt starter's own slot, never at sliding a FLEX starter over.
 *  - #1042, 12 Man. (lincolnenglish): "start Rice over TeSlaa" beside "the lowest-value player you can cut, Rashee
 *    Rice". The cut list was read off the lineup as set, not the lineup after the card's own moves.
 *
 * Real data: the pinned week 14 capture (Sat Dec 12 2026), then every manager in every league on it, so the checks do
 * not move with the weekly refresh. Injury tags are set on the capture where a case needs one.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-slide-and-cuts.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  if (!ok || !name.startsWith("each ")) console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const SAT = new Date("2026-12-12T16:00:00Z");
const FLEXES = new Set(["FLEX", "SUPER_FLEX", "REC_FLEX", "WRRB_FLEX"]);

async function main() {
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const P = await import("../src/lib/email/game-day/panel");
  const { SLOT_ELIGIBLE, SWAP_GAP_PTS } = await import("../src/lib/email/game-day/lineup");
  const base = loadRegularSeasonSnapshot();
  const ns = base.nfl_state as { season: string; week: number };
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);

  const read = async (league: string, username: string, tags: Record<string, string | null> = {}) => {
    const entry = base.leagues.find((l) => String(l.league.name).trim() === league)!;
    const u = (entry.users as Array<{ user_id: string; display_name: string }>).find((x) => x.display_name === username)!;
    const snap = { ...base, user: { user_id: u.user_id, username, display_name: username }, leagues: [entry] } as unknown as RealLeagueSnapshot;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    const quiet = { error: console.error, warn: console.warn };
    console.error = () => {};
    console.warn = () => {};
    // The players file is read once per process, so a tag is set on the cached rows and put back after the read.
    const undo: Array<() => void> = [];
    try {
      const all = base.players as Record<string, { full_name?: string }>;
      for (const [name, tag] of Object.entries(tags)) {
        const id = Object.keys(all).find((k) => all[k].full_name === name);
        const p = id ? (await resolvePlayers([id])).get(id) : undefined;
        if (!p) throw new Error(`${name} is not in the pinned capture`);
        const was = p.injury_status;
        p.injury_status = tag;
        undo.push(() => { p.injury_status = was; });
      }
      const res = await loadLineupPanel({ username, season: ns.season, week: ns.week, now: SAT, schedule, claimAdds: new Map(), logTag: "slide-cuts" });
      if ("error" in res) throw new Error(res.error);
      return { panel: res.panel, userNames: res.userNames, l: res.panel.leagues[0] };
    } finally {
      undo.forEach((f) => f());
      Object.assign(console, quiet);
      restore();
    }
  };
  type League = Awaited<ReturnType<typeof read>>["l"];
  const emailOf = (r: Awaited<ReturnType<typeof read>>, username: string) =>
    composeGameDayEmail({ ownerName: username, panel: r.panel, appUrl: "https://dynastygeneral.app", username, userNames: r.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: SAT, preview: true }) as { text: string; html: string };

  console.log("#1041: The Final Countdown, Bijan Robinson Questionable");
  {
    const r = await read("The Final Countdown", "izzydabomb", { "Bijan Robinson": "Questionable", "Justice Hill": "Questionable" });
    const f = r.l.fixes.find((x) => x.starter?.name === "Bijan Robinson");
    const bench = (n: string) => r.l.benchAtSend?.find((b) => b.name === n);
    check("the case is real: the only healthy back on the bench is Gregory Desrosiers Jr., under 1 point expected", (bench("Gregory Desrosiers Jr.")?.exp ?? 99) < 1 && !bench("Justice Hill")?.playable, bench("Gregory Desrosiers Jr.")?.exp);
    check("the fallback is not him", !!f?.replacement && f.replacement.name !== "Gregory Desrosiers Jr.", f?.replacement?.name);
    check("a FLEX starter slides to RB and a bench receiver takes his spot", !!f?.slide && FLEXES.has(f.slide.from) && f.slide.player.pos === "RB" && f.replacement?.pos === "WR", f?.slide && `${f.slide.player.name} from ${f.slide.from}, ${f.replacement?.name} in`);
    check("everyone in the slide is still unlocked when the inactives come out", !!f?.slide && [f.replacement!, f.slide.player].every((p) => p.kickoff!.at.getTime() >= f.inactives!.at.getTime()));
    const words = `start ${f?.replacement?.name} at FLEX and move ${f?.slide?.player.name} to RB`;
    const row = P.rowLine(r.l);
    const email = emailOf(r, "izzydabomb");
    const flat = (t: string) => t.replace(/\s+/g, " ");
    check("the league page and /home row name both steps", row.includes(words), row);
    check("the Game Day email names both steps, HTML and text", flat(email.html).includes(words) && flat(email.text).includes(words));
    check("Coach's lineup call names both steps", JSON.stringify(coachLineupCall(r.l, ns.week)).includes(words));
    check("a slide never says Sleeper's auto-sub can make it", !flat(email.text).includes(`${words} (auto-subs`));
  }

  console.log("#1041: a starter already ruled out");
  {
    const r = await read("The Final Countdown", "izzydabomb", { "Bijan Robinson": "Out", "Justice Hill": "Questionable" });
    const f = r.l.fixes.find((x) => x.starter?.name === "Bijan Robinson");
    check("the hole is filled by a slide, by the earliest of the three kickoffs", !!f?.slide && f.lock?.getTime() === Math.min(...[f.starter!, f.replacement!, f.slide.player].map((p) => p.kickoff!.at.getTime())), P.firstLineupMove(r.l) ?? "no move");
    check("the move names both steps", P.lineupMoves(r.l).some((m) => m.startsWith(`start ${f?.replacement?.name} at FLEX and move ${f?.slide?.player.name} to RB for Bijan Robinson by `)), P.lineupMoves(r.l));
  }

  console.log("#1042: 12 Man., lincolnenglish");
  {
    const r = await read("12 Man.", "lincolnenglish");
    const price = r.l.fixes.find((x) => x.starter?.name === "Jadarian Price");
    const starts = r.l.swaps.map((s) => s.bench.name);
    const sits = r.l.swaps.map((s) => s.starter.name);
    check("the card still starts Rice, Odunze and Nabers", ["Rashee Rice", "Rome Odunze", "Malik Nabers"].every((n) => starts.includes(n)), starts);
    check("Price's spot goes to a free agent, and the cut is a player the card benches", !!price?.freeAgent?.drop && sits.includes(price.freeAgent.drop.name), price?.freeAgent ? `${price.freeAgent.name}, dropping ${price.freeAgent.drop?.name}` : "no add");
  }
  {
    // The sentence itself: a full roster with nobody worth cutting.
    const c = { starter: "A Back", pos: "RB", replacement: null, faNone: { pos: "RB", full: { name: "B Back", points: 5, addValue: 3.2, cheapest: { name: "C End", value: 4.5 } } }, league: "L", inLeague: "L", by: "Sun 10:30 AM", at: 0 };
    const s = P.ifOutSentence([c]);
    check("the full-roster 'if ruled out' line parses (no stray 'either')", !/values either/.test(s) && s.includes("by the engine's trade values, so there is nothing to add"), s);
    check("'either' stays where it answers the bench clause", /has a role either, so there is nothing to add/.test(P.ifOutSentence([{ ...c, faNone: { pos: "RB" } }])));
  }

  console.log("Every manager in every league");
  let named = 0;
  let slides = 0;
  const cutsOf = (l: League) => [
    ...l.fixes.flatMap((f) => [f.freeAgent?.drop?.name, f.faPassed?.cheapest?.name, f.faNone?.full?.cheapest?.name]),
    ...(l.fullHolds ?? []).map((h) => h.pass.cheapest?.name),
  ].filter((n): n is string => !!n);
  for (const entry of base.leagues) {
    const league = String(entry.league.name).trim();
    for (const roster of entry.rosters as Array<{ owner_id: string | null }>) {
      const u = (entry.users as Array<{ user_id: string; display_name: string }>).find((x) => x.user_id === roster.owner_id);
      if (!u) continue;
      const { l } = await read(league, u.display_name);
      if (!l) continue;
      const who = `${league} ${u.display_name}`;
      const plays = new Set(P.playingThisWeek(l));
      const nameOf = new Map([...(l.startersAtSend ?? []), ...(l.benchAtSend ?? [])].map((p) => [p.name, p.id]));
      for (const n of cutsOf(l)) {
        named++;
        check(`each cut: ${who} never names ${n} as a cut while the card plays him`, !plays.has(nameOf.get(n) ?? ""), P.rowLine(l));
      }
      const usedIds = new Set([...l.fixes.flatMap((f) => [f.replacement?.id, f.slide?.player.id]), ...l.swaps.flatMap((s) => [s.bench.id])]);
      for (const f of l.fixes) {
        if (f.slide) {
          slides++;
          check(`each slide: ${who} ${f.slide.player.name} fits ${f.slot} and ${f.replacement?.name} fits ${f.slide.from}`, SLOT_ELIGIBLE[f.slot].includes(f.slide.player.pos!) && SLOT_ELIGIBLE[f.slide.from].includes(f.replacement!.pos!));
          check(`each slide: ${who} ${f.replacement?.name} is projected to play this week`, !l.projected || (f.replacement?.proj ?? 0) > 0);
          check(`each slide: ${who} sits nobody it also moves`, !l.swaps.some((s) => s.starter.id === f.slide!.player.id));
        }
        // No bench player left over who beats a printed game-time fallback by the swap gap through one slide.
        if (f.kind !== "game_time" || f.startFallback || !f.replacement || !f.inactives) continue;
        const kickOf = (id: string) => (id ? schedule.byTeam.get(String((base.players as Record<string, { team?: string }>)[id]?.team))?.at.getTime() ?? 0 : 0);
        const at = f.inactives.at.getTime();
        // The engine's own number: expected points, or the shrunk rate for a player Sleeper does not project.
        const fb = l.benchAtSend?.find((b) => b.id === f.replacement!.id);
        const expOf = fb?.exp ?? fb?.rate ?? 0;
        for (const s of l.startersAtSend ?? []) {
          if (!s.id || s.injury || s.offRoster || usedIds.has(s.id) || l.swaps.some((x) => x.starter.id === s.id) || kickOf(s.id) < at) continue;
          const sp = base.players[s.id] as { position?: string };
          if (!SLOT_ELIGIBLE[f.slot]?.includes(sp.position as never)) continue;
          const better = (l.benchAtSend ?? []).find((b) => b.playable && !usedIds.has(b.id) && b.pos && SLOT_ELIGIBLE[s.slot]?.includes(b.pos) && kickOf(b.id) >= at && (b.exp ?? 0) - Math.max(0, expOf) >= SWAP_GAP_PTS);
          check(`each fallback: ${who} ${f.starter!.name}'s fallback ${f.replacement.name} is not beaten by a slide`, !better, better && `${better.name} at ${s.slot}, ${s.name} to ${f.slot}`);
        }
      }
    }
  }
  check("the sweep saw cuts and slides", named >= 3 && slides >= 1, { named, slides });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
