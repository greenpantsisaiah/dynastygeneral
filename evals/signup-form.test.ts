/**
 * Homepage signup form on a phone (issue #487, 2026-12-07).
 *
 * launch-test-1 (Meta, phones inside the Facebook app browser): 30 visits,
 * 6 form starts, 0 submits, while visitors from other channels submitted
 * 13 of 21 starts. At a 390x664 screen the default hero put the signup
 * button at 716px, below the screen, and the form relied on the browser's
 * "fill out this field" bubble. This locks the fixes:
 *   1. The phone hero is the one-line subhead (flag landing_hero_short_sub on).
 *   2. The form checks its own fields and prints the fix under the button.
 *   3. A tap on the button is counted before the field check, so the daily
 *      report separates "stopped by a field" from "never tapped".
 *   4. The form scrolls itself above the keyboard on first focus (phones).
 *   5. The email placeholder fits a 390px field.
 * Run: npm run test:signup-form
 */
import { readFileSync } from "node:fs";
import { signupFieldProblem } from "../src/lib/growth/signup-fields";
import { FLAGS } from "../src/lib/flags/registry";
import { HERO_SUBHEAD_SHORT } from "../src/lib/landing/season-lead";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const form = readFileSync("src/components/landing/brief-signup-form.tsx", "utf8");

console.log("\n1. phone hero");
check("landing_hero_short_sub is on for everyone", FLAGS.landing_hero_short_sub.rollout[0] === 100);
// Council 5-second test (docs/team/council/runs/2026-12-07-expm1.md): the line
// must say what the product does, not only ask for a username (6/10 vs 10/10).
const hero = readFileSync("src/components/landing/hero.tsx", "utf8");
const phoneSub = hero.slice(hero.indexOf("shortPhoneSub ? ("), hero.indexOf(") : null}"));
// The line lives in HERO_SUBHEAD_SHORT by season (#903); both say what the product does.
check("phone subhead says what the product does", /HERO_SUBHEAD_SHORT\[season\]/.test(phoneSub) && /Advice on picks, trades and lineups/.test(HERO_SUBHEAD_SHORT.in_season) && /What kind of team you built/.test(HERO_SUBHEAD_SHORT.offseason), phoneSub.replace(/\s+/g, " ").slice(0, 160));

console.log("\n2. field check");
const ok = { email: "a@b.co", sleeper_username: "someone" };
check("both fields fine: no message", signupFieldProblem(ok) === null);
check("missing username is named", /Sleeper username/.test(signupFieldProblem({ ...ok, sleeper_username: " " }) ?? ""));
check("missing email is named", /email/.test(signupFieldProblem({ ...ok, email: "" }) ?? ""));
check("both missing names both", /username and email/.test(signupFieldProblem({ email: "", sleeper_username: "" }) ?? ""));
check("half an email is caught", signupFieldProblem({ ...ok, email: "someone@gmail" }) !== null);
check("form opts out of the browser bubble", /\bnoValidate\b/.test(form));
check("form prints the field message", form.includes("signupFieldProblem(") && /role="alert"/.test(form));
for (const m of [signupFieldProblem({ email: "", sleeper_username: "" }), signupFieldProblem({ ...ok, email: "x" })]) {
  check(`no em dash or exclamation: ${m}`, !!m && !/[—!]/.test(m));
}

console.log("\n3. a tap counts before the check");
const submit = form.slice(form.indexOf("async function onSubmit"));
check(
  "signup_submit beacon fires before the field check",
  submit.indexOf('beacon("signup_submit")') > 0 && submit.indexOf('beacon("signup_submit")') < submit.indexOf("signupFieldProblem("),
);

console.log("\n4. above the keyboard");
check("first focus keeps the form in view", /keepFormInView\(formRef\.current\)/.test(form) && /scrollIntoView/.test(form));

console.log("\n5. placeholder fits");
const ph = [...form.matchAll(/placeholder="([^"]+)"/g)].map((m) => m[1]);
check("no placeholder longer than 24 characters", ph.length >= 2 && ph.every((p) => p.length <= 24), ph.join(" | "));

console.log("\n6. reviewer follow-ups (#489)");
// The line lives in season-lead.ts since #808 (in-season and offseason wording).
const seasonLead = readFileSync("src/lib/landing/season-lead.ts", "utf8");
check("the form says what the email is for", /id="email-use"/.test(form) && /\{EMAIL_USE\[season\]\}/.test(form) && /\$\{GAME_DAY_WEEKDAY\} lineup email and Tuesday brief/.test(seasonLead));
check("typing clears the field message", /onInput=\{\(\) => \{[\s\S]*?setState\(\{ kind: "idle" \}\)/.test(form));

console.log(`\nsignup-form: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
