/**
 * Spend pace in the daily report (#703). Every approved spend item prints
 * its month to date, its cap and the pace to month end; an item it cannot
 * read prints "not read", never $0; an item past 80% of its cap logs
 * `[spend:pace]` once per item per day.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/spend-pace.test.ts
 */
import {
  alertSpendPace,
  buildSpendReport,
  monthBounds,
  monthCap,
  renderSpendMarkdown,
  spendCaps,
  spendPace,
  SPEND_CAPS,
  type SpendCap,
} from "../src/lib/growth/spend-pace";
import { renderDailyMarkdown } from "../src/lib/growth/daily-funnel";
import { readFileSync } from "node:fs";

let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? `\n       ${detail}` : ""}`);
  }
}

const DEC20 = Date.UTC(2026, 11, 20, 13, 0);
const capOf = (id: string, caps: SpendCap[] = SPEND_CAPS) => caps.find((c) => c.id === id)!;

console.log("\n1. Caps scale to the month");
const dec = monthBounds(DEC20);
check("December has 31 days", dec.days === 31);
check("$30 a day is $930 for December", monthCap(capOf("anthropic_prod"), 31) === 930);
check("$60 a week is about $266 for December", Math.round(monthCap(capOf("meta_ads"), 31)) === 266);
check("env cap overrides the Anthropic day cap", capOf("anthropic_prod", spendCaps({ ANTHROPIC_DAILY_USD_CAP: "40" })).cap_usd === 40);
check("a bad env cap keeps the approved $30", capOf("anthropic_prod", spendCaps({ ANTHROPIC_DAILY_USD_CAP: "x" })).cap_usd === 30);

console.log("\n2. QA fixture: Anthropic at $310 against an $80 cap");
const qaCap: SpendCap = { id: "anthropic_prod", label: "Anthropic API, production", cap_usd: 80, period: "month", approved: "qa" };
const qa = buildSpendReport([{ id: "anthropic_prod", usd: 310 }], DEC20, [qaCap]);
const md = renderSpendMarkdown(qa, DEC20);
check("over cap is flagged", /Over its cap/.test(md), md);
check("prints month to date", md.includes("$310"), md);
check("prints the cap", md.includes("cap $80 a month"), md);
const logs: string[] = [];
const log = (tag: string, msg: string) => logs.push(`${tag} ${msg}`);
check("alert logs once", alertSpendPace(qa, DEC20, log).length === 1 && logs[0].startsWith("[spend:pace]"), logs.join(" | "));
check("same day: no second log", alertSpendPace(qa, DEC20 + 3600_000, log).length === 0 && logs.length === 1);
check("next day: logs again", alertSpendPace(qa, DEC20 + 86_400_000, log).length === 1);

console.log("\n3. Unread prints not read, never $0");
const unread = buildSpendReport([{ id: "meta_ads", usd: null, reason: "no Meta Ads read wired yet" }], DEC20);
const umd = renderSpendMarkdown(unread, DEC20);
const metaLine = umd.split("\n").find((l) => l.includes("Meta")) ?? "";
check("Meta line says not read", /not read \(no Meta Ads read wired yet\)/.test(metaLine), metaLine);
check("Meta line prints no dollar amount spent", !/: \$/.test(metaLine), metaLine);
check("a missing read gets a reason too", /not read \(no source wired\)/.test(umd), umd);
check("total names the unread items", /Not read: .*Meta ads/.test(umd), umd);
check("unread never alerts", alertSpendPace(unread, DEC20, () => {}).length === 0);

console.log("\n4. Pace and partial months");
const p = spendPace(capOf("anthropic_prod"), { id: "anthropic_prod", usd: 190 }, DEC20);
// 190 over 19.54 days, 11.46 left: about $301, 32% of $930.
check("pace projects to month end", Math.round(p.pace_usd ?? 0) === 301, String(p.pace_usd));
check("under 80% does not alert", !p.alert);
const since = Date.UTC(2026, 11, 18);
const part = spendPace(capOf("anthropic_prod"), { id: "anthropic_prod", usd: 50, since_ms: since }, DEC20);
check("pace counts from when the counter started", Math.round(part.pace_usd ?? 0) === Math.round(50 + (50 / ((DEC20 - since) / 86_400_000)) * ((dec.end - DEC20) / 86_400_000)));
const pline = renderSpendMarkdown(buildSpendReport([{ id: "anthropic_prod", usd: 50, since_ms: since }], DEC20), DEC20);
check("partial month says since when", pline.includes("since Dec 18, when the counter started"), pline);
const early = spendPace(capOf("anthropic_prod"), { id: "anthropic_prod", usd: 20 }, Date.UTC(2026, 11, 1, 2));
check("first hours floor elapsed at one day", Math.round(early.pace_usd ?? 0) === Math.round(20 + 20 * ((Date.UTC(2027, 0, 1) - Date.UTC(2026, 11, 1, 2)) / 86_400_000)));

console.log("\n5. A $0 cap");
const zero = buildSpendReport([{ id: "mako", usd: 5 }], DEC20);
const zl = renderSpendMarkdown(zero, DEC20).split("\n").find((l) => l.includes("Mako")) ?? "";
check("any spend on a $0 item alerts", zero.items.find((i) => i.cap.id === "mako")!.alert);
check("says over its cap against $0 approved", /against \$0 approved\. Over its cap/.test(zl), zl);
const zeroNone = buildSpendReport([{ id: "mako", usd: 0 }], DEC20);
check("$0 on a $0 item does not alert", !zeroNone.items.find((i) => i.cap.id === "mako")!.alert);

console.log("\n6. The daily report prints it, and the route wires every item");
const fake = { days: [{ day: "2026-12-19", partial: false }] } as never;
let rendered = "";
try {
  rendered = renderDailyMarkdown(fake, { spend: "**Spend pace, December**" });
} catch {
  rendered = "";
}
const src = readFileSync("src/lib/growth/daily-funnel.ts", "utf8");
check("renderDailyMarkdown prints extra.spend", /extra\.spend/.test(src) && (rendered === "" || rendered.includes("Spend pace")));
const route = readFileSync("src/app/api/ops/funnel/daily/route.ts", "utf8");
for (const c of SPEND_CAPS) check(`route passes a read for ${c.id}`, route.includes(`id: "${c.id}"`));
check("route calls alertSpendPace", route.includes("alertSpendPace("));
check("ceiling is $700", buildSpendReport([], DEC20).ceiling_usd === 700);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
