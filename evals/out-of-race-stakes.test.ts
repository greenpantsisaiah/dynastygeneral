/**
 * Out-of-race stakes (issue #833 slice 3, owner rule OR38): one read of what
 * this week's game is worth to a team out of the title race, read by the
 * waiver claims, the lineup row, the plan card and Coach.
 *
 *   npx tsx --tsconfig tsconfig.json evals/out-of-race-stakes.test.ts
 *
 * Part 1 is the pure matrix: every draft rule x every stored goal for a
 * dynasty team out of the race, redraft, best ball and a team in the race.
 * Rule results are SYNTHETIC here (labelled): the draft-order-history fixture
 * is not on main yet (PR #848), so no committed league has a detected rule.
 * Part 2 replays the committed real-league snapshot (izzydabomb's eight
 * leagues) with the flag on: Europa, Finders Keepers and Dynasty Disasters
 * (out of the race, dynasty), The Final Countdown (in the race, unchanged),
 * 777. and Imaginary Football (redraft), Smells like jabroni spirit (best
 * ball). It checks the claims, the plan card, the lineup row and Coach print
 * one sentence, and that flag off is today's behavior.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadRegularSeasonSnapshot, REGULAR_SEASON_PIN } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { DraftOrderRuleResult } from "../src/lib/players/draft-order-rule";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

const RULES: Record<string, DraftOrderRuleResult | null> = {
  reverse_record: { rule: "reverse_record", basis: "detected", season: "2025" },
  playoff_finish: { rule: "playoff_finish", basis: "detected", season: "2025" },
  max_points: { rule: "max_points", basis: "detected", season: "2025" },
  toilet_winner: { rule: "toilet_bowl", basis: "detected", season: "2025", toilet_bowl_order: "winner_first" },
  toilet_loser: { rule: "toilet_bowl", basis: "detected", season: "2025", toilet_bowl_order: "loser_first" },
  unknown: { rule: "unknown", basis: "no_history" },
  tie: { rule: "reverse_record", basis: "detected_tie", season: "2025", tied_with: ["max_points"] },
  failed_load: null,
};
const GOALS = ["not_set", "finish_high", "doesnt_matter", "avoid_last", "finish_last"] as const;

async function main() {
  const origError = console.error;
  console.error = () => {};
  const { outOfRaceStakes, stakesText, weekCountsFromStatus } = await import("../src/lib/strategy/out-of-race/stakes");

  // Standings: 12 teams, ours (roster 1) 5-8 and level with one team, so a loss moves the 1st from 1.06 or 1.07 to 1.06.
  const rows = (mine: [number, number]) =>
    ([mine, [5, 8], [0, 13], [1, 12], [2, 11], [3, 10], [4, 9], [6, 7], [7, 6], [8, 5], [9, 4], [10, 3]] as Array<[number, number]>).map(([wins, losses], i) => ({ roster_id: i + 1, wins, losses, ties: 0 }));
  const base = { enabled: true, kind: "dynasty" as const, leagueName: "Europa", inRace: false, weekCounts: true, rosters: rows([5, 8]), myRosterId: 1, pick: { season: "2027", held: true }, tradesOpen: true, goal: "not_set" as const };
  const S = (rule: keyof typeof RULES, goal: (typeof GOALS)[number], extra: Partial<Parameters<typeof outOfRaceStakes>[0]> = {}) =>
    outOfRaceStakes({ ...base, rule: RULES[rule], goal, ...extra });

  console.log("\n1. Flag off is today's answer");
  {
    const off = outOfRaceStakes({ ...base, enabled: false, rule: RULES.reverse_record });
    check("flag off: inactive, no line, best lineup, this-week cuts, legacy flag passed through", !off.active && off.line === null && off.lineup === "best" && off.cutBasis === "this_week" && off.weekCounts === true && stakesText(off) === null);
    const offFalse = outOfRaceStakes({ ...base, enabled: false, weekCounts: false });
    check("flag off keeps the legacy this-week flag (false stays false)", offFalse.weekCounts === false);
    check("weekCountsFromStatus is the old rule: alive/unknown/no bracket count, bye/eliminated/consolation/champion do not", weekCountsFromStatus(null) && weekCountsFromStatus("alive") && weekCountsFromStatus("unknown") && !weekCountsFromStatus("bye") && !weekCountsFromStatus("eliminated") && !weekCountsFromStatus("consolation") && !weekCountsFromStatus("champion"));
  }

  console.log("\n2. Dynasty, out of the race: every rule x every goal (rule results are synthetic)");
  {
    const reverse = S("reverse_record", "not_set");
    check("reverse record, no goal: pick optimization, plainly", reverse.pickDirection === "loss_helps" && reverse.lineup === "sit_for_pick" && /^A loss moves your 2027 1st from 1\.\d\d( or 1\.\d\d)? to 1\.\d\d( or 1\.\d\d)? by current standings \(detected from your 2026 draft\)\.$/.test(reverse.line ?? ""), reverse.line ?? "");
    check("reverse record: the drop is judged on next season, and the card says why", reverse.cutBasis === "next_season" && /A loss helps your 2027 1st this week, so the drop is judged on next season\./.test(reverse.cutReason ?? ""), reverse.cutReason ?? "");
    check("playoff finish reads as reverse record for a team out of the bracket", S("playoff_finish", "not_set").pickDirection === "loss_helps");
    check("consolation loser picks first reads as a loss helping", S("toilet_loser", "not_set").pickDirection === "loss_helps");
    const pts = S("max_points", "not_set");
    check("max points: the lineup moves nothing, and the lever is trades", pts.pickDirection === "neutral" && pts.lineup === "no_change_needed" && /by max points/.test(pts.line ?? "") && /sell scorers for picks while trades are open/.test(pts.line ?? "") && !/sit|bench/i.test(pts.line ?? ""), pts.line ?? "");
    check("max points with trades closed says closed, never sell now", /which are closed until about Mon Jan 4/.test(S("max_points", "not_set", { tradesOpen: false, reopenLabel: "Mon Jan 4" }).line ?? "") && /closed/.test(S("max_points", "not_set", { tradesOpen: false, reopenLabel: "Mon Jan 4" }).line ?? ""));
    const win = S("toilet_winner", "not_set");
    check("consolation winner picks first: a win helps, best lineup", win.pickDirection === "win_helps" && win.lineup === "best" && win.cutBasis === "this_week", win.line ?? "");
    for (const r of ["unknown", "tie", "failed_load"] as const) {
      const u = S(r, "not_set");
      check(`${r}: no loss is recommended, the default lineup stands, the line says not confirmed`, u.stakes === "unknown" && u.lineup === "best" && /is not confirmed/.test(u.line ?? "") && !/\bA loss\b|sit |bench/i.test(u.line ?? ""), u.line ?? "");
    }
    // Goals.
    const fh = S("reverse_record", "finish_high");
    check("finish high overrides: best lineup, this week's points decide a cut", fh.lineup === "best" && fh.cutBasis === "this_week" && fh.stakes === "placement");
    check("finish high in a reverse-record league names the pick cost", /The cost: in this league a win moves your 2027 1st from 1\.\d\d( or 1\.\d\d)? to 1\.\d\d( or 1\.\d\d)? by current standings/.test(fh.costLine ?? ""), fh.costLine ?? "");
    const al = S("reverse_record", "avoid_last");
    check("do not finish last in a reverse-record league: best lineup, names the pick cost", al.lineup === "best" && al.cutBasis === "this_week" && /finishing last is what would help it/.test(al.costLine ?? ""), al.costLine ?? "");
    check("do not finish last when the rule is unknown: best lineup, no invented cost", S("unknown", "avoid_last").lineup === "best" && S("unknown", "avoid_last").costLine === null);
    const fl = S("reverse_record", "finish_last");
    check("finish last in a reverse-record league agrees with the pick", fl.lineup === "sit_for_pick" && /That matches your goal to finish last\./.test(fl.line ?? ""), fl.line ?? "");
    const flWin = S("toilet_winner", "finish_last");
    check("finish last against a winner-first rule: the goal wins and the pick cost is named", flWin.lineup === "sit_for_goal" && /would help your 2027 1st, and you chose to finish last/.test(flWin.costLine ?? ""), flWin.costLine ?? "");
    check("finish last with an unknown rule: the goal alone decides", S("unknown", "finish_last").lineup === "sit_for_goal");
    check("it does not matter reads as the default for the rule", S("reverse_record", "doesnt_matter").line === S("reverse_record", "not_set").line && S("reverse_record", "doesnt_matter").lineup === "sit_for_pick");
    // Slot facts.
    const top = S("reverse_record", "not_set", { rosters: rows([0, 13]) });
    check("already 1.01: a win is the only move and it costs a slot, so the loss protects the pick", top.lineup === "sit_for_pick" && /^A win moves your 2027 1st from 1\.01( or 1\.0\d)? to 1\.0\d( or 1\.0\d)?; a loss keeps it at 1\.01/.test(top.line ?? ""), top.line ?? "");
    const noPick = S("reverse_record", "not_set", { pick: { season: "2027", held: false } });
    check("a traded-away 1st moves no pick of theirs", noPick.pickDirection === "neutral" && /do not hold your 2027 1st/.test(noPick.line ?? ""));
    // Every cell has a line and no forbidden words.
    let cells = 0;
    let bad: string[] = [];
    for (const r of Object.keys(RULES)) for (const g of GOALS) {
      const x = S(r as keyof typeof RULES, g);
      cells++;
      const t = stakesText(x) ?? "";
      if (!x.line || /counts for nothing|nothing to play for|\u2014|!/.test(t) || /we /i.test(t)) bad.push(`${r}/${g}: ${t}`);
    }
    check(`all ${cells} rule x goal cells carry a line with no "counts for nothing", em dash, exclamation point or model "we"`, bad.length === 0, bad.join(" | "));
  }

  console.log("\n3. Redraft, best ball and the title race");
  {
    for (const kind of ["redraft", "best_ball"] as const) {
      const lines = GOALS.map((g) => outOfRaceStakes({ ...base, kind, goal: g, pick: null, rule: null }));
      check(`${kind}: no pick line, placement is the stake, best lineup unless the goal says so`, lines.every((x) => x.stakes === "placement" && x.pickDirection === "neutral" && !/1st|rookie/.test(x.line ?? "")) && lines[0].lineup === "best" && lines[1].lineup === "best" && lines[3].lineup === "best");
      check(`${kind}: only the finish-last goal asks to stop chasing wins`, lines[4].lineup === "sit_for_goal" && lines.slice(0, 4).every((x) => x.lineup === "best"));
      check(`${kind}: this week's points decide a cut`, lines.every((x) => x.cutBasis === "this_week" && x.cutReason === null));
    }
    const inRace = outOfRaceStakes({ ...base, inRace: true, rule: RULES.reverse_record, goal: "finish_last" });
    check("a team in the race: title stakes, no line, best lineup, this-week cuts, goal ignored", inRace.stakes === "title" && inRace.line === null && inRace.lineup === "best" && inRace.cutBasis === "this_week" && stakesText(inRace) === null);
  }

  console.log("\n4. Source: thisWeekCounts is gone, one yes/no no longer decides a consolation week");
  {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : []));
    const src = walk(join(__dirname, "..", "src"));
    const hits = src.filter((f) => /thisWeekCounts/.test(readFileSync(f, "utf8")));
    check("no file under src/ reads thisWeekCounts", hits.length === 0, hits.join(", "));
    const waivers = readFileSync(join(__dirname, "..", "src/lib/email/trade-desk/waivers.ts"), "utf8");
    check("waiverClaims reads the stakes object", /stakes\?: Pick<OutOfRaceStakes/.test(waivers) && /args\.stakes\?\.weekCounts === false/.test(waivers));
    const brief = readFileSync(join(__dirname, "..", "src/lib/email/build-brief.ts"), "utf8");
    check("the brief builds the stakes once, through outOfRaceStakes and weekCountsFromStatus", /outOfRaceStakes\(/.test(brief) && /weekCountsFromStatus\(/.test(brief));
    const prompt = readFileSync(join(__dirname, "..", "src/lib/coach/build-prompt.ts"), "utf8");
    check("Coach mirrors the stakes by name and the system prompt cites it", /out_of_race: coachStakes/.test(prompt) && /Out of the race: stakes/.test(prompt) && /outOfRaceStakes\(/.test(prompt));
    const flags = readFileSync(join(__dirname, "..", "src/lib/flags/registry.ts"), "utf8");
    check("the stakes ride the existing league_goal_control flag, default off", /league_goal_control:[\s\S]*?rollout: \[0\]/.test(flags));
  }

  console.log("\n5. Real-league snapshot (izzydabomb), flag on");
  const snap = loadRegularSeasonSnapshot();
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
  const restore = installSnapshotFetch(snap);
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
    const { planCardFor } = await import("../src/lib/email/trade-desk/plans");

    const now = new Date(snap.captured_at);
    const common = { username: REGULAR_SEASON_PIN.username, season: nfl.season, nflWeek: nfl.week, seasonType: nfl.season_type, logTag: "out-of-race-stakes", now, lastCalls: [] as never[] };
    const leagueIds = Object.fromEntries(snap.leagues.map((l) => [l.league.name.trim(), l.league.league_id]));
    const named = (name: string) => Object.entries(leagueIds).find(([n]) => n.startsWith(name))?.[0] ?? name;

    // Flag off equals no options at all, and leaves the legacy flag in place.
    const plain = await buildBriefLeagues(common);
    const off = await buildBriefLeagues({ ...common, stakes: { enabled: false } });
    const strip = (ls: typeof plain.leagues) => JSON.stringify(ls.map((l) => ({ ...l, stakes: undefined })));
    check("flag off: stakes {enabled:false} builds the same brief as no options", strip(plain.leagues) === strip(off.leagues));
    check("flag off: no league carries an active stakes line", plain.leagues.every((l) => !l.stakes?.active && !l.stakes?.line));

    // Flag on, each synthetic rule for the out-of-race dynasty teams.
    for (const ruleKey of ["reverse_record", "max_points", "toilet_winner", "unknown"] as const) {
      const on = await buildBriefLeagues({ ...common, stakes: { enabled: true, ruleOf: async () => RULES[ruleKey] } });
      for (const n of ["Europa", "Finders Keepers", "Dynasty Disasters"]) {
        const l = on.leagues.find((x) => x.leagueName.startsWith(n))!;
        const s = l.stakes!;
        check(`${ruleKey} / ${n}: out of the race, active, a stakes line that is never "nothing"`, s.active && !s.inRace && !!s.line && !/counts for nothing/.test(s.line), s.line ?? "(none)");
        const card = l.plan ? planCardFor(l, l.plan, null, null, false, { now }) : null;
        check(`${ruleKey} / ${n}: the plan card prints the stakes line, not "keep playing your best lineup"`, !!card && card.lineupNote === stakesText(s) && !/Tank does not mean losing on purpose/.test(card.lineupNote), card?.lineupNote ?? "(no plan)");
        if (s.cutBasis === "next_season") {
          const claim = l.waivers?.find((c) => c.drop);
          if (claim) check(`${ruleKey} / ${n}: a claim that costs a player names why the drop is judged on next season`, (claim.dropWhy ?? "").includes(s.cutReason ?? "?"), claim.dropWhy ?? "");
        }
      }
      const fc = on.leagues.find((x) => x.leagueName.startsWith("The Final Countdown"))!;
      check(`${ruleKey} / The Final Countdown (in the race): title stakes, no line, unchanged`, !!fc.stakes && fc.stakes.inRace && fc.stakes.line === null && fc.stakes.stakes === "title");
    }

    // Redraft and best ball: a placement line, never a pick.
    {
      const on = await buildBriefLeagues({ ...common, stakes: { enabled: true, ruleOf: async () => RULES.reverse_record } });
      for (const n of ["777.", "Imaginary Football", "Smells like jabroni spirit"]) {
        const l = on.leagues.find((x) => x.leagueName.startsWith(n));
        if (!l) { check(`${n} is in the snapshot`, false); continue; }
        const s = l.stakes!;
        check(`${named(n)}: no pick line (${s.inRace ? "in the race" : "out"}), no "counts for nothing"`, !/1st|rookie/.test(s.line ?? "") && !/counts for nothing/.test(s.line ?? ""), s.line ?? "(none)");
      }
      // Flag on does not change which claims fire in a league still in the race.
      const fcOn = on.leagues.find((x) => x.leagueName.startsWith("The Final Countdown"))!;
      const fcOff = plain.leagues.find((x) => x.leagueName.startsWith("The Final Countdown"))!;
      check("The Final Countdown: same claims and holds with the flag on", JSON.stringify(fcOn.waivers) === JSON.stringify(fcOff.waivers) && JSON.stringify(fcOn.waiverHolds) === JSON.stringify(fcOff.waiverHolds));
    }

    // The lineup row reads the same sentence (the page's loader runs the brief first, then the lineup).
    {
      const inputs = await loadWeekInputs({ username: common.username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, logTag: "out-of-race-stakes", now, stakes: { enabled: true, ruleOf: async () => RULES.reverse_record } });
      const dd = inputs.leagues.find((x) => x.leagueName.startsWith("Dynasty Disasters"))!;
      const all = [...(inputs.lineups?.rows ?? []), ...(inputs.lineups?.settledRows ?? [])];
      const outLeagues = inputs.leagues.filter((x) => x.stakes?.active && !x.stakes.inRace && x.kind !== "best_ball");
      check("Dynasty Disasters: the lineup desk carries the stakes", !!dd.stakes?.active);
      for (const l of outLeagues) {
        const row = all.find((r) => r.leagueId === l.leagueId);
        const line = stakesTextOf(l.stakes);
        if (!row || !line) continue;
        const optional = l.stakes!.lineup !== "best";
        check(`${l.leagueName.trim()}: the lineup row prints the stakes sentence (${l.stakes!.lineup})`, optional ? row.verdict === line : row.verdict.includes(line) || [...(`${line} ${row.verdict}`)].length > 260, row.verdict);
        check(`${l.leagueName.trim()}: a lineup that is not the lever is a "no change needed" row, never a Fix`, !optional || (row.verb === "Set" && !inputs.lineups!.rows.some((r) => r.leagueId === l.leagueId)));
      }
      check("at least one out-of-race league has a lineup row to compare", outLeagues.some((l) => all.some((r) => r.leagueId === l.leagueId)));
    }
  } finally {
    restore();
  }

  console.error = origError;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

function stakesTextOf(s: { active?: boolean; inRace?: boolean; line?: string | null; costLine?: string | null } | null | undefined): string | null {
  if (!s?.active || s.inRace || !s.line) return null;
  return s.costLine ? `${s.line} ${s.costLine}` : s.line;
}

main().catch((e) => {
  console.log("FAILED:", e instanceof Error ? e.stack : e);
  process.exit(1);
});
