/**
 * #979 (and #978): no surface says "before kickoff", a pregame win chance or
 * "no change needed" about a game that has started or a lineup with an Out
 * starter locked in. Council run 5, Sunday Dec 20, 7:17 PM CT.
 *
 * The committed Dec 19 capture (week 15, round 1), replayed at six clocks for
 * two readers, every league: Sat 10 AM (the Game Day send), Sun 12:30 PM, Sun 7 PM, Mon 2 PM
 * (QA's Monday re-read), Mon 9 PM and Tue 7 AM. The capture predates Sunday's inactives,
 * so from Sunday on Saquon Barkley, Carnell Tate (12 Man.) and Jake Ferguson
 * (777., thomas798354) carry the Out tag the council saw. From Monday on Barkley
 * and Tate also carry the points they scored before leaving.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-header-clock.test.tsx
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WEEK_15_FINALS } from "./fixtures/real-leagues/week-15-finals";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

(globalThis as { React?: unknown }).React = React;

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  if (!ok) process.stdout.write(`  ✗ ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}\n`);
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const SEATS: Array<[string, string]> = [["izzydabomb", ""], ["thomas798354", "1265314664598736896"]];
const CLOCKS: Array<[string, string, boolean]> = [
  ["Sat 10 AM", "2026-12-19T16:00:00Z", false],
  ["Sun 12:30 PM", "2026-12-20T18:30:00Z", true],
  ["Sun 7 PM", "2026-12-21T01:00:00Z", true],
  ["Mon 2 PM", "2026-12-21T20:00:00Z", true],
  ["Mon 9 PM", "2026-12-22T03:00:00Z", true],
  ["Tue 7 AM", "2026-12-22T13:00:00Z", true],
];
/** What the council saw on Sunday: these three Out, their games kicked off. */
const OUT = { "4866": "Saquon Barkley", "13279": "Carnell Tate", "8110": "Jake Ferguson" } as Record<string, string>;
/** Imaginary Football as Sleeper scored it on Monday (QA, 6:16 PM CT capture), and a 777. win, set by hand from Monday on. */
const PLAYED: Array<{ league: string; user: string; mine: number; theirs: number }> = [
  { league: "Imaginary Football", user: "izzydabomb", mine: 111.7, theirs: 134.2 },
  { league: "777.", user: "izzydabomb", mine: 150.4, theirs: 120.5 },
];
/** Barkley and Tate left hurt: Sleeper's Monday 5:16 PM CT capture has them scoring for 12 Man. with the Out tag on. */
const PLAYED_HURT: Record<string, number> = { "4866": 7.6, "13279": 5.1 };
const CANT = new Set(["Out", "IR", "PUP", "Sus", "NA"]);

async function main() {
  const log = console.log;
  const errors: string[] = [];
  console.warn = () => {};
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));

  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { stakesLine } = await import("../src/lib/email/game-day/games");
  const { homeTeamTiles } = await import("../src/lib/decisions/character");
  const { DecisionHome, LineupRowCard } = await import("../src/components/home/decision-feed");
  const { SeasonStrip } = await import("../src/components/league/season-strip");
  const { buildSeasonPlan, isOneSeasonKind, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  // Absent before #979: without it every surface renders with no clock, which is how main fails this file.
  const clockMod = await import("../src/lib/decisions/game-clock").catch(() => null);
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const landingMod = await import("../src/lib/email/game-day/landing");
  const panelMod = await import("../src/lib/email/game-day/panel");

  const seen = { lockedHoles: 0, startedGames: 0, scores: 0, changes: 0, lost: 0, won: 0, stuck: 0, shut: 0, late: 0, held: 0, earlyCall: 0, names: new Set<string>() };

  for (const [when, iso, sunday] of CLOCKS) {
    const now = new Date(iso);
    for (const [seat, uid] of SEATS) {
      const snap = loadOr39Snapshot();
      const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
      if (uid) (snap as { user: unknown }).user = { user_id: uid, username: seat, display_name: seat };
      if (iso >= "2026-12-21T12") for (const g of PLAYED.filter((x) => x.user === seat)) {
        const e = snap.leagues.find((x) => x.league.name.trim() === g.league)!;
        const rows = (e.matchups as unknown as Record<string, Array<{ roster_id: number; matchup_id: number | null; points: number }>>)[String(ns.week)];
        const me = (e.rosters as unknown as Array<{ roster_id: number; owner_id: string | null }>).find((r) => r.owner_id === snap.user.user_id)!.roster_id;
        const opp = (e.winners_bracket as unknown as Array<{ r: number; t1: number; t2: number }>).find((b) => b.r === 1 && (b.t1 === me || b.t2 === me))!;
        rows.find((r) => r.roster_id === me)!.points = g.mine;
        rows.find((r) => r.roster_id === (opp.t1 === me ? opp.t2 : opp.t1))!.points = g.theirs;
      }
      if (iso >= "2026-12-21T12") {
        const e = snap.leagues.find((x) => x.league.name.trim() === "12 Man.");
        for (const m of (e?.matchups as unknown as Record<string, Array<{ starters?: string[]; players_points?: Record<string, number> }>> | undefined)?.[String(ns.week)] ?? [])
          for (const [id, v] of Object.entries(PLAYED_HURT)) if (m.starters?.includes(id)) m.players_points = { ...m.players_points, [id]: v };
      }
      // Tuesday every league's week is final, as Sleeper has it: a split slate is a state production never sees.
      if (when === "Tue 7 AM") for (const e of snap.leagues) for (const m of (e.matchups as unknown as Record<string, Array<{ roster_id: number; points: number }>>)[String(ns.week)]) m.points = WEEK_15_FINALS[String(e.league.league_id)][m.roster_id];
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      // No saved emails in a replay: answer the profile lookup at once instead of three timed retries.
      const replay = globalThis.fetch;
      globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => (String(u instanceof Request ? u.url : u).includes("/rest/v1/profiles") ? new Response("[]", { headers: { "content-type": "application/json" } }) : replay(u, init))) as typeof fetch;
      // The player map is cached across replays, so the tags go on the map every surface reads.
      const players = (await resolvePlayers(Object.keys(OUT))) as unknown as Map<string, { injury_status?: string | null }>;
      for (const id of Object.keys(OUT)) players.get(id)!.injury_status = sunday ? "Out" : ((snap.players as unknown as Record<string, { injury_status?: string | null }>)[id].injury_status ?? null);
      errors.length = 0;
      try {
        console.log = () => {};
        const inputs = await loadWeekInputs({ username: seat, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
        const composed = composeWeekDecisions({ inputs, ownerName: seat, tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
        const res = await loadLineupPanel({ username: seat, season: ns.season, week: ns.week, now, logTag: "eval" });
        if ("error" in res) throw new Error(res.error);
        const panel = res.panel;
        const clockOf = (id: string) => clockMod?.gameClockFor(inputs, id, now) ?? null;
        const tiles = homeTeamTiles(inputs.leagues, { items: composed.items, firstMoves: inputs.lineups?.firstMoves, playoffChanges: composed.playoffChanges, clockOf: clockOf as never });
        const hrefs = { offer: () => "/", coach: () => "/", lineup: () => "/", league: () => "/", item: () => "/", allLeagues: "/" };
        const home = text(renderToStaticMarkup(<DecisionHome digest={composed.digest} items={composed.items} focusId={null} hrefs={hrefs as never} lineups={inputs.lineups} teams={tiles} />));
        const email = composeGameDayEmail({ claims: [], trades: [], tradeStates: res.tradeStates, ownerName: seat, panel, appUrl: "https://www.dynastygeneral.app", username: seat, userNames: res.userNames, unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now } as unknown as Parameters<typeof composeGameDayEmail>[0]);
        console.log = log;

        // The names after "No changes needed:", up to the next sentence; "12 Man. has 2 starters Out" is that sentence, not a name.
        const afterQuiet = home.split("No changes needed: ")[1] ?? "";
        const ends = panel.leagues.map((l) => afterQuiet.indexOf(`${l.leagueName.trim()} has `)).filter((k) => k >= 0);
        const quietHome = afterQuiet.slice(0, ends.length ? Math.min(...ends) : undefined).split(/ Nothing left to change| No clear swap| Why:| In /)[0];
        const optimalEmail = email.text.split("\n").find((x) => x.includes("Already optimal:")) ?? "";
        let waiting = 0;
        // The Gambler tells you to set only lineups that can still change: the test the league's own header uses.
        const gamblerText = (inputs.lineups?.reads ?? []).filter((x) => x.voice === "gambler").flatMap((x) => x.lines).join(" ");
        const live = panel.leagues.filter((l) => l.game?.playoff?.kind === "alive");
        const stuck = live.filter((l) => ["done", "locked"].includes(panelMod.lineupHeader(l).state) && clockMod?.canStillSet(l.clock) === false);
        if (stuck.length) {
          seen.stuck++;
          check(`${when} · ${seat}: the Gambler never says "set each lineup" with one nobody can change`, !/set each lineup/.test(gamblerText), gamblerText);
          for (const l of stuck) check(`${when} · ${seat} · ${l.leagueName.trim()}: the Gambler never says to set it`, !new RegExp(`set [^.]*${l.leagueName.trim().replace(/\.$/, "")}[^.]*\.? for points`).test(gamblerText), gamblerText);
        }
        // "Locked" and "Nothing left to change" only when nothing can change: one hole beside open starters is a slot (design-qa round 4 on #1028).
        const canSet = panel.leagues.filter((l) => !l.allKickedOff && clockMod?.canStillSet(l.clock) !== false);
        for (const l of canSet) {
          const h = panelMod.lineupHeader(l);
          check(`${when} · ${seat} · ${l.leagueName.trim()}: an open lineup is not called locked or done`, !/^(locked|nothing left)/i.test(h.label), h.label);
          if (h.state === "late") { seen.late++; check(`${when} · ${seat} · ${l.leagueName.trim()}: the hole is said as one slot`, /, too late to change$/.test(h.label), h.label); }
        }
        if (canSet.length) check(`${when} · ${seat}: the desk never says "Nothing left to change." with a lineup open`, !/^Nothing left to change\./.test(inputs.lineups?.agree ?? ""), inputs.lineups?.agree);
        if (panel.leagues.some((l) => (l.fullHolds ?? []).some((x) => x.kind !== "bye") || panelMod.hasTooLate(l))) check(`${when} · ${seat}: the headline never calls a lineup with a hole your best`, !/already your best|every lineup is set/.test(inputs.lineups?.headline ?? ""), inputs.lineups?.headline);
        // #1044: a swap for a starter who cannot play names his status; #1038: a held Out starter is never "set".
        // The send lint reads the same panel, so a miss here would also block the Game Day broadcast.
        const statusLint = email.lint.filter((x) => /#1044|#1038/.test(x));
        check(`${when} · ${seat}: the email prints a status on every swap for a starter who can't play, and never calls a held Out lineup set`, statusLint.length === 0, statusLint.join(" | "));
        const homeLint = panelMod.lintLineupStatus(`${inputs.lineups?.headline ?? ""} ${panelMod.heroSubLine(panel)} ${home}`, panel.leagues);
        check(`${when} · ${seat}: /home prints the same statuses and never calls a held Out lineup set`, homeLint.length === 0, homeLint.join(" | "));
        // A game-time early call (Questionable starter, fallback kicks off first) reads "over" on every surface, never
        // "(out)" (design-qa on #1071: Dynasty Disasters printed "for DeMario Douglas (out)" beside "over" in the email).
        for (const l of panel.leagues) for (const f of l.fixes.filter((x) => x.kind === "game_time" && x.startFallback && x.replacement && x.starter)) {
          seen.earlyCall++;
          check(`${when} · ${seat} · ${l.leagueName.trim()}: the early call for ${f.starter!.name} reads "over" on /home and in the email`, panelMod.lineupMoves(l).some((m) => m.includes(` over ${f.starter!.name}`) || m.includes(` over ${panelMod.namerFor(l)(f.starter!.name)}`)) && !new RegExp(`${f.starter!.name.split(" ").pop()} \\((out|bye)\\)`).test(`${home} ${email.text}`), panelMod.lineupMoves(l));
        }
        check(`${when} · ${seat}: the move count opens with its subject, never a bare count ("1 has a slot...")`, !/^\d+ (has|have|is|are|waits?)\b/.test(panelMod.moveCountLine(panel)), panelMod.moveCountLine(panel));
        if (panel.leagues.some((l) => (l.fullHolds ?? []).some((x) => x.kind !== "bye"))) {
          seen.held++;
          check(`${when} · ${seat}: the move count never counts a held Out lineup as set`, !/All \d+ lineups are set|Your lineup is set/.test(panelMod.moveCountLine(panel)), panelMod.moveCountLine(panel));
        }
        // Once nothing can change, no line on /home reads like a pregame all-clear (design-qa round 3 on #1028).
        if (!panel.leagues.some((l) => clockMod?.canStillSet(l.clock) !== false && !l.allKickedOff)) {
          seen.shut++;
          const desk = `${home} ${panelMod.strategistRead(panel.leagues).lines.join(" ")} ${panelMod.agreeLine(panel.leagues)}`;
          check(`${when} · ${seat}: /home never says "before kickoff" once every lineup is shut`, !/before kickoff/i.test(desk), desk.match(/.{60}before kickoff.{30}/i)?.[0]);
          check(`${when} · ${seat}: /home gives no pregame all-clear once every lineup is shut`, !/No starter is Out|No holes to fill|Not enough games played/.test(desk), desk.match(/.{40}(No starter is Out|No holes to fill|Not enough games).{40}/)?.[0]);
        }
        if (panel.leagues.some((l) => clockMod?.hasStarted(l.clock))) check(`${when} · ${seat}: "No starter is Out" is said only of starters still to play`, !/No starter is Out/.test(`${home} ${email.text}`));
        check(`${when} · ${seat}: no doubled period after a league name`, !/\.\.(?!\.)/.test(`${home} ${email.text}`), `${home} ${email.text}`.match(/.{50}\.\..{10}/)?.[0]);
        if (when === "Sat 10 AM" && live.length) check(`${when} · ${seat}: with every lineup open the Gambler still says to set them`, /set each lineup for points/.test(gamblerText), gamblerText);
        // Tuesday a week 16 claim can say Tate is Out: only "locked" is wrong then.
        if (iso >= "2026-12-21T12" && seat === "izzydabomb") check(`${when}: Barkley and Tate scored, so neither is called Out and locked in`, !(when === "Tue 7 AM" ? /(Barkley|Tate)[^.]*Out and locked|12 Man\.? has 2 starters Out/ : /(Barkley|Tate)[^.]*Out|12 Man\.? has 2 starters Out/).test(`${home} ${email.text}`), `${home} ${email.text}`.match(/.{80}(?:(?:Barkley|Tate)[^.]*Out|12 Man\.? has 2 starters Out).{60}/)?.[0]);
        if (when === "Sun 7 PM" && seat === "izzydabomb") check(`${when}: at 0 points Barkley and Tate stay Out and locked in`, /Saquon Barkley and Carnell Tate are Out and locked in/.test(home));
        for (const l of inputs.leagues) {
          const name = l.leagueName.trim();
          const at = `${when} · ${seat} · ${name}`;
          const pl = panel.leagues.find((x) => x.leagueId === l.leagueId);
          const row = [...(inputs.lineups?.rows ?? []), ...(inputs.lineups?.settledRows ?? [])].find((r) => r.leagueId === l.leagueId);
          const clock = clockOf(l.leagueId);
          const strip = text(renderToStaticMarkup(<SeasonStrip week={ns.week} standing={null} totalTeams={12} verdict={l.verdict ?? null} playoff={l.playoff ?? null} clock={clock} planHref="#plan" />));
          let planStanding = "";
          const plan = isOneSeasonKind(l.kind)
            ? (() => { const c = buildSeasonPlan(l, { hold: seasonPlanHold(l), now, clock }); planStanding = c.standing ?? ""; return `${c.means} ${c.move.text}`; })()
            : l.plan ? planCardFor(l, l.plan, ns.season_start_date ?? null, null, false, { now, clock }).move.text : "";
          const tile = tiles.find((t) => t.leagueId === l.leagueId);
          const card = row ? text(renderToStaticMarkup(<LineupRowCard row={row} week={ns.week} href="/" />)) : "";

          // The raw capture decides whether this game has started: a starter on either side past his kickoff.
          const raw = snap.leagues.find((x) => x.league.league_id === l.leagueId)!;
          const mineId = pl?.game?.rosterId ?? null;
          const rows = ((raw.matchups as unknown as Record<string, Array<{ roster_id: number; starters?: string[] }>>)[String(ns.week)]) ?? [];
          const ids = [mineId, pl?.game?.oppRosterId].flatMap((r) => rows.find((x) => x.roster_id === r)?.starters ?? []);
          const teamOf = (id: string) => (snap.players as unknown as Record<string, { team?: string | null }>)[id]?.team ?? id;
          const started = ids.some((id) => { const k = inputs.schedule?.byTeam.get(teamOf(id)); return !!k && k.at <= now; });
          const alive = l.playoff?.status.kind === "alive";

          if (alive && !started) waiting++;
          // A played playoff game: every surface carries the outcome, none still calls the team alive with a pregame chance.
          const g = PLAYED.find((x) => x.league === name && x.user === seat);
          // Tuesday the score settles the bracket (#1029): the league has moved on to round 2, or is out.
          if (g && when === "Tue 7 AM") {
            const all = `${tile?.note} ${tile?.game} ${tile?.title?.label ?? ""} ${strip} ${planStanding} ${plan}`;
            if (g.mine < g.theirs) check(`${at}: a team beaten in round 1 reads out of the title race everywhere`, /out of the title race/i.test(`${tile?.note}`) && /Title race Out/.test(strip) && !/still in the title race|win or go home|teams still alive|\d+% to win/i.test(all), all);
            else check(`${at}: a round-1 winner reads round 2 against a named opponent`, /round 2 vs \S/.test(`${tile?.game}`) && /round 2 vs \S/.test(planStanding), all);
            check(`${at}: last week's score is never pinned on this week's game`, !/Played|you finished/.test(`${tile?.game} ${strip}`), `${tile?.game} ${strip}`);
            if (g.mine < g.theirs) seen.lost++; else seen.won++;
          }
          const over = !!g && (when === "Mon 9 PM" && name === "Imaginary Football" || (when === "Mon 2 PM" && name === "Imaginary Football"));
          if (g && over) {
            const lost = g.mine < g.theirs;
            const gambler = (inputs.lineups?.reads ?? []).filter((r) => r.voice === "gambler").flatMap((r) => r.lines).join(" ");
            const tileText = `${tile?.note} ${tile?.game} ${tile?.title?.label ?? ""}`;
            const result = new RegExp(`you ${lost ? "lost" : "won"} round 1.*${g.mine.toFixed(1)} to ${g.theirs.toFixed(1)}`, "i");
            check(`${at}: the tile names the outcome`, result.test(tileText), tileText);
            check(`${at}: the plan card names the outcome`, result.test(planStanding), planStanding);
            check(`${at}: the Gambler names the outcome`, result.test(gambler), gambler);
            for (const [s, t] of [["tile", tileText], ["strip", strip], ["plan card", `${planStanding} ${plan}`]] as const) {
              check(`${at}: ${s} drops "win and you advance" and every chance once the game is played`, !/win and you advance|\d+%|title chance below|teams still alive/i.test(t), t);
              if (lost) check(`${at}: ${s} never calls a beaten team alive`, !/still in the title race|win or go home/i.test(t), t);
            }
            const tableRow = composed.items.find((x) => x.kind === "week_row" && x.league_id === l.leagueId) as { title_pct?: number | null } | undefined;
            check(`${at}: the week table carries no title chance`, !!tableRow && tableRow.title_pct == null, tableRow);
            check(`${at}: the headline never lists a played game as one still on`, !new RegExp(`your playoff games?: [^.]*${name.replace(/\.$/, "")}`).test(home), home.slice(0, 300));
            if (lost) seen.lost++; else seen.won++;
          }
          if (started) {
            seen.startedGames++;
            for (const [s, t] of [["season strip", strip], ["plan card", plan], ["/home tile", tile?.game ?? ""]] as const) {
              check(`${at}: ${s} never says "before kickoff" once the game is on`, !/before kickoff/i.test(t), t);
              check(`${at}: ${s} prints no pregame win chance once the game is on`, !/to win this game|to win, by season strength/i.test(t), t);
            }
            const page = pl?.game ? stakesLine(pl.game, { live: true }) : "";
            if (alive) check(`${at}: the /lineup page prints no pregame win chance once the game is on`, page.length > 0 && !/to win this game/i.test(page), page);
            if (alive) check(`${at}: the strip says where this game stands`, /This game (In progress|Played|[\d.]+-[\d.]+)/.test(strip), strip);
            if (alive && /This game [\d.]+-/.test(strip)) seen.scores++;
          }
          if (l.playoff?.status.kind === "bye") check(`${at}: a bye week has no game in progress`, !/In progress|Played/.test(`${tile?.game} ${strip}`), tile?.game);

          if (pl && clockMod?.canStillSet(pl.clock) === false) check(`${at}: the plan card points at no starter nobody can swap`, !/still to play/.test(plan), plan);
          if (pl) {
            const land = landingMod.buildLineupLanding({ leagueId: l.leagueId, leagueName: l.leagueName, week: ns.week, lineup: pl, username: seat });
            if (panelMod.lineupHeader(pl).state === "locked") {
              for (const x of pl.lockedOut ?? []) check(`${at}: /lineup names ${x.name}, the starter its own card calls Out`, land.call.includes(x.name), land.call);
              check(`${at}: /lineup never calls a holed lineup set`, !/lineup is set/.test(land.call), land.call);
            }
          }
          if (pl && row) {
            const out = (pl.startersAtSend ?? []).filter((s) => s.id == null || (s.injury && CANT.has(s.injury)) || s.offRoster);
            if (out.length) {
              if (row.verb === "Set") seen.lockedHoles++;
              out.forEach((s) => s.id && OUT[s.id] && seen.names.add(`${OUT[s.id]} in ${name}`));
              check(`${at}: the lineup card never says nothing to change over an Out starter`, !/no change needed|already optimal/i.test(card), card);
              check(`${at}: /home never lists it under "No changes needed"`, !quietHome.includes(name), quietHome);
              check(`${at}: the email never calls it already optimal`, !optimalEmail.includes(name.split(/\s/)[0]), optimalEmail);
            }
            if (pl.allKickedOff) check(`${at}: a fully locked lineup is not called optimal`, !/already optimal|no change needed/i.test(card), card);
            if (row.verb === "Fix") { seen.changes++; check(`${at}: a fix still possible is counted in the chip`, /Change before kickoff: \d+/.test(card), card); }
            // One helper: the page's words are the helper's.
            const h = panelMod.lineupHeader?.(pl).label ?? "missing";
            check(`${at}: the league page header is lineupHeader's`, card.toLowerCase().includes(h.toLowerCase()) || row.verb === "Check", { card, h });
          }
        }
        // With every live playoff game on, no chance to win one prints anywhere on /home.
        if (!waiting) check(`${when} · ${seat}: /home prints no pregame win chance once every playoff game is on`, !/to win this game/i.test(home), home.match(/.{60}to win this game.{40}/i)?.[0]);
        check(`${when} · ${seat}: the header lint is quiet on the fixed desk`, !errors.some((e) => e.includes("[lineup:header-state]")), errors.find((e) => e.includes("header-state")));

        // The lint itself catches the council's screen when a surface goes back to it.
        const holed = panel.leagues.find((l) => panelMod.hasTooLate(l));
        if (holed && panelMod.headerFindings) {
          const bad = { settledRows: [{ leagueId: holed.leagueId, leagueName: holed.leagueName, verb: "Set" as const, when: "no change needed", verdict: "" }], settled: null };
          check(`${when} · ${seat}: the lint names a "no change needed" header over an Out starter`, panelMod.headerFindings(panel, bad).length === 1);
          const listed = { settledRows: [{ ...bad.settledRows[0], when: "locked with 1 starter Out" }], settled: `No changes needed: ${holed.leagueName.trim()} and Europa.` };
          check(`${when} · ${seat}: the lint names a holed league listed under "No changes needed"`, panelMod.headerFindings(panel, listed).length === 1);
        }
      } finally {
        console.log = log;
        (restore as unknown as (() => void) | undefined)?.();
      }
    }
  }

  // Not vacuous: the council's three players, a live score and a fixable lineup were all on screen.
  check("Barkley and Tate in 12 Man. and Ferguson in 777. were scanned as Out", ["Saquon Barkley in 12 Man.", "Carnell Tate in 12 Man.", "Jake Ferguson in 777."].every((x) => seen.names.has(x)), [...seen.names]);
  check("locked holes, started games, live scores and open fixes were all seen", seen.lockedHoles >= 3 && seen.startedGames >= 10 && seen.scores >= 2 && seen.changes >= 2 && seen.lost >= 2 && seen.won >= 1 && seen.stuck >= 3 && seen.shut >= 4 && seen.late >= 1 && seen.held >= 1 && seen.earlyCall >= 1, { ...seen, names: seen.names.size });
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { process.stdout.write(`${e?.stack ?? e}\n`); process.exit(1); });
