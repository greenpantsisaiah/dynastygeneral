/**
 * The Send now result page (Isaiah, 2026-12-05: "frankly I cannot tell if it
 * did or didn't send"). The page titled every run "Sent" and listed counts.
 * Now the title is the verdict in numbers and each group that still needs the
 * email gets one plain line saying what happens next.
 */
import { readFileSync } from "node:fs";
import { sendNowResultView } from "../src/lib/email/send-now-result";

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok" : "FAIL"}  ${name}${ok || !detail ? "" : `: ${detail}`}`);
};

// His exact run: 20 sent, 1 failed, 1 held by the lineup-link check.
const his = sendNowResultView({ sent: 20, failed: 1, lint_blocked: 1, skipped: 0, lint_reasons: { 'lineup button "Fix Dynasty Equity Inclusion lineup" does not say which league it opens': 1 } });
check("12-05 run: title is the verdict in numbers", his.title === "Sent to 20 of 22", his.title);
check("12-05 run: status says it sent and how many are left", his.status === "Sent, 2 still to go", his.status);
check("12-05 run: first line says how many still need it", his.lines[0] === "2 people still need it.", his.lines[0]);
check("12-05 run: the failed person gets a retry line", his.lines.some((l) => /^1 person: the mail service did not take the email\. Tap the button below/.test(l)));
check("12-05 run: the held person gets a plain line, not the check's wording", his.lines.some((l) => /^1 person: held by the content check, so nothing wrong went out/.test(l)) && !his.lines.some((l) => /lineup button/.test(l)));
check("12-05 run: the check's wording is kept as detail", his.details.length === 1 && his.details[0].count === 1);
check("12-05 run: retry button names who it reaches", his.retry === "Send to the 1 person it missed", String(his.retry));

const clean = sendNowResultView({ sent: 22, skipped: 3 });
check("clean run: says everyone got it", clean.title === "Sent to everyone (22)" && clean.status === "Done" && clean.retry === null, JSON.stringify(clean));
check("clean run: skipped people are explained", clean.lines.some((l) => /3 people already had it or opted out/.test(l)));

const again = sendNowResultView({ sent: 0, skipped: 22 });
check("second tap: says nothing new to send and nobody got two", again.title === "Nothing new to send" && /Nobody was emailed twice/.test(again.lines[0]), JSON.stringify(again));

const none = sendNowResultView({ sent: 0, failed: 3 });
check("all failed: never reads as sent", none.title === "Sent to 0 of 3" && none.status === "Not sent yet", JSON.stringify(none));

const late = sendNowResultView({ sent: 15, deferred: 7 });
check("ran out of time: retry button covers the rest", late.retry === "Send to the 7 people it missed" && late.lines.some((l) => /ran out of time/.test(l)));

const words = [his, clean, again, none, late].flatMap((v) => [v.title, v.status, ...v.lines, v.retry ?? ""]).join(" ");
check("no em dash in any line", !words.includes("—"));

const route = readFileSync(new URL("../src/app/api/email/send-now/route.ts", import.meta.url), "utf8");
check("route renders the page from sendNowResultView", route.includes("sendNowResultView(result)") && !/held by the content check\./.test(route));

if (failed) {
  console.error(`${failed} send-now-result check(s) failed`);
  process.exit(1);
}
console.log("all send-now-result checks passed");
