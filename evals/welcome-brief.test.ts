/**
 * Welcome brief: the first email after a homepage signup. Characterizes
 * every team and leads with the first call, from the same builders /home
 * uses. Runs on the committed real-league snapshot, offline.
 *
 *   npx tsx --tsconfig tsconfig.json evals/welcome-brief.test.ts
 */
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot, loadRegularSeasonSnapshot, REGULAR_SEASON_PIN } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { untaggedAppLinks } from "../src/lib/email/link-source";
import { visibleText } from "../src/lib/email/trade-desk/lint";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const origError = console.error;
  const origWarn = console.warn;
  const origInfo = console.info;
  const { composeWelcomeBrief, lintWelcomeBrief, pickFirstCall, rivalSentence, WELCOME_TEAMS_SHOWN } = await import("../src/lib/email/welcome-brief");
  const { welcomeSubject, SUBJECT_BANNED_STANCES } = await import("../src/lib/email/welcome-brief");
  const { teamTile } = await import("../src/lib/decisions/character");
  const { sloganLine } = await import("../src/lib/copy/actionable");
  function okArgs0() {
    return { subject: "s", html: "<p>x</p><a href=\"https://u\">u</a>", text: "x https://u Addr L1", unsubscribeUrl: "https://u", mailingAddress: "Addr", leagues: [] as never[] };
  }
  const { buildWelcomeBrief, sendWelcomeBriefIfDue, composeWelcomeFromLeagues } = await import("../src/lib/email/welcome-send");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { getNflState } = await import("../src/lib/sleeper");

  console.log("first call");
  const base = { season: "2026", week: 12, league_id: "L", league_name: "L", deadline: null, deadline_label: null, delivery: { emailed: false }, title: "t" };
  const quiet = { ...base, id: "q", kind: "league_call", priority: 300, stance: null, stance_label: "Keep going", context: "", reason: "", voices: [], actionable: false };
  const act = { ...base, id: "a", kind: "league_call", priority: 100, stance: null, stance_label: "Play to win", context: "", reason: "", voices: [], actionable: true };
  const trade = { ...base, id: "t", kind: "trade", priority: 1000 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const asItems = (x: unknown[]) => x as any;
  check("a trade leads", pickFirstCall(asItems([quiet, act, trade]))?.id === "t");
  check("else an actionable call", pickFirstCall(asItems([quiet, act]))?.id === "a");
  check("else the top quiet call", pickFirstCall(asItems([quiet]))?.id === "q");
  check("nothing when no items", pickFirstCall([]) === null);

  console.log("rival sentence");
  const tile = (gamesBack: number, my: number, their: number) => {
    const t = teamTile("L", "L", {
      kind: "redraft", posture: null, strongest: null, weakest: null,
      me: { wins: 7, losses: 4, ties: 0, title_pct: my, playoff_pct: 0.8 },
      rival: { manager: "Rival", wins: 7 + gamesBack, losses: 4 - gamesBack, ties: 0, title_pct: their },
    })!;
    return t;
  };
  check("games back", rivalSentence(tile(1, 0.2, 0.3))!.includes("1 game back of them; they lead the title race 30% to your 20%"), rivalSentence(tile(1, 0.2, 0.3))!);
  check("ahead", rivalSentence(tile(-2, 0.3, 0.2))!.includes("2 games up on them; you lead the title race 30% to 20%"), rivalSentence(tile(-2, 0.3, 0.2))!);
  check("level on record", rivalSentence(tile(0, 0.3, 0.2))!.includes("level on record"));
  // Matrix: odds that print the same are a tie, never a lead, whatever the raw order (welcome4, 2026-11-29).
  for (const [my, their] of [[0.152, 0.148], [0.148, 0.152], [0.15, 0.15], [0.01, 0.015], [0.99, 0.985]] as const) {
    for (const gb of [-1, 0, 1]) {
      const s = rivalSentence(tile(gb, my, their))!;
      check(`tie ${my} vs ${their}, ${gb} GB: level, no lead`, s.includes("level in the title race") && !/lead the title race/.test(s), s);
    }
  }

  console.log("subject");
  const t15 = tile(1, 0.25, 0.3);
  const subj = welcomeSubject([{ ...t15, leagueName: "Imaginary Football" }], { kind: "league_call", stance_label: "Keep going", league_name: "Imaginary Football" } as never, 8);
  const one = welcomeSubject([{ ...t15, leagueName: "Imaginary Football" }], null, 1);
  check("one team: no \"best shot\", singular", one === "7-4 and 25% to win Imaginary Football. Where your team stands", one);
  const dot = welcomeSubject([{ ...t15, leagueName: "777." }], null, 1);
  check("league name ending in a period: no double period", dot === "7-4 and 25% to win 777. Where your team stands", dot);
  const pl = welcomeSubject([{ ...tile(1, 0.01, 0.3), leagueName: "X" }], null, 1);
  check("one team under 2% to win: leads with the playoff chance", pl === "7-4 and 80% to make the playoffs in X. Where your team stands", pl);
  const dead = { ...tile(1, 0.01, 0.3), leagueName: "X", playoff: { pct: 0.01, label: "<2%" } };
  check("one team out of it, no rooms: singular fallback", welcomeSubject([dead], null, 1) === "Where your team stands");
  const deadRoom = welcomeSubject([{ ...dead, best: { position: "QB", rank: 2, total: 12 } }], null, 1);
  check("one team out of it: leads with its best room", deadRoom === "2nd of 12 at QB in X. Where your team stands", deadRoom);
  const tradeSubj = welcomeSubject([t15], { kind: "trade", title: "Offer Jaylen Warren to ladovina11, who is thin at RB.", league_name: "Europa", deadline_label: "Trade before Thu Dec 3, 7:15 PM CT" } as never, 1);
  check("trade: names the league, the move and the clock", tradeSubj === "First move by Thu 7:15 PM CT in Europa: offer Jaylen Warren to ladovina11", tradeSubj);
  const noClock = welcomeSubject([t15], { kind: "trade", title: "Offer X to Y.", league_name: "Europa", deadline_label: "No trade deadline" } as never, 2);
  check("trade with no deadline: no invented clock", noClock === "First move in Europa: offer X to Y", noClock);
  check("no first trade: leads with the best title shot, no stance", subj === "Your best shot: 7-4 and 25% to win Imaginary Football. Where your 8 teams stand", subj);
  for (const st of SUBJECT_BANNED_STANCES) check(`lint: subject with "${st}" fails`, lintWelcomeBrief({ ...okArgs0(), subject: `First call: ${st}` }).some((l) => l.includes("stance")));
  // User text that happens to be a stance never blocks a send (reviewer, #249).
  for (const name of ["Split Happens", "Sell Now Dynasty", "Keep Going League", "Nothing to Trade FFL", "Lean Keep 12"]) {
    const sub = welcomeSubject([{ ...t15, leagueName: name }], null, 1);
    const l = lintWelcomeBrief({ ...okArgs0(), subject: sub, text: `${okArgs0().text} ${name}`, leagues: [{ leagueName: name }] as never[] });
    check(`lint: league "${name}" in the subject passes`, !l.some((x) => x.includes("stance")), `${sub} | ${l.join("|")}`);
    const tr = lintWelcomeBrief({ ...okArgs0(), subject: `First move by Thu 7:15 PM CT in ${name}: offer Split Keepgoing to Sell Now Sam`, text: `${okArgs0().text} ${name}`, leagues: [{ leagueName: name }] as never[] });
    check(`lint: trade title with stance words passes (${name})`, !tr.some((x) => x.includes("stance")), tr.join("|"));
  }
  check("lint: tie told as a lead fails", lintWelcomeBrief({ ...okArgs0(), text: okArgs0().text + " you lead the title race 15% to 15%" }).some((l) => l.includes("tie")));
  check("lint: a real lead passes", !lintWelcomeBrief({ ...okArgs0(), text: okArgs0().text + " you lead the title race 20% to 15%" }).some((l) => l.includes("tie")));

  console.log("lint");
  const okArgs = okArgs0();
  check("clean passes", lintWelcomeBrief(okArgs).length === 0, lintWelcomeBrief(okArgs).join("|"));
  check("em dash blocks", lintWelcomeBrief({ ...okArgs, text: `${okArgs.text} a — b` }).some((l) => l.includes("em dash")));
  check("missing unsubscribe blocks", lintWelcomeBrief({ ...okArgs, text: "x Addr" }).includes("missing unsubscribe link"));
  check("missing address blocks", lintWelcomeBrief({ ...okArgs, mailingAddress: "" }).includes("missing mailing address"));

  console.log("send guard");
  const env = { ...process.env };
  Object.assign(process.env, { RESEND_API_KEY: "k", EMAIL_MAILING_ADDRESS: "1 St", EMAIL_REPLY_TO: "owner@example.com", EMAIL_UNSUBSCRIBE_SECRET: "s" });
  console.info = () => {};
  console.error = () => {};
  // No database here: the send gate cannot be read, so nothing sends.
  check("unreadable send gate never sends", (await sendWelcomeBriefIfDue("user-1")) === "failed");
  const welcomeSrc = readFileSync(join(process.cwd(), "src/lib/email/welcome-send.ts"), "utf8");
  check("welcome is gated on its preview notice and holds, no approval env var", /readSendGate\(admin, WELCOME_SEND_SLOT\)[\s\S]*?noticeSentAt: gate\.noticeSentAt/.test(welcomeSrc) && !/APPROVED_VERSION/.test(welcomeSrc));
  delete process.env.RESEND_API_KEY;
  check("unconfigured refuses", (await sendWelcomeBriefIfDue("user-1")) === "unconfigured");
  console.error = origError;
  console.info = origInfo;
  process.env = env;

  console.log("real leagues");
  console.error = () => {};
  console.warn = () => {};
  for (const username of [REGULAR_SEASON_PIN.username]) {
    const snap = loadRegularSeasonSnapshot();
    const restore = installSnapshotFetch(snap);
    try {
      const unsub = "https://dynastygeneral.app/api/email/unsubscribe?u=x";
      const b = await buildWelcomeBrief({
        username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: unsub, mailingAddress: "1 Sample Street, Chicago, IL", logTag: "eval", now: new Date(snap.captured_at),
      });
      if ("error" in b) { check(`${username}: builds`, false, b.error); continue; }
      check(`${username}: lint clean`, b.lint.length === 0, b.lint.join(" | "));
      check(`${username}: every app link carries src=email_welcome (#365)`, untaggedAppLinks(b.html, "https://dynastygeneral.app").length === 0 && untaggedAppLinks(b.text, "https://dynastygeneral.app").length === 0 && b.html.includes("src=email_welcome"), untaggedAppLinks(b.html, "https://dynastygeneral.app").slice(0, 3).join(" "));
      check(`${username}: characterizes every league with a read`, b.tiles.length >= Math.min(snap.leagues.length - 1, 1) && b.tiles.length > 0, `${b.tiles.length} tiles`);
      check(`${username}: shows at most ${WELCOME_TEAMS_SHOWN} rows, names the rest`, b.tiles.slice(WELCOME_TEAMS_SHOWN).every((t) => b.text.includes(t.leagueName)));
      const hasReads = b.html.includes("Ask Coach about this team");
      check(`${username}: a first call links to its /home item (or the characterize-first reads lead)`, hasReads || !!b.firstCall && b.html.includes(encodeURIComponent(b.firstCall.id).replace(/'/g, "&#39;")));
      check(`${username}: subject leads with a move, the lineup changes, or the teams`, (/^First move( by .+?)? in .+?: [a-z]/.test(b.subject) || /^\d+ lineup changes? this week\. First: [a-z]/.test(b.subject) || /(^Your best shot: |^)[^]*Where your \d+ teams stand$/.test(b.subject) || (hasReads && (/^Your \d+ dynasty teams: (a|two|three|four|five|six|seven|eight|nine) /.test(b.subject) || /^.+: .+, \d+(st|nd|rd|th) of \d+ in roster value$/.test(b.subject)))) && !SUBJECT_BANNED_STANCES.some((st) => b.subject.includes(st)), b.subject);
      if (b.firstCall?.kind === "trade") check(`${username}: trade subject names the league and the clock`, b.subject.includes(` in ${b.firstCall.league_name ?? "\u0000"}: `) && (!b.firstCall.deadline_label?.startsWith("Trade before ") || / by \w{3} \d{1,2}:\d{2} [AP]M CT in /.test(b.subject)) && b.subject.indexOf(" by ") < 45, b.subject);
      // One-league accounts (most signups): every league of the snapshot alone, through the signup path.
      const nfl = (await getNflState())!;
      const built = await buildBriefLeagues({ username, season: nfl.season, nflWeek: nfl.week, seasonType: nfl.season_type, logTag: "eval", now: new Date(snap.captured_at), withCharacter: true });
      for (const one of built.leagues) {
        const w = composeWelcomeFromLeagues({
          username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app", unsubscribeUrl: unsub,
          mailingAddress: "1 Sample Street, Chicago, IL", leagues: [one], resultsWeek: built.resultsWeek, season: nfl.season,
          seasonStartDate: nfl.season_start_date, now: new Date(snap.captured_at),
        });
        const tag = `${username} / one league "${one.leagueName}"`;
        check(`${tag}: lint clean`, w.lint.length === 0, w.lint.join(" | "));
        // Incident #414: a league, team or manager name with an em dash or "!" is the user's
        // text, not ours. The copy rules police our words only (same as the weekly brief lint).
        const dash = "\u2014";
        const named = {
          ...one,
          leagueName: `${one.leagueName} ${dash} Dynasty!`,
          character: one.character?.rival ? { ...one.character, rival: { ...one.character.rival, manager: `Team ${dash} Push (owner!)` } } : one.character,
        };
        const wn = composeWelcomeFromLeagues({
          username, displayName: `Izzy ${dash} GM!`, tier: "pro", appUrl: "https://dynastygeneral.app", unsubscribeUrl: unsub,
          mailingAddress: "1 Sample Street, Chicago, IL", leagues: [named], resultsWeek: built.resultsWeek, season: nfl.season,
          seasonStartDate: nfl.season_start_date, now: new Date(snap.captured_at),
        });
        check(`${tag}: user names with an em dash or "!" do not trip the copy lint (#414)`, wn.text.includes(dash) && wn.lint.length === 0, wn.lint.join(" | "));
        check(`${tag}: singular, never "1 team(s) stand" or "best shot"`, !/\b1 teams?\b|team stand\b|best shot/.test(`${w.subject}\n${w.text}`), w.subject);
        check(`${tag}: headline says where your team stands`, w.text.includes("Where your team stands"), w.subject);
        check(`${tag}: no slogan or bare stance as the first call (issue #228)`, !sloganLine(w.text) && (!w.firstCall || w.firstCall.kind === "trade" || !/^(Keep going|Lean keep|Lean sell|Sell now|Split|Nothing to trade)\.?$/.test(w.firstCall.title)), w.firstCall?.title);
        check(`${tag}: no plural team copy`, !/each team stands|every league|Your teams|best chance to win first|these teams|all your teams|your \d+ teams/i.test(`${w.text}\n${w.html}`), w.text.slice(0, 300));
        check(`${tag}: subject is a move or names the league`, w.subject.startsWith("First move ") || /room in |of \d+ at /.test(w.subject) || w.subject.includes(` to win ${one.leagueName}`) || w.subject.includes(`to make the playoffs in ${one.leagueName}`) || w.subject === "Where your team stands", w.subject);
      }
      check(`${username}: tiles sorted best chance first`, b.tiles.every((t, i) => i === 0 || b.tiles[i - 1].order >= t.order));
      check(`${username}: every tile has odds`, b.tiles.every((t) => t.playoff && t.title));
      const again = composeWelcomeBrief({ ownerName: "x", leagues: [], items: [], appUrl: "https://a", unsubscribeUrl: unsub, mailingAddress: "1 St" });
      check("no leagues: connect nudge, still compliant", again.subject.startsWith("Connect") && again.lint.length === 0, again.lint.join("|"));
      check("welcome: FantasyCalc credit links fantasycalc.com in html and text (issue #360)", again.html.includes('href="https://fantasycalc.com"') && again.text.includes("FantasyCalc (https://fantasycalc.com)"));
    } finally {
      restore();
    }
  }
  // #324: a signup during the fantasy playoffs. The season verdict stands down at
  // playoff_week_start, so a redraft or best-ball team with no standout room had no
  // read, the email printed an empty "Where your team stands" and the lint blocked
  // the send. Every league of the live bracket capture alone must send, name its
  // league, and carry the bracket's own read (title odds while on the title path).
  console.log("playoff-week signups (#324)");
  {
    const live = loadRealLeagueSnapshot(REGULAR_SEASON_PIN.username);
    const restore = installSnapshotFetch(live);
    try {
      const nfl = (await getNflState())!;
      const built = await buildBriefLeagues({ username: REGULAR_SEASON_PIN.username, season: nfl.season, nflWeek: nfl.week, seasonType: nfl.season_type, logTag: "eval", now: new Date(live.captured_at), withCharacter: true });
      const inBracket = built.leagues.filter((l) => l.playoff?.status && l.playoff.status.kind !== "unknown");
      check("the live capture is a playoff week with brackets", inBracket.length > 0, `${inBracket.length} leagues`);
      check("the live capture has a redraft or best-ball league", inBracket.some((l) => l.kind === "redraft" || l.kind === "best_ball"));
      for (const one of inBracket) {
        const tag = `playoffs / one league "${one.leagueName}" (${one.kind}, ${one.playoff!.status.kind})`;
        const w = composeWelcomeFromLeagues({
          username: REGULAR_SEASON_PIN.username, displayName: live.user.display_name, tier: "free", appUrl: "https://dynastygeneral.app",
          unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?u=x", mailingAddress: "1 Sample Street, Chicago, IL",
          leagues: [one], resultsWeek: built.resultsWeek, season: nfl.season, seasonStartDate: nfl.season_start_date, now: new Date(live.captured_at),
        });
        check(`${tag}: lint clean, so the welcome sends`, w.lint.length === 0, w.lint.join(" | "));
        check(`${tag}: one tile that names the league`, w.tiles.length === 1 && w.text.includes(one.leagueName));
        const t = w.tiles[0];
        const onPath = one.playoff!.status.kind === "alive" || one.playoff!.status.kind === "bye";
        const briefTitle = one.playoff?.odds?.title_pct ?? null;
        if (onPath && briefTitle != null) {
          check(`${tag}: tile title odds are the brief's bracket odds`, t?.title?.pct === briefTitle, `${t?.title?.pct} vs ${briefTitle}`);
        } else {
          check(`${tag}: no title odds off the title path`, !t?.title, t?.title?.label);
        }
        check(`${tag}: no "No odds yet" in a bracket tile`, !w.html.includes("No odds yet") && !/no odds yet/i.test(w.text));
        const k = one.playoff!.status.kind;
        const plays = k === "alive" || k === "bye" || k === "consolation";
        check(`${tag}: this week's game ${plays ? "is named" : "is absent (no game)"}`, plays ? !!t?.game && t.game.startsWith(one.playoff!.game!.line) : !t?.game, t?.game ?? "none");
        const gw = one.playoff?.odds?.game_win_pct ?? null;
        if (k === "alive" && gw != null) check(`${tag}: the game carries its printed win chance`, !!t?.game?.includes(`${fmtPct(gw)} to win this game`), t?.game ?? "none");
        if (k === "bye") check(`${tag}: "first-round" only in round 1`, (one.playoff!.status.round <= 1) === /first-round/i.test(t?.game ?? ""), t?.game ?? "none");
        check(`${tag}: the bye is said once`, (([t?.note ?? "", t?.game ?? ""].join(" ").match(/\bbye\b/gi)) ?? []).length <= 1, `${t?.note} / ${t?.game}`);
        const tiles = [t?.note ?? "", t?.game ?? ""].join(" ").toLowerCase();
        check(`${tag}: each fact once (no repeated "title race")`, (tiles.match(/title race/g) ?? []).length <= 1, tiles);
        check(`${tag}: the intro promises only what the email holds`, (!/best and thinnest rooms/.test(w.text) || !!(t?.best || t?.thinnest)) && (!/rival to watch/.test(w.text) || /rival/i.test(w.text.split("YOUR TEAM")[1] ?? "")) && (!/first call worth making/.test(w.text) || w.text.includes("YOUR FIRST CALL")), w.text.split("\n").slice(2, 5).join(" / "));
        check(`${tag}: no trade promise to a playoff-week signup`, !w.text.includes("trades worth trying"));
        const rec = `${one.character?.bracket?.wins}-${one.character?.bracket?.losses}`;
        check(`${tag}: the note carries the record`, !!t?.note && t.note.includes(rec), t?.note ?? "none");
        // A room the note names is not printed again under it (Europa:
        // "Best WR room in the league, thin at RB (9th of 10)" then
        // "Strongest WR, 1st of 10. Thinnest RB, 9th of 10.").
        const block = (w.text.split(/YOUR TEAMS?[^\n]*\n/)[1] ?? "").split("\n\n")[0];
        for (const r of [t?.best, t?.thinnest]) {
          if (!r) continue;
          const n = (block.match(new RegExp(`\\b${r.position}\\b`, "g")) ?? []).length;
          check(`${tag}: the ${r.position} room is said once in the tile`, n <= 1, block);
        }
        const htmlTile = visibleText(w.html);
        for (const r of [t?.best, t?.thinnest]) {
          if (!r || !t?.note?.includes(r.position)) continue;
          check(`${tag}: html: no "Strongest/Thinnest ${r.position}" under a note that names it`, !new RegExp(`(Strongest|Thinnest) ${r.position},`).test(htmlTile), htmlTile.slice(0, 400));
        }
      }
    } finally {
      restore();
    }
  }

  console.error = origError;
  console.warn = origWarn;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
