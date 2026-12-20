// Writes the captured rubric signal tables one row per line, so a weekly
// refresh diffs by row. Refuses an empty player_signals table: a capture
// with no rows would silently put every test back on market-only values.
import { readFileSync, writeFileSync } from "node:fs";

const [src, out] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(src, "utf8"));
const players = raw.player_signals ?? [];
if (players.length === 0) {
  console.error("rubric signal capture: player_signals came back empty; not writing the fixture");
  process.exit(1);
}
const block = (name, rows) => `  "${name}": [\n${rows.map((r) => "    " + JSON.stringify(r)).join(",\n")}\n  ]`;
const body = [
  `  "captured_at": ${JSON.stringify(new Date().toISOString())}`,
  block("player_signals", players),
  block("team_signals", raw.team_signals ?? []),
  block("player_health", raw.player_health ?? []),
].join(",\n");
writeFileSync(out, `{\n${body}\n}\n`);
console.log(`rubric signals: ${players.length} players, ${(raw.team_signals ?? []).length} teams, ${(raw.player_health ?? []).length} health rows -> ${out}`);
