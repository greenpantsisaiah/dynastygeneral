// Exit 0 when the captured Sleeper weeks fixture at <path> has the same stats
// and projections as the committed version (captured_at ignored), 1 otherwise.
// Used by capture-sleeper-weeks.yml and capture-snapshot.yml so a re-capture
// that only moves the timestamp never becomes a commit.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const path = process.argv[2];
let committed;
try {
  committed = JSON.parse(execFileSync("git", ["show", `HEAD:${path}`], { encoding: "utf8", maxBuffer: 64 << 20 }));
} catch {
  process.exit(1); // new file
}
const fresh = JSON.parse(readFileSync(path, "utf8"));
const body = (x) => JSON.stringify({ season: x.season, stats: x.stats, projections: x.projections });
process.exit(body(committed) === body(fresh) ? 0 : 1);
