/**
 * /home "Your teams" lines (src/lib/decisions/character.ts): posture only
 * in dynasty and keeper, redraft framed as this season only, the rival is
 * the other team with the best chance to win the league, games back counts
 * ties as half, the favorite case reads as the favorite, and copy carries
 * no em dash. Plus the shared rosterValueRank helper.
 * Run: npm run test:league-character
 */
import { titleRace, attachFirstMove, characterChip, characterLine, characterSentence, rivalLine, teamTile, type LeagueCharacter } from "../src/lib/decisions/character";
import { classifyRosterPosture, rosterValueRank } from "../src/lib/strategy/posture/detect";
import { postureSeason } from "../src/lib/strategy/posture/season";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

const dyn: LeagueCharacter = {
  kind: "dynasty",
  posture: { category: "rebuilder", headline: "Patient build: 9th of 12 in roster value, 3 future firsts through 2030. Title window opens 2028." },
  strongest: { position: "QB", rank: 5, total: 12 },
  weakest: { position: "RB", rank: 10, total: 12 },
  me: { wins: 7, losses: 4, ties: 0, title_pct: 0.01, playoff_pct: 0.7 },
  rival: { manager: "Willfredson", wins: 9, losses: 2, ties: 0, title_pct: 0.35 },
};
console.log("\n1. Character line");
check("dynasty: posture chip", characterChip(dyn) === "Patient build");
check("dynasty: posture headline then the fact sentence", characterLine(dyn) === "Title window opens 2028. QB is the strongest room at 5th of 12, thin at RB (10th of 12): a 7-4 playoff team, 2 games back of Willfredson.", characterLine(dyn) ?? "");
const red: LeagueCharacter = { ...dyn, kind: "redraft", posture: null, me: { ...dyn.me!, playoff_pct: 0.9 } };
check("redraft: no war year, facts only", characterLine(red) === "QB is the strongest room at 5th of 12, thin at RB (10th of 12): a 7-4 playoff team, 2 games back of Willfredson." && !characterLine(red)!.includes("War year"), characterLine(red) ?? "");
const yard: LeagueCharacter = {
  kind: "redraft", posture: null,
  strongest: { position: "WR", rank: 4, total: 10 }, weakest: { position: "QB", rank: 10, total: 10 },
  me: { wins: 7, losses: 4, ties: 0, title_pct: 0.25, playoff_pct: 0.9 },
  rival: { manager: "yardmaster9000", wins: 7, losses: 4, ties: 0, title_pct: 0.3 },
};
check("redraft tile: the Imaginary Football case reads as a characterization", teamTile("i", "Imaginary Football", yard)!.note === "WR is the strongest room at 4th of 10, weakest QB room in the league: a 7-4 title threat, neck and neck with yardmaster9000.", teamTile("i", "I", yard)!.note ?? "");
check("same record, odds 15 points apart: level on record, not neck and neck", characterSentence({ ...yard, me: { ...yard.me!, title_pct: 0.15 }, rival: { ...yard.rival!, title_pct: 0.4 } }) === "WR is the strongest room at 4th of 10, weakest QB room in the league: a 7-4 title threat, level on record with yardmaster9000 (15% vs 40% to win it all).", characterSentence({ ...yard, me: { ...yard.me!, title_pct: 0.15 }, rival: { ...yard.rival!, title_pct: 0.4 } }) ?? "");
check("favorite: names the closest chaser", characterSentence({ ...yard, me: { ...yard.me!, title_pct: 0.4 } }) === "WR is the strongest room at 4th of 10, weakest QB room in the league: the 7-4 title favorite, yardmaster9000 closest at 30%.");
check("first move: lineup move wins over a trade", attachFirstMove(teamTile("i", "I", yard)!, { lineupMove: "Start A over B by 12:00 PM CT.", items: [{ kind: "trade", league_id: "i", title: "Offer X to Y.", priority: 9 }] }).move === "Start A over B by 12:00 PM CT.");
check("first move: top trade for this league only", attachFirstMove(teamTile("i", "I", yard)!, { items: [{ kind: "trade", league_id: "other", title: "No.", priority: 99 }, { kind: "trade", league_id: "i", title: "Offer X to Y.", priority: 9 }, { kind: "league_call", league_id: "i", title: "Play to win this season.", priority: 999 }] }).move === "Offer X to Y.");
check("redraft: chip is the playoff odds", /^Playoffs \S+%$/.test(characterChip(red) ?? ""), characterChip(red) ?? "");

check("article: an 11-11, an 8-3, a 7-4", characterSentence({ ...yard, me: { ...yard.me!, wins: 11, losses: 11, title_pct: 0.01, playoff_pct: 0.3 } })!.includes("an 11-11 bubble team") && characterSentence({ ...yard, me: { ...yard.me!, wins: 8, losses: 3 } })!.includes("an 8-3 title threat") && characterSentence(yard)!.includes("a 7-4"));

console.log("\n2. Rival line");
check("behind: names rival, record, odds, games back", rivalLine(dyn) === "Top rival: Willfredson, 9-2, 35% to win the league. You are 2 games back at 7-4, <2% to win it.", rivalLine(dyn) ?? "");
const fav: LeagueCharacter = { ...dyn, me: { ...dyn.me!, title_pct: 0.4 } };
check("favorite: says so and names the next team", rivalLine(fav) === "You are the favorite to win the league at 40%. Next: Willfredson, 9-2, 35%.", rivalLine(fav) ?? "");
const tie: LeagueCharacter = { ...dyn, me: { ...dyn.me!, wins: 8, losses: 2, ties: 1 }, rival: { ...dyn.rival!, wins: 9, losses: 2 } };
check("a tie counts as half a game", rivalLine(tie)!.includes("0.5 games back at 8-2-1"), rivalLine(tie) ?? "");
check("no rival line without odds", rivalLine({ ...dyn, me: null }) === null);
for (const c of [dyn, red, fav, tie]) check("no em dash", !`${characterLine(c)} ${rivalLine(c)}`.includes("—"));

console.log("\n3. rosterValueRank");
const snap = { rosters: [
  { roster_id: 1, player_ids: ["a", "b"] },
  { roster_id: 2, player_ids: ["c"] },
  { roster_id: 3, player_ids: [] },
] } as unknown as LeagueSnapshot;
const v: Record<string, number> = { a: 10, b: 5, c: 30 };
check("ranks by summed value", rosterValueRank({ snap, rosterId: 1, valueOf: (id) => v[id] }) === 2);
check("top roster is 1", rosterValueRank({ snap, rosterId: 2, valueOf: (id) => v[id] }) === 1);
check("unknown roster is null", rosterValueRank({ snap, rosterId: 9, valueOf: (id) => v[id] }) === null);

const tile = teamTile("12m", "12 Man", dyn)!;
check("tile: posture chip, year headline, then facts", tile.chip === "Patient build" && tile.note!.startsWith("Title window opens 2028. QB is the strongest room"), tile.note ?? "");
check("tile: games back from records", tile.rival?.gamesBack === 2 && tile.rival?.favorite === false && tile.rival?.myRecord === "7-4");
check("tile: rooms carried as rank meters", tile.best?.rank === 5 && tile.thinnest?.rank === 10);
const bal = teamTile("b", "B", { ...dyn, posture: { category: "balanced", headline: "5th of 12 in roster value, 6th in future picks: mid-pack now and later." } })!;
check("tile: balanced drops the filler headline", bal.chip === "Middle" && !bal.note!.includes("mid-pack now and later") && bal.note!.startsWith("QB is the strongest room"), bal.note ?? "");
check("tile: redraft chip is the league kind", teamTile("r", "R", red)!.chip === "Redraft");

console.log("\n5. Title race ties (welcome4, 2026-11-29: \"you lead 15% to 15%\", \"the 6-5 title favorite\" at 15%)");
check("same printed odds are level", titleRace(0.152, 0.148) === "level" && titleRace(0.148, 0.152) === "level");
check("printed lead is a lead", titleRace(0.2, 0.15) === "lead" && titleRace(0.15, 0.2) === "trail");
for (const [my, their] of [[0.152, 0.148], [0.15, 0.15], [0.148, 0.152], [0.01, 0.012]] as const) {
  for (const gb of [-1, 0, 1]) {
    const c: LeagueCharacter = { ...red, me: { wins: 6, losses: 5, ties: 0, title_pct: my, playoff_pct: 0.99 }, rival: { manager: "Shhhh777", wins: 6 + gb, losses: 5 - gb, ties: 0, title_pct: their } };
    const s = characterSentence(c) ?? "";
    const l = rivalLine(c) ?? "";
    const t = teamTile("x", "X", c)!;
    check(`tie ${my}/${their} ${gb} GB: sentence never "favorite"`, !/favorite/.test(s) && /level|neck and neck/.test(s), s);
    check(`tie ${my}/${their} ${gb} GB: rival line level`, !/favorite/.test(l) && l.includes("level at"), l);
    check(`tie ${my}/${their} ${gb} GB: tile race level`, t.rival?.race === "level" && t.rival.favorite === false);
  }
}
// Same printed odds, same label, whichever side you are on (design-qa #249 F2).
// Reads every label shape the sentence can take, including "The 6-5 title favorite".
const label = (c: LeagueCharacter) => (characterSentence(c) ?? "").match(/(?:an?|the) \d+-\d+ (title favorite|title threat|playoff team|bubble team|long shot)/i)?.[1];
// Pairs that PRINT the same. 0.03 / 0.02 used to (both "5%"); since #356 a 2.0 to 2.5% chance prints
// "under 5%", so that pair is a printed lead and is checked as one below, not as a tie.
for (const [a, b, pa, pb] of [[0.152, 0.148, 0.99, 0.99], [0.11, 0.09, 0.6, 0.6], [0.03, 0.026, 0.51, 0.49], [0.03, 0.026, 0.152, 0.148], [0.024, 0.021, 0.51, 0.49], [0.015, 0.01, 0.152, 0.148]] as const) {
  const x: LeagueCharacter = { ...red, me: { wins: 6, losses: 5, ties: 0, title_pct: a, playoff_pct: pa }, rival: { manager: "R", wins: 6, losses: 5, ties: 0, title_pct: b } };
  const y: LeagueCharacter = { ...red, me: { wins: 6, losses: 5, ties: 0, title_pct: b, playoff_pct: pb }, rival: { manager: "R", wins: 6, losses: 5, ties: 0, title_pct: a } };
  check(`same printed odds (${a}/${b}, playoffs ${pa}/${pb}): same label both sides`, !!label(x) && label(x) === label(y), `${label(x)} vs ${label(y)}`);
}
// A printed lead is a lead: 5% against "under 5%".
{
  const lead: LeagueCharacter = { ...red, me: { wins: 6, losses: 5, ties: 0, title_pct: 0.03, playoff_pct: 0.51 }, rival: { manager: "R", wins: 6, losses: 5, ties: 0, title_pct: 0.02 } };
  check("5% against under 5% reads as a lead, never level", label(lead) === "title favorite" && !/level|neck and neck/.test(characterSentence(lead) ?? ""), characterSentence(lead) ?? "");
}
// Every sentence carries a label, at any odds (no undefined label on either side).
{
  let unlabeled = 0; let sample = "";
  for (let t = 0; t <= 0.6; t += 0.005) for (const r of [0, 0.01, 0.02, 0.03, 0.15, 0.4]) for (const pl of [0.01, 0.3, 0.6, 0.95]) {
    const c: LeagueCharacter = { ...red, me: { wins: 6, losses: 5, ties: 0, title_pct: t, playoff_pct: pl }, rival: { manager: "R", wins: 6, losses: 5, ties: 0, title_pct: r } };
    if (!label(c)) { unlabeled++; sample ||= characterSentence(c) ?? "(null)"; }
  }
  check("every team sentence carries a label at any odds", unlabeled === 0, `${unlabeled} unlabeled, e.g. ${sample}`);
}
check("777 case reads as a tie", characterSentence({ ...red, strongest: { position: "QB", rank: 1, total: 12 }, weakest: { position: "WR", rank: 9, total: 12 }, me: { wins: 6, losses: 5, ties: 0, title_pct: 0.152, playoff_pct: 0.99 }, rival: { manager: "Shhhh777", wins: 7, losses: 4, ties: 0, title_pct: 0.148 } }) === "Best QB room in the league, thin at WR (9th of 12): a 6-5 title threat, 1 game back of Shhhh777, level at 15% each to win it all.");

console.log("\n6. Season results outrank roster value (ad funnel audit 2026-12-04: a 9-3 title favorite wore \"Tank\")");
{
  // 12 teams; roster 1 (me) traded its 2027 and 2028 firsts and seconds to roster 2,
  // so it sits in the bottom third on future picks; value rank 11 of 12.
  const traded = ["2027", "2028"].flatMap((season) => [1, 2].map((round) => ({ season, round, original_owner: 1, current_owner: 2 })));
  const s12 = {
    season: "2026", format: "1qb", total_teams: 12,
    rosters: Array.from({ length: 12 }, (_, i) => ({ roster_id: i + 1, player_ids: [], is_me: i === 0 })),
    draft: { rounds: 4, traded_picks: traded },
  } as unknown as LeagueSnapshot;
  const base = { snap: s12, myRosterId: 1, myCurrentValueRank: 11, totalTeams: 12 };
  const noSeason = classifyRosterPosture(base);
  check("without season odds: bottom on both axes reads tank", noSeason.category === "tank", noSeason.category);
  const contending = classifyRosterPosture({ ...base, season: { title_pct: 0.3, teams: 12 } });
  check("title favorite (30% of 12): never tank, reads win-now", contending.category === "win_now", contending.category);
  check("win-now headline carries the facts, no 'no window'", !/no window/.test(contending.headline) && /title push/.test(contending.headline), contending.headline);
  check("signal names the season odds against the fair share", contending.signals.some((x) => x.includes("30% to win the league") && x.includes("8%")), contending.signals.join(" | "));
  const longShot = classifyRosterPosture({ ...base, season: { title_pct: 0.02, teams: 12 } });
  check("long shot keeps the multi-year read", longShot.category === "tank", longShot.category);
  // Fantasy playoffs: the simulator declines mid-bracket, so the bracket is the fact (design-qa on #412).
  for (const kind of ["alive", "bye", "champion"] as const) {
    const p = classifyRosterPosture({ ...base, season: { bracket: kind } });
    check(`playoffs, ${kind} in the bracket: never tank`, p.category === "win_now", p.category);
    check(`playoffs, ${kind}: the signal names the bracket`, p.signals.some((x) => /bracket|bye|champion/.test(x)), p.signals.join(" | "));
  }
  for (const kind of ["eliminated", "consolation"] as const) {
    const p = classifyRosterPosture({ ...base, season: { bracket: kind } });
    check(`playoffs, ${kind}: keeps the multi-year read`, p.category === "tank", p.category);
  }
  // A balanced roster in the title race: "balance both lenses" would tell a title favorite to hedge.
  const mid = classifyRosterPosture({ snap: { ...s12, draft: { rounds: 4, traded_picks: [] } } as unknown as LeagueSnapshot, myRosterId: 1, myCurrentValueRank: 5, totalTeams: 12, season: { title_pct: 0.25, teams: 12 } });
  check("balanced + contending: labeled for this season", mid.category === "win_now" || mid.category === "contender", mid.category);
  check("balanced + contending: no 'neither a contender' line", !mid.signals.some((x) => /neither a contender/.test(x)), `${mid.category}: ${mid.signals.join(" | ")}`);
  // design-qa #412 follow-up: no "but" when both ranks are weak.
  check("win-now headline: no 'but' when both ranks are weak", !/in roster value but/.test(mid.headline) || mid.category !== "win_now", mid.headline);
  const weak = classifyRosterPosture({ snap: { ...s12, draft: { rounds: 4, traded_picks: [] } } as unknown as LeagueSnapshot, myRosterId: 1, myCurrentValueRank: 9, totalTeams: 12, season: { title_pct: 0.3, teams: 12 } });
  check("season-driven win-now on weak ranks reads without 'but'", !/ but /.test(weak.headline), weak.headline);
  // #258: the other direction. A team out of the race this season is never
  // read as mid-pack or better NOW (Vic, 12 Man., 0-12 on purpose, read
  // "6th of 12 in roster value, 2nd in future picks: mid-pack now and later").
  // Roster 1 also holds roster 2's 2027 1st, so its picks rank 1st outright. With no trades all 12 are level (#1131).
  const midSnap = { ...s12, draft: { rounds: 4, traded_picks: [{ season: "2027", round: 1, original_owner: 2, current_owner: 1 }] } } as unknown as LeagueSnapshot;
  const banned = /(mid-pack|near the top) now/;
  for (const [label, rank] of [["mid-pack value", 6], ["top-3 value", 2], ["top-half value", 5]] as const) {
    const out = classifyRosterPosture({ snap: midSnap, myRosterId: 1, myCurrentValueRank: rank, totalTeams: 12, season: { title_pct: 0.001, teams: 12, playoff_pct: 0.004 } });
    const before = classifyRosterPosture({ snap: midSnap, myRosterId: 1, myCurrentValueRank: rank, totalTeams: 12 });
    // Middle with top-half picks reads Patient build once the season is
    // decided (Dec 16 customer seats: a 0-14 team holding the 1.01 read
    // "Middle ... no plan to be on or off"); every other plan keeps the
    // multi-year read and says the season is decided in its headline.
    const toBuild = before.category === "balanced" && (before.future_capital.league_rank ?? 99) <= 6;
    check(`out of the playoff race (${label}): never "${banned.source}"`, !banned.test(out.headline) && (toBuild || /out of the playoff race now/.test(out.headline)), out.headline);
    check(`out of the playoff race (${label}): the signal says the season is decided, with the printed odds`, out.signals.some((x) => /season is decided: under 2% to make the playoffs/.test(x)), out.signals.join(" | "));
    check(`out of the playoff race (${label}): ${toBuild ? "Middle with top-half picks reads Patient build, with the season as the reason" : "the plan (category) stays the multi-year read"}`, toBuild ? out.category === "rebuilder" && /^this season is decided \(under 2% to make the playoffs\) and you are \d+(st|nd|rd|th) in future picks, so the plan is next season$/.test(out.season_reason ?? "") : out.category === before.category, `${before.category} -> ${out.category} (${out.season_reason})`);
  }
  // Middle with bottom-half picks stays Middle when out of the race: a
  // top-half roster with thin picks has no case for a sell-off.
  {
    const thinPicks = s12;
    const before = classifyRosterPosture({ snap: thinPicks, myRosterId: 1, myCurrentValueRank: 5, totalTeams: 12 });
    const out = classifyRosterPosture({ snap: thinPicks, myRosterId: 1, myCurrentValueRank: 5, totalTeams: 12, season: { bracket: "eliminated" } });
    check("out of the race, Middle with bottom-half picks stays Middle", before.category === "balanced" && out.category === "balanced", `${before.category} (picks rank ${before.future_capital.league_rank}) -> ${out.category}`);
  }
  // Level with all 12 in picks: there is no top-half pick rank to build on, so the tie never makes it a Patient build (#1131).
  {
    const out = classifyRosterPosture({ snap: { ...s12, draft: { rounds: 4, traded_picks: [] } } as unknown as LeagueSnapshot, myRosterId: 1, myCurrentValueRank: 5, totalTeams: 12, season: { bracket: "eliminated" } });
    check("out of the race, Middle level in picks stays Middle and says so", out.category === "balanced" && /level with all 12 in future picks: out of the title race now, level in picks/.test(out.headline), `${out.category}: ${out.headline}`);
  }
  const bubble = classifyRosterPosture({ snap: midSnap, myRosterId: 1, myCurrentValueRank: 6, totalTeams: 12, season: { title_pct: 0.03, teams: 12, playoff_pct: 0.3 } });
  check("still in the playoff race (30%): keeps the roster value read", /mid-pack now/.test(bubble.headline) && !bubble.signals.some((x) => /decided/.test(x)), bubble.headline);
  // Exactly at the printed edge: 2.4% prints "under 5%", not "under 2%", so the team is still in it.
  const edge = classifyRosterPosture({ snap: midSnap, myRosterId: 1, myCurrentValueRank: 6, totalTeams: 12, season: { title_pct: 0.001, teams: 12, playoff_pct: 0.024 } });
  check("playoff odds printed as under 5%: not called out of the race", !/out of the playoff race/.test(edge.headline), edge.headline);
  for (const kind of ["eliminated", "consolation"] as const) {
    const p = classifyRosterPosture({ snap: midSnap, myRosterId: 1, myCurrentValueRank: 6, totalTeams: 12, season: { bracket: kind } });
    check(`playoffs, ${kind}, mid-pack value: never mid-pack now`, !banned.test(p.headline) && (p.category === "rebuilder" ? /^this season is decided \(out of the title bracket\) and you are \d+(st|nd|rd|th) in future picks, so the plan is next season$/.test(p.season_reason ?? "") && p.season_decided === true : /out of the title race now/.test(p.headline)), `${p.category}: ${p.headline}`);
  }
  check("postureSeason carries the verdict's playoff odds", (postureSeason({ verdict: { odds: { title_pct: 0.01, playoff_pct: 0.003 } } as never, teams: 12 }) as { playoff_pct?: number } | null)?.playoff_pct === 0.003);

  // postureSeason: the odds when the verdict loaded, else the bracket, else nothing.
  check("postureSeason: bracket used when no verdict", JSON.stringify(postureSeason({ verdict: null, teams: 12, bracket: { kind: "alive", round: 1, opponentRosterId: 2, final: false } })) === JSON.stringify({ bracket: "alive" }));
  check("postureSeason: unknown bracket gives nothing", postureSeason({ verdict: null, teams: 12, bracket: { kind: "unknown", round: 1, opponentRosterId: null, final: false } }) === null);
}

// Every sentence of every tile line starts with a capital, on the real-league snapshot (design-qa on #692:
// 12 Man. printed "Title window opens 2028. thin at RB ..." when the weakest room led the sentence).
// Synthetic shapes first (each phrase that can lead), then every real league through the welcome path.
console.log("\n7. Capitalization: whatever phrase leads");
{
  const base: LeagueCharacter = { ...red, strongest: null, weakest: null };
  const shapes: Array<[string, LeagueCharacter]> = [
    ["weakest room only", { ...base, weakest: { position: "RB", rank: 10, total: 12 } }],
    ["strongest room only", { ...base, strongest: { position: "WR", rank: 2, total: 10 } }],
    ["standing only", base],
    ["both rooms", red],
  ];
  const startsEachSentence = (t: string) => t.split(/(?<=\.) /).every((x) => /^[A-Z0-9]/.test(x));
  for (const [name, c] of shapes) {
    const line = characterLine(c) ?? "";
    check(`${name}: every sentence starts with a capital`, startsEachSentence(line), line);
    check(`${name}: dynasty headline then sentence`, startsEachSentence(characterLine({ ...c, kind: "dynasty", posture: dyn.posture }) ?? ""), characterLine({ ...c, kind: "dynasty", posture: dyn.posture }) ?? "");
  }
}

async function realSnapshotCaps() {
  const { listRealLeagueSnapshots, loadRealLeagueSnapshot } = await import("./fixtures/real-leagues/load");
  const { installSnapshotFetch } = await import("../scripts/lib/snapshot-replay");
  const { buildWelcomeBrief } = await import("../src/lib/email/welcome-send");
  const origError = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  const rows: Array<[string, string]> = [];
  for (const username of listRealLeagueSnapshots()) {
    const snapshot = loadRealLeagueSnapshot(username, { allowStale: true });
    const restore = installSnapshotFetch(snapshot);
    try {
      const b = await buildWelcomeBrief({
        username, displayName: snapshot.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?u=x", mailingAddress: "1 Sample Street, Chicago, IL",
        logTag: "eval", now: new Date(snapshot.captured_at),
      });
      if ("error" in b) continue;
      for (const t of b.tiles) if (t.note) rows.push([`${username} / ${t.leagueName}`, t.note]);
    } finally {
      restore();
    }
  }
  console.error = origError;
  console.warn = origWarn;
  check("real leagues: at least one tile line read", rows.length > 0, `${rows.length}`);
  for (const [who, note] of rows) {
    const bad = note.split(/(?<=\.) /).filter((x) => !/^[A-Z0-9]/.test(x));
    check(`real ${who}: every tile sentence starts with a capital`, bad.length === 0, bad.join(" | "));
  }
}

realSnapshotCaps().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
});
