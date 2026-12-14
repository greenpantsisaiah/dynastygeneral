/**
 * A fact true in two leagues is printed in both, and a manager's own team
 * name never trips the copy lint (2026-12-08 weekly brief send, incidents
 * #539 to #543).
 *
 *   npx tsx --tsconfig tsconfig.json evals/honest-repeats.test.ts
 *
 * The send logged "The picks are in place: 5 future 1sts through 2031." and
 * "At <2% to make the playoffs, Zay Flowers is worth more to them as a trade
 * chip." as repeated sentences and the repair cut the second copy, so the
 * second league lost its plan verdict and its seller reason. Each copy was
 * that league's own true fact. A third email flagged an exclamation point
 * that sat in an opponent's team name ("Lost 88.2-131.4 to <team>"), a name
 * the lint did not know to blank.
 *
 * Built on the committed real-league snapshot. The two-league case is the
 * same leagues repeated under new ids (as in brief-size.test.ts), so every
 * dynasty plan and every seller line honestly reads the same in two leagues.
 * The team-name case adds "!" to every other manager's Sleeper name.
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { isFactSentence, isHonestCrossLeagueRepeat, repeatedSentences, visibleText, lintDecisionItems, userSuppliedNames } = await import("../src/lib/email/trade-desk/lint");

  console.log("1. The rule");
  const facts = new Map([["The picks are in place: 5 future 1sts through 2031.", new Set(["a", "b"])], ["Keep playing your best lineup every week, no matter what.", new Set(["a", "b"])]]);
  check("a numbered fact in two leagues, printed twice, is honest", isHonestCrossLeagueRepeat("The picks are in place: 5 future 1sts through 2031.", 2, facts));
  check("the same fact printed a third time (a hero echo) is a repeat", !isHonestCrossLeagueRepeat("The picks are in place: 5 future 1sts through 2031.", 3, facts));
  check("a line with no number and no name is filler, never a league fact", !isFactSentence("Keep playing your best lineup every week, no matter what.", ["Jalen McMillan"]));
  check("a named move is a fact", isFactSentence("Add Jacoby Brissett, drop Jalen McMillan.", ["Jalen McMillan"]) && isFactSentence("The picks are in place: 5 future 1sts through 2031.", []));
  facts.delete("Keep playing your best lineup every week, no matter what.");
  check("a sentence no league owns is a repeat", !isHonestCrossLeagueRepeat("Send it before Thu Dec 10, 7:15 PM CT, the week 14 deadline.", 2, facts));
  const body = "The picks are in place: 5 future 1sts through 2031.\nKeep playing your best lineup every week, no matter what.\nThe picks are in place: 5 future 1sts through 2031.\nKeep playing your best lineup every week, no matter what.";
  check("repeatedSentences keeps the fact, still reports the filler", JSON.stringify(repeatedSentences(visibleText(body), facts)) === JSON.stringify(["Keep playing your best lineup every week, no matter what."]));
  check("without league facts both still report (old callers unchanged)", repeatedSentences(visibleText(body)).length === 2);

  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  let restore = installSnapshotFetch(snap);
  const { leagues: base, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  restore();
  console.warn = quiet.warn;
  console.error = quiet.error;

  const compose = (leagues: typeof base) => composeWeeklyBrief({
    ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week,
    seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
    unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?x=1", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now,
  });

  console.log("2. Two leagues, same facts (the plan leagues twice, real snapshot)");
  // Copies of the plan leagues only (every nested league id moved too, so claims and cards belong to the copy), so the email stays under the size limit and prints every plan in full.
  const twice = [...base, ...base.filter((l) => l.plan).map((l) => ({ ...(JSON.parse(JSON.stringify(l).split(l.leagueId).join(`${l.leagueId}9`)) as typeof l), leagueName: `${l.leagueName} 2` }))];
  const b = compose(twice);
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const model = buildTradeDeskModel({ ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", resultsWeek, leagues: twice, seasonStartDate: ns.season_start_date, now });
  check("the plans render in full (not shortened for size)", b.compacted.length === 0, b.compacted.join(" | "));
  const text = visibleText(b.html);
  const factRepairs = b.repaired.filter((s) => /\d/.test(s));
  check("the repair cuts no numbered fact a league prints in its own section", factRepairs.length === 0, factRepairs.slice(0, 3).join(" | "));
  const verdicts = (model.plans?.entries ?? []).map((e) => e.card.verdictLine).filter((v): v is string => !!v && /\d/.test(v));
  check("the two-league reader has plan verdicts to check", verdicts.length > 0, `${verdicts.length}`);
  const missing = [...new Set(verdicts)].filter((v) => text.split(v).length - 1 < verdicts.filter((x) => x === v).length);
  check("every league's plan verdict is printed (none cut as a repeat)", missing.length === 0, missing.slice(0, 2).join(" | "));
  const repeatLint = b.lint.filter((l) => /^sentence rendered twice|^item sentence repeated/.test(l));
  check("no repeat finding for facts true in two leagues", repeatLint.length === 0, repeatLint.join(" | "));
  check("the item lint agrees on the same items", lintDecisionItems(b.items, userSuppliedNames(model)).filter((l) => /repeated/.test(l)).length === 0);

  console.log("3. A team name with \"!\" never trips the lint (real snapshot)");
  const loud = JSON.parse(JSON.stringify(snap)) as typeof snap;
  for (const L of loud.leagues) {
    for (const u of L.users) {
      if (u.user_id === loud.user.user_id) continue;
      u.display_name = `${String(u.display_name ?? "team")}!`;
      const meta = (u.metadata ?? {}) as Record<string, unknown>;
      if (typeof meta.team_name === "string" && meta.team_name) meta.team_name = `${meta.team_name}!`;
      u.metadata = meta;
    }
  }
  console.warn = () => {};
  console.error = () => {};
  restore = installSnapshotFetch(loud);
  const { leagues: loudLeagues } = await buildBriefLeagues({ username: loud.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  restore();
  console.warn = quiet.warn;
  console.error = quiet.error;
  const l = compose(loudLeagues);
  const printed = visibleText(l.html).includes("!");
  check("the brief prints a team name with \"!\" (the case is exercised)", printed);
  const bang = l.lint.filter((x) => /exclamation/.test(x));
  check("no exclamation-point finding from a user's team name", bang.length === 0, bang.join(" | "));
  check("every league reports its managers for the lint", loudLeagues.every((x) => !x.week || (x.week.managers ?? []).length > 0));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
