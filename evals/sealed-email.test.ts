/**
 * The sealed weekly read (scripts/sealed/build.mjs, sealed/team-read.cjs).
 * 1. The committed file runs with Node's own modules only: no repo code.
 * 2. An unapproved, missing or altered version is refused.
 * 3. On real leagues, in every phase, no line is empty, and missing player
 *    values stop the email instead of printing zeros.
 *   npx tsx evals/sealed-email.test.ts
 */
import { execFileSync } from "node:child_process";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { loadLineupDesk } from "../src/lib/decisions/week-decisions";
import { callTail, lineupChanges } from "../src/lib/email/sealed-read/build";
import { fingerprint, openSealed, readSealedFile } from "../src/lib/email/sealed-read/seal";
import { loadOr39Snapshot, loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed++;
};

const SITE_WEEKS: Array<[string, () => RealLeagueSnapshot]> = [["Dec 12", loadRegularSeasonSnapshot], ["Dec 15", loadPlayoffWeekSnapshot], ["Dec 19", loadOr39Snapshot], ["the live capture", () => loadRealLeagueSnapshot("izzydabomb", { allowStale: true })]];

/** Child process: the lineup rows /home shows for one snapshot. */
async function printSite(name: string) {
  const snap = SITE_WEEKS.find(([n]) => n === name)![1]();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const desk = await loadLineupDesk({ username: "izzydabomb", season: String(snap.nfl_state.season), week: Number(snap.nfl_state.week), logTag: "eval", now: new Date(snap.captured_at) });
  console.log(`SITE ${JSON.stringify([...(desk?.rows ?? []), ...(desk?.settledRows ?? [])].map(({ leagueName, verdict }) => ({ leagueName, verdict })))}`);
}

async function main() {
  const bytes = readSealedFile();
  const version = fingerprint(bytes);
  check("no approval on record is refused", !openSealed(bytes, null).ok);
  const changed = Buffer.from(bytes.toString("utf8").replace("Win the title first", "Win the title now"));
  check("the altered copy differs", !changed.equals(bytes));
  const tampered = openSealed(changed, version);
  check("a copy with one phrase changed is refused", !tampered.ok && tampered.reason === "not_approved");
  const opened = openSealed(bytes, version);
  check("the approved copy opens", opened.ok);
  if (!opened.ok) process.exit(1);

  const read = async (s: RealLeagueSnapshot, sleeperWeeks = true, username = "izzydabomb") => {
    const restore = installSnapshotFetch(s, { sleeperWeeks });
    try {
      // A fresh copy per read: player values are cached inside one.
      const copy = openSealed(bytes, version);
      if (!copy.ok) throw new Error(copy.reason);
      return await copy.read.buildTeamRead({ username, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street", now: new Date(s.captured_at) });
    } finally {
      restore();
    }
  };
  const playoffs = await read(loadPlayoffWeekSnapshot());
  check("playoff week renders", playoffs.ok);
  if (playoffs.ok) {
    check("five dynasty teams", playoffs.model.cards.length === 5, String(playoffs.model.cards.length));
    check("nothing empty or broken prints", !/undefined|NaN|\[object|\u2014/.test(playoffs.html + playoffs.text));
    check("under Gmail's cut-off", Buffer.byteLength(playoffs.html) < 95_000);
    check("no picture is loaded from outside", !/<img/i.test(playoffs.html));
    check("a team knocked out is told so", /season over here/.test(playoffs.text));
    check("a contender still playing wins first, sells after", /Win the title first\. Then sell/.test(playoffs.text));
    check("no pitch", !/Founder Pro|\$\d/.test(playoffs.text));
  }
  const regular = await read(loadRegularSeasonSnapshot());
  const empty = structuredClone(loadPlayoffWeekSnapshot());
  for (const k of Object.keys(empty.fantasycalc)) empty.fantasycalc[k] = [];
  const none = await read(empty);
  check("no player values, no email", !none.ok && none.reason === "player_values_missing");
  const blind = await read(loadPlayoffWeekSnapshot(), false);
  check("no weekly projections, no email", !blind.ok && blind.reason === "projections_missing");
  check("never names a player to drop", ![playoffs, regular].some((r) => r.ok && /\bdrop(ping)?\b/i.test(r.text)));
  const two = lineupChanges("Make 2 changes: start Bigsby for Charbonnet (out) by Thu 7:15 PM CT. Then replace Tate (out) with free agent Devaughn Vele, dropping Tyjae Spears, by Sun 12:00 PM CT. If Warren is ruled out Sun 10:30 AM CT, start Raridon.");
  check("a drop is left to the reader", two?.text === "Bigsby for Charbonnet (out) by Thu 7:15 PM CT. Replace Tate (out) with free agent Devaughn Vele by Sun 12:00 PM CT, if you have a roster spot to spare. If Warren is ruled out Sun 10:30 AM CT, start Raridon.", two?.text);
  const tail = callTail(" If Warren is ruled out Sun 10:30 AM CT, pick up free agent A. Raridon (NYG TE), dropping Marvin Harrison Jr. (no projected points in his next 2 weeks), and start A. Raridon. Auto-subs are on here, so Sleeper can swap in a bench player if he is ruled inactive.");
  check("nor in a backup", tail === "If Warren is ruled out Sun 10:30 AM CT, pick up free agent A. Raridon (NYG TE), if you have a roster spot to spare, and start A. Raridon. Auto-subs are on here.", tail);

  // The email and the site give one call: every backup, check, auto-sub note and blind spot on the site's own row is in the email.
  for (const [name, snap] of SITE_WEEKS) {
    const got = await read(snap());
    // The site's rows come from a fresh process: its player and schedule caches hold one week at a time.
    const out = execFileSync(process.execPath, [...process.execArgv, __filename, name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const rows = JSON.parse(out.slice(out.lastIndexOf("SITE ") + 5)) as Array<{ leagueName: string; verdict: string }>;
    const must = rows.flatMap((r) => (r.verdict.match(/If [^:]+? is ruled out [^.]+?, start [^.]+\.|Check .+? after inactives[^.]*\.|Auto-subs are on|Blind spot: .+?does not weigh that\./g) ?? []).map((x) => ({ league: r.leagueName, x })));
    const lost = got.ok ? must.filter(({ league, x }) => !(got.model.cards.find((c) => c.leagueName === league)?.week?.text ?? got.model.oneSeason.find((o) => o.name === league)?.text ?? "").includes(x)) : must;
    check(`${name}: no backup, check, auto-sub note or blind spot is cut (${must.length} on the site)`, got.ok && must.length > 0 && lost.length === 0, JSON.stringify(lost));
    check(`${name}: a consolation game is never "does not count"`, got.ok && !/does not count/.test(got.text));
  }
  // #1110: the sealed copy carries the backup-QB fix. Milton is Philadelphia's QB3 with no projection; McKee is its QB1.
  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const seat = (name: string): RealLeagueSnapshot => {
    const u = base.leagues.flatMap((l) => l.users as unknown as Array<{ user_id: string; display_name: string }>).find((x) => x.display_name === name)!;
    return { ...base, user: { ...base.user, user_id: u.user_id, username: name, display_name: name }, leagues: base.leagues.filter((l) => l.rosters.some((r) => r.owner_id === u.user_id)) };
  };
  const milton = await read(seat("bourbonbandit69"), true, "bourbonbandit69");
  check("a backup QB who won't play is swapped for the starter on the bench", milton.ok && /Tanner McKee over Joe Milton/.test(milton.text), milton.ok ? milton.text : milton.reason);
  const murray = await read(seat("topspotpro"), true, "topspotpro");
  check("a backup QB who won't play is never told to start", murray.ok && /Dotson over Thomas Jr\./.test(murray.text) && !/Murray (over|for)/.test(murray.text), murray.ok ? murray.text : murray.reason);
  const contender = regular.ok ? regular.text.split("\n\n").find((x) => x.startsWith("The Final Countdown")) ?? "" : "";
  check("the 11-2 contender is told to win first too", /Win the title first\. Then sell/.test(contender), contender);
}

(process.argv[2] ? printSite(process.argv[2]).then(() => process.exit(0)) : main())
  .then(() => {
    console.log(failed ? `${failed} failed` : "sealed email: all checks pass");
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
