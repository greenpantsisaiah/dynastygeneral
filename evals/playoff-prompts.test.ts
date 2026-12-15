/**
 * Coach starter prompts in the fantasy playoffs (#644): a team still in the
 * title race (alive or on a bye) gets playoff prompts and no offseason or
 * rookie-draft prompt; an eliminated team keeps today's list.
 */
import { seasonQuickPrompts } from "../src/lib/coach/season-prompts";

let failed = 0;
const check = (n: string, c: boolean, d?: string) => { if (!c) { failed++; console.log(`  x ${n}${d ? ` (${d})` : ""}`); } };
const OFFSEASON = /offseason|rookie draft|next year|next year's|lose the most value by August/i;

for (const kind of ["dynasty", "keeper", "redraft", "best_ball"] as const) {
  for (const bracket of ["alive", "bye"] as const) {
    for (const tradeOpen of [true, false]) {
      const p = seasonQuickPrompts({ kind, tradeOpen, bracket });
      check(`${kind}/${bracket}/${tradeOpen}: no offseason prompt`, !p.some((x) => OFFSEASON.test(x)), p.join(" | "));
      check(`${kind}/${bracket}: asks about the opponent and who to root against`, p.some((x) => /face/.test(x)) && p.some((x) => /root against/.test(x)));
    }
  }
  for (const bracket of ["eliminated", "consolation", null] as const) {
    const p = seasonQuickPrompts({ kind, tradeOpen: false, bracket });
    check(`${kind}/${bracket}: keeps today's prompts`, !p.some((x) => /root against/.test(x)));
  }
}
check("dynasty closed keeps the offseason prompt for an eliminated team", seasonQuickPrompts({ kind: "dynasty", tradeOpen: false, bracket: "eliminated" }).some((x) => /offseason/.test(x)));
console.log(failed ? `${failed} failed` : "playoff prompts: ok");
process.exit(failed ? 1 : 0);
