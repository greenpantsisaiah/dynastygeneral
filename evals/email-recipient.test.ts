/**
 * Incident #445 (2026-12-06): the game-day send logged a Resend
 * validation_error ("Invalid `to` field ... domains like example.com") for an
 * account that signed up with an example.com address, and the weekly brief,
 * welcome and sign-in link would refuse it the same way. One rule
 * (isDeliverableAddress) now gates every send to a user, and this suite
 * fails any new user send that skips it.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isDeliverableAddress } from "../src/lib/email/recipient";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("isDeliverableAddress");
for (const bad of ["fan@example.com", "Fan@Example.COM", "a@mail.example.org", "a@example.net", "a@league.test", "a@x.invalid", "a@box.localhost", "a@foo.example", "nobody", "@example.com", "a@", "a@localhost", null, undefined, ""]) {
  check(`refuses ${JSON.stringify(bad)}`, isDeliverableAddress(bad as string | null | undefined) === false);
}
for (const good of ["isaiah+dgtest@nextupleader.com", "delivered+council@resend.dev", "someone@gmail.com", "a@example.co", "a@notexample.com", "a@sub.domain.io"]) {
  check(`accepts ${good}`, isDeliverableAddress(good) === true);
}

console.log("every send to a user goes through the rule");
// Sends whose recipient is a user's own address. Admin-only sends (ops
// alerts, feedback to the team inbox, the admin welcome preview) are listed
// as exempt; a new emails.send() file must land in one of the two lists.
const USER_SENDS = [
  "src/app/api/cron/weekly-brief/route.ts",
  "src/app/api/cron/game-day/route.ts",
  "src/lib/email/welcome-send.ts",
  "src/lib/email/welcome-resend.ts",
  "src/lib/auth/signin-link.ts",
  "src/lib/email/aar-notify.ts",
];
const ADMIN_SENDS = ["src/lib/ops/alert.ts", "src/lib/billing/money-alert.ts", "src/lib/email/feedback-notify.ts", "src/app/api/admin/welcome-preview/route.ts"];
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}
const root = process.cwd();
const senders = walk(join(root, "src"))
  .filter((p) => /emails\.send\(/.test(readFileSync(p, "utf8")))
  .map((p) => p.slice(root.length + 1));
for (const f of senders) {
  check(`${f} is classified as a user or admin send`, USER_SENDS.includes(f) || ADMIN_SENDS.includes(f));
}
for (const f of USER_SENDS) {
  const src = readFileSync(join(root, f), "utf8");
  check(`${f} checks isDeliverableAddress before sending`, /isDeliverableAddress\(/.test(src));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
