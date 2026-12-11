/**
 * Renders the /admin/growth "Activation and week-2 return" tables (#365) from
 * fixture rows, offline, with the app's compiled CSS, for QA screenshots. The
 * admin page reads production tables, so a cloud session cannot open it.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-admin-growth-cohorts.tsx <outDir>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { summarizeProductEvents, type CohortAccount, type ProductEventRead } from "../src/lib/growth/product-events";
import { CohortTable } from "../src/components/admin/cohort-table";

const now = Date.parse("2026-12-07T21:00:00Z");
const day = 86_400_000;
const accounts: CohortAccount[] = [];
const events: ProductEventRead[] = [];
let n = 0;
function cohort(signupMs: number, source: string, size: number, activated: number, returned: number, coach: number, brief: number) {
  for (let i = 0; i < size; i++) {
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    accounts.push({ id, created_at: new Date(signupMs).toISOString(), utm_source: source === "direct" ? null : source });
    if (i < activated) events.push({ created_at: new Date(signupMs + 3_600_000).toISOString(), user_id: id, event: "home_view", source: "direct" });
    if (i < returned) events.push({ created_at: new Date(signupMs + 9 * day).toISOString(), user_id: id, event: "league_view", source: "email_brief" });
    if (i < brief) events.push({ created_at: new Date(signupMs + 2 * day).toISOString(), user_id: id, event: "email_open_click", source: "email_brief" });
    if (i < coach) events.push({ created_at: new Date(signupMs + 5 * 3_600_000).toISOString(), user_id: id, event: "coach_turn", source: null });
  }
}
cohort(now - 2 * day, "meta", 9, 6, 0, 2, 3);
cohort(now - 3 * day, "direct", 4, 3, 0, 1, 1);
cohort(now - 9 * day, "reddit", 5, 4, 2, 2, 3);
cohort(now - 10 * day, "direct", 3, 2, 1, 0, 1);
cohort(now - 17 * day, "direct", 6, 4, 3, 2, 4);

async function main() {
  const outDir = process.argv[2] ?? "render-out";
  mkdirSync(outDir, { recursive: true });
  const cssIn = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  const css = (await postcss([tailwind({ base: process.cwd() })]).process(cssIn, { from: join(process.cwd(), "src/app/globals.css") })).css;
  const s = summarizeProductEvents(events, accounts, now);
  const body = renderToStaticMarkup(
    <section className="mx-auto max-w-5xl px-4 py-8">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">Activation and week-2 return.</h2>
      <p className="mt-2 text-xs text-muted">Fixture rows (render for QA), not production data.</p>
      <CohortTable title="By signup week" rows={s.weeks} showSource={false} />
      <CohortTable title="By signup week and source" rows={s.bySource} showSource />
    </section>,
  );
  writeFileSync(join(outDir, "admin-growth-cohorts.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground">${body}</body></html>`);
  console.log(join(outDir, "admin-growth-cohorts.html"));
}
main();
