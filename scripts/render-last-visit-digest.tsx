/**
 * Renders the league page's last-visit digest for two rosters in one real
 * league (issue #216, PR #680): your own team after a visit, then another
 * manager's team read with your fingerprint cookie. The cookie belongs to
 * your roster, so the other-manager view gets no prior and no digest.
 *
 * Roster ids and names come from the committed real-league snapshot; the
 * fingerprint values are staged (a snapshot has no cookie). The delta and
 * the line go through computeLastVisitDelta / composeDigestLine /
 * priorForRoster, and the markup is the real LastVisitDigest component.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-last-visit-digest.tsx <out.html> [--css=path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";

async function main() {
  const out = process.argv[2] ?? "digest.html";
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const entry = snap.leagues.find((e) => e.league.name.includes("Dynasty Disasters"))!;
  const leagueId = entry.league.league_id;
  const { LastVisitDigest } = await import("../src/components/league/last-visit-digest");
  const { computeLastVisitDelta, composeDigestLine } = await import("../src/lib/last-visit/diff");
  const { priorForRoster, cookieNameFor } = await import("../src/lib/last-visit/cookie");
  const me = entry.rosters.find((r) => r.owner_id === snap.user.user_id)!;
  const other = entry.rosters.find((r) => r.roster_id !== me.roster_id && r.owner_id)!;
  const label = (r: Record<string, unknown>) => {
    const u = entry.users.find((x) => x.user_id === r.owner_id) as { display_name?: string; metadata?: { team_name?: string } } | undefined;
    return `${u?.metadata?.team_name ?? "Roster " + r.roster_id} (${u?.display_name ?? "?"})`;
  };
  const NOW = Date.parse("2026-12-13T15:00:00Z");
  // Your cookie, written 3 hours ago while you viewed your own roster.
  const fp = { v: 1 as const, ts: new Date(NOW - 3 * 3_600_000).toISOString(), roster_id: me.roster_id as number, total_picks_made: 300, standing_call_id: "prev", ev_bank_total: null, my_roster_size: 25, my_position_counts: { RB: 5, WR: 7 }, my_league_rank: 6 };
  const now = { timestamp_ms: NOW, total_picks_made: 300, standing_call_id: "next", ev_bank_total: -65.9, my_roster_size: 25, my_position_counts: { RB: 6, WR: 7 }, my_league_rank: 4, draft_complete: true };
  const panel = (rosterId: number, who: Record<string, unknown>, note: string) => {
    const prior = priorForRoster(fp, rosterId);
    const delta = computeLastVisitDelta({ prior, now });
    const line = composeDigestLine(delta);
    const chips: string[] = [];
    if (delta.league_rank_delta) chips.push(`${delta.league_rank_delta < 0 ? "↑" : "↓"}${Math.abs(delta.league_rank_delta)} since last visit (league rank)`);
    for (const [p, d] of Object.entries(delta.position_count_deltas)) chips.push(`${p} ${d! > 0 ? "+" : ""}${d} since last visit`);
    const digest = renderToStaticMarkup(<LastVisitDigest digestLine={line} disruptionAcknowledgment={null} />);
    return `<section class="mt-6 rounded-lg border border-border-strong bg-surface p-4">
<p class="font-mono text-[11px] uppercase tracking-wider text-muted-2">Dynasty Disasters · viewing ${label(who)}</p>
<p class="mt-1 text-xs text-muted">${note} Cookie: ${cookieNameFor(leagueId, rosterId)}</p>
${digest || '<p class="mt-3 text-sm text-muted">No digest line.</p>'}
<p class="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-success">${chips.length ? chips.join(" · ") : '<span class="text-muted">No since-last-visit marks.</span>'}</p>
</section>`;
  };
  const body = panel(me.roster_id as number, me, "Your team, read with your own cookie.") + panel(other.roster_id as number, other, "Another manager, read with the same browser. Your cookie is for your roster, so it is no prior here.");
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`);
}
main().catch((e) => { console.error(e); process.exit(1); });
