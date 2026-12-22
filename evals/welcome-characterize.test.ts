/**
 * The welcome leads with a characterize-first read of every dynasty and
 * keeper team (Isaiah 2026-12-18 first principles; mockup v2 approved
 * 2026-12-19: "This is perfection"). Checked on the committed real-league
 * snapshot, all leagues together and each league alone:
 *   1. Characterize: each plan league gets one card with its plan, roster
 *      value and future-pick ranks, rooms, and the league's plans (or the
 *      reader's 1sts), all from the shared canonicals.
 *   2. Research: every finding printed is a WELCOME_RESEARCH line with its
 *      source, true of the roster it sits on (a "past the peak" player is past
 *      his position's peak window); a projected pick range never prints as
 *      its best end.
 *   3. Visual, email-safe: no SVG (Gmail strips it), no `background:`
 *      shorthand, every button cell carries bgcolor (OR12).
 *   4. Into the product: each card has a Coach link that carries the league
 *      and a question, and a league link.
 *
 *   npx tsx --tsconfig tsconfig.json evals/welcome-characterize.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  if (!ok) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, info: console.info, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.info = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWelcomeFromLeagues } = await import("../src/lib/email/welcome-send");
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildWelcomeReads, WELCOME_RESEARCH } = await import("../src/lib/email/welcome-read");
  const { peakPosition } = await import("../src/lib/players/age-curve");
  const { planName } = await import("../src/lib/strategy/posture/plan");
  const { planSells } = await import("../src/lib/strategy/posture/plan-read");
  const { slotLabel } = await import("../src/lib/players/future-picks");
  type LeagueScout = Awaited<ReturnType<typeof loadLeagueScout>> extends infer R ? (R extends { ok: true; scout: infer S } ? S : never) : never;

  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const built = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
  const scouts = new Map<string, LeagueScout | null>();
  for (const l of built.leagues) {
    if ((l.kind !== "dynasty" && l.kind !== "keeper") || !l.plan) continue;
    const r = await loadLeagueScout({ username: snap.user.username, leagueId: l.leagueId, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now });
    scouts.set(l.leagueId, r.ok ? r.scout : null);
  }
  Object.assign(console, quiet);
  const KEY = "eval-key";
  const compose = (leagues: typeof built.leagues) =>
    composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now, scouts, mapKey: KEY, pendingResearch: true,
    });

  const planLeagues = built.leagues.filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan);
  check("the snapshot has plan leagues", planLeagues.length >= 2, String(planLeagues.length));
  const reads = buildWelcomeReads(built.leagues, scouts, KEY, { pendingResearch: true });
  const w = compose(built.leagues);
  // The WR findings print only behind welcome_wr_research, which may be on only once C-071 and C-072 are approved (claims steward on #838).
  {
    const { PENDING_RESEARCH } = await import("../src/lib/email/welcome-read");
    const { FLAGS } = await import("../src/lib/flags/registry");
    const register = (await import("node:fs")).readFileSync("docs/team/claims-register.md", "utf8");
    const dflt = buildWelcomeReads(built.leagues, scouts, KEY);
    check("pending research findings are off without the flag", dflt.every((r) => r.research.every((c) => !PENDING_RESEARCH.has(c.id))));
    check("welcome_wr_research is on only with both claims approved in the register", (FLAGS.welcome_wr_research.rollout[0] as number) === 0 || ["C-071", "C-072"].every((id) => new RegExp(`\\| ${id} \\|.*\\| approved`).test(register)));
    const wd = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now, scouts, mapKey: KEY,
    });
    check("without the flag the welcome prints no WR claim", !wd.text.includes(WELCOME_RESEARCH.wr_round.claim) && !wd.text.includes(WELCOME_RESEARCH.wr_age.claim) && wd.lint.length === 0, wd.lint.join(" | "));
  }
  check("all leagues: lint clean", w.lint.length === 0, w.lint.join(" | "));
  // The recipient's copy carries the reader token on every app link and still lints clean and fits (signed-out links, Dec 20).
  {
    const { emailReaderToken } = await import("../src/lib/auth/home-preview");
    const { MAX_HTML_BYTES: CLIP } = await import("../src/lib/email/trade-desk/lint");
    const tok = emailReaderToken("8ed8dbcc-2e21-4132-af4d-accac85bf1fc", snap.user.username, now.getTime(), "eval-key")!;
    const wr = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now, scouts, mapKey: KEY, readerToken: tok,
    });
    const appLinks = [...wr.html.matchAll(/href="(https:\/\/www\.dynastygeneral\.app\/(?!api\/)[^"]*)"/g)].map((m) => m[1]);
    // Only /home and /leagues/* carry the token: the proxy strips it there and nowhere else (#996 review).
    const isReaderPath = (h: string) => /^https:\/\/www\.dynastygeneral\.app\/(home(?=[?#]|$)|leagues\/)/.test(h);
    const readerLinks = appLinks.filter(isReaderPath);
    check("reader token on every /home and league link, lint clean, under the clip", readerLinks.length > 0 && readerLinks.every((h) => h.includes(`r=${encodeURIComponent(tok)}`)) && wr.lint.length === 0 && Buffer.byteLength(wr.html, "utf8") <= CLIP, `${readerLinks.length} links, ${wr.lint.join(" | ")}`);
    check("no token on any other app link (/connect, the site root)", appLinks.filter((h) => !isReaderPath(h)).every((h) => !/[?&;]r=/.test(h)), appLinks.filter((h) => !isReaderPath(h) && /r=/.test(h)).join(" "));
  }
  // A league with no read and no tile is named, not dropped (incident #841: "league not named: Last Man Standing" blocked a send).
  {
    const oneSeason = built.leagues.find((l) => l.kind !== "dynasty" && l.kind !== "keeper");
    const bare = [...built.leagues, ...(oneSeason ? [{ ...oneSeason, leagueId: "bare-1", leagueName: "Last Man Standing", character: undefined }] : [])];
    const wb = compose(bare as typeof built.leagues);
    check("a league with no read or tile is named and lint clean", !!oneSeason && wb.lint.length === 0 && wb.text.includes("No read yet for Last Man Standing.") && wb.html.includes("No read yet for Last Man Standing."), wb.lint.join(" | "));
  }
  check("subject characterizes the teams in words", w.subject.startsWith(`Your ${reads.length} dynasty teams: `) && !/: \d|, \d/.test(w.subject), w.subject);

  // 1. Characterize.
  check("one card per plan league", reads.length === planLeagues.filter((l) => l.plan!.valueRank != null).length, `${reads.length}`);
  for (const r of reads) {
    const l = built.leagues.find((x) => x.leagueId === r.leagueId)!;
    check(`${r.leagueName}: plan is the brief's plan`, r.plan.name === planName(l.plan!.category));
    check(`${r.leagueName}: ranks are the plan's`, r.valueRank === l.plan!.valueRank && r.futureRank === l.plan!.futureRank);
    check(`${r.leagueName}: card prints both ranks`, w.html.includes(`${ordinalOf(r.valueRank)} of ${r.teams}`) && w.html.includes(`${ordinalOf(r.futureRank)} of ${r.teams}`));
    check(`${r.leagueName}: rooms from the build`, !!r.rooms && r.rooms.length === 4);
    check(`${r.leagueName}: the league's plans or the reader's 1sts`, !!r.mix || !!r.firsts);
    if (r.mix) check(`${r.leagueName}: mix counts every team`, r.mix.reduce((s, m) => s + m.count, 0) === r.teams, String(r.mix.reduce((s, m) => s + m.count, 0)));
    check(`${r.leagueName}: map image is signed`, !!r.mapQuery && w.html.includes("/api/img/build-map?"));

    // 2. Research: each finding fits this team (design-qa on #838), true of its roster, cited.
    const scout = scouts.get(r.leagueId) ?? null;
    // The plan's one sell list (planSells, #995); the scout's age drops are the Age watch beside it.
    const sells = planSells(l.plan!);
    const sellNames = new Set(sells.map((x) => x.name));
    const sellPos = new Set([...sells.map((x) => x.position), ...(scout?.offseason?.sells ?? []).map((x) => x.pos)]);
    check(`${r.leagueName}: at most two findings`, r.research.length <= 2);
    for (const rc of r.research) {
      const src = WELCOME_RESEARCH[rc.id];
      check(`${r.leagueName}: ${rc.id} claim and source printed`, w.text.includes(src.claim) && w.text.includes(src.source));
      if (rc.id !== "wr_round") {
        for (const p of rc.players) check(`${r.leagueName}: ${p.name} past-peak mark matches the age curve`, p.past === (peakPosition(rc.pos, p.age) === "past"));
        const n = rc.players.filter((p) => p.past).length;
        if (n) {
          check(`${r.leagueName}: the count is the strip's`, rc.mine.startsWith(`${n} of your top ${rc.players.length}`), rc.mine);
          check(`${r.leagueName}: a past-peak study sits on a position the move names`, sellPos.has(rc.pos), rc.pos);
        }
      } else {
        const best = [...l.plan!.nextFirsts].sort((a, b) => a.slot.lo - b.slot.lo)[0];
        check(`${r.leagueName}: best 1st printed as its range`, rc.mine.includes(slotLabel(best.slot)), rc.mine);
        check(`${r.leagueName}: round rates say they are not a pick forecast (claims-steward)`, /not a forecast for that pick/.test(rc.mine) && WELCOME_RESEARCH.wr_round.rows.every((x) => x.label.startsWith("NFL round")));
      }
    }
    // 3. The move sells only from the plan's list, floored at the league's cheapest pick (#988, #995).
    if (r.move && /\b(Sell|Shop)\b/.test(r.move.text) && !/^Pick a direction/.test(r.move.text)) {
      const named = [...r.move.text.matchAll(/(?:sell|Sell) ([A-Z][^(,.]+?) \(/g)].map((m) => m[1].trim());
      check(`${r.leagueName}: every sold player is on the plan's sell list`, named.length > 0 && named.every((n) => sellNames.has(n)), named.join(", "));
    }
    if (!sells.length && r.move) check(`${r.leagueName}: no sell when the plan sells nobody`, !/\b(Sell|Shop) /.test(r.move.text.replace(/sell it for a starter/, "")), r.move.text);
    // 4. The week: a bye or a finished season is said, not dropped.
    const st = l.playoff?.status.kind;
    if (st === "bye") check(`${r.leagueName}: bye is printed`, /This week: on a bye/.test(w.text), r.weekNote ?? "");
    if (st === "eliminated") check(`${r.leagueName}: season over is printed`, /season over here/.test(w.text));
    check(`${r.leagueName}: hero row prints the job, not the headline`, !!r.job && w.html.includes(r.job));
    // 5. Seed only for a team in the bracket (design-qa round 3 on #838).
    check(`${r.leagueName}: seed printed only for a bracket team`, /seed \d/.test(r.record ?? "") === (st === "alive" || st === "bye"), r.record ?? "");
    // 6. Your own 1st held by another team is marked on the strip, with its slot (design-qa round 3).
    const own = l.plan!.ownNextFirst;
    if (r.firsts && own?.holder && own.slot && own.season === r.firsts.season) {
      check(`${r.leagueName}: own 1st held elsewhere is shaded`, r.firsts.cells.some((c) => c.mine === "own" || (c.slot >= own.slot!.lo && c.slot <= own.slot!.hi)), JSON.stringify(own.slot));
      check(`${r.leagueName}: caption names the own 1st's slot`, r.firsts.caption.includes(`Your own 1st (${slotLabel(own.slot)} ${r.firsts.basis}) belongs to`), r.firsts.caption);
    }
  }
  // 7. A one-season row never reads "No lineup call" (design-qa round 3).
  check("one-season rows never print 'No lineup call'", !/No lineup call/.test(w.html) && !/No lineup call/.test(w.text));
  for (const l of built.leagues.filter((x) => x.kind !== "dynasty" && x.kind !== "keeper" && x.playoff?.status.kind === "eliminated")) {
    check(`${l.leagueName}: eliminated one-season league reads Season over`, new RegExp(`${l.leagueName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]{0,600}Season over`).test(w.html));
  }
  const { CARD_ORDER } = await import("../src/lib/email/welcome-read");
  const { MAX_HTML_BYTES } = await import("../src/lib/email/trade-desk/lint");
  // Many leagues: the compact steps keep a big account under the clip.
  {
    const many = Array.from({ length: 8 }, (_, k) => planLeagues.map((l) => ({ ...l, leagueId: `${l.leagueId}-${k}` }))).flat();
    const manyScouts = new Map([...scouts].flatMap(([id, sc]) => Array.from({ length: 8 }, (_, k) => [`${id}-${k}`, sc] as [string, typeof sc])));
    const big = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?u=x", mailingAddress: "1 Sample Street, Chicago, IL", leagues: many,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now, scouts: manyScouts, mapKey: KEY,
    });
    console.log(`  ${many.length} leagues: ${Buffer.byteLength(big.html, "utf8")} bytes`);
    check(`${many.length} dynasty leagues fit under the clip and lint clean`, Buffer.byteLength(big.html, "utf8") <= MAX_HTML_BYTES && big.lint.length === 0, big.lint.join(" | "));
    check(`${many.length} leagues: every league still named`, many.every((l) => big.text.includes(l.leagueName)));
  }
  // The approved mockup's contract holds on the mockup and on this render.
  {
    const { checkDesignContract } = await import("./design-contracts/check");
    const { WELCOME_CHARACTERIZE } = await import("./design-contracts/welcome-characterize");
    const { readFileSync } = await import("node:fs");
    const mock = checkDesignContract(readFileSync(WELCOME_CHARACTERIZE.mockup, "utf8"), WELCOME_CHARACTERIZE);
    check("design contract passes on the approved mockup", mock.length === 0, mock.join(" | "));
    const real = checkDesignContract(w.html, WELCOME_CHARACTERIZE);
    check("design contract passes on the real-league render", real.length === 0, real.join(" | "));
  }
  check("cards lead with buyers then builders, sellers, Middle last (mockup order)", reads.every((r, i) => i === 0 || CARD_ORDER.indexOf(reads[i - 1].plan.category) <= CARD_ORDER.indexOf(r.plan.category)));
  check(`under Gmail's clip (${MAX_HTML_BYTES} bytes)`, Buffer.byteLength(w.html, "utf8") <= MAX_HTML_BYTES, String(Buffer.byteLength(w.html, "utf8")));
  console.log(`  size ${Buffer.byteLength(w.html, "utf8")} bytes`);

  // 3. Email-safe.
  check("no inline SVG", !/<svg/i.test(w.html));
  check("no background shorthand", !/[";]\s*background:/.test(w.html));
  const buttonCells = [...w.html.matchAll(/<td([^>]*)><a href=/g)].map((m) => m[1]);
  check("every button cell has bgcolor", buttonCells.length > 0 && buttonCells.every((a) => /bgcolor=/.test(a)), String(buttonCells.length));
  check("no em dash", !w.html.includes("\u2014") && !w.text.includes("\u2014"));

  // 4. Into the product.
  for (const r of reads) {
    const coach = `/leagues/${encodeURIComponent(r.leagueId)}/coach?`;
    check(`${r.leagueName}: Coach link`, w.html.includes(coach) && /ask=What\+kind\+of\+team/.test(w.html));
  }

  // Each league alone.
  for (const l of built.leagues) {
    const one = compose([l]);
    check(`${l.leagueName} alone: lint clean`, one.lint.length === 0, one.lint.join(" | "));
    const isPlan = reads.some((r) => r.leagueId === l.leagueId);
    if (isPlan) check(`${l.leagueName} alone: one-team subject`, one.subject.startsWith(`${l.leagueName.trim()}: `), one.subject);
  }

  console.log(`welcome-characterize: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

function ordinalOf(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
