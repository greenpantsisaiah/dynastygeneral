/**
 * The sealed weekly read (scripts/sealed/build.mjs, sealed/team-read.cjs).
 * 1. The committed file runs with Node's own modules only: no repo code.
 * 2. An unapproved, missing or altered version is refused.
 * 3. On real leagues, in every phase, no line is empty, and missing player
 *    values stop the email instead of printing zeros.
 *   npx tsx evals/sealed-email.test.ts
 */
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { lineupChanges } from "../src/lib/email/sealed-read/build";
import { fingerprint, openSealed, readSealedFile } from "../src/lib/email/sealed-read/seal";
import { loadPlayoffWeekSnapshot, loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed++;
};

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

  const read = async (s: RealLeagueSnapshot, sleeperWeeks = true) => {
    const restore = installSnapshotFetch(s, { sleeperWeeks });
    try {
      // A fresh copy per read: player values are cached inside one.
      const copy = openSealed(bytes, version);
      if (!copy.ok) throw new Error(copy.reason);
      return await copy.read.buildTeamRead({ username: "izzydabomb", appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street", now: new Date(s.captured_at) });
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
  check("a drop is left to the reader", two?.text === "Bigsby for Charbonnet (out) by Thu 7:15 PM CT. Replace Tate (out) with free agent Devaughn Vele by Sun 12:00 PM CT, if you have a roster spot to spare.", two?.text);
  const contender = regular.ok ? regular.text.split("\n\n").find((x) => x.startsWith("The Final Countdown")) ?? "" : "";
  check("the 11-2 contender is told to win first too", /Win the title first\. Then sell/.test(contender), contender);
}

main()
  .then(() => {
    console.log(failed ? `${failed} failed` : "sealed email: all checks pass");
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
