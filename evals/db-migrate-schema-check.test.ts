/**
 * scripts/ops/db-migrate.sh must never record a migration as applied while
 * the tables it creates are missing, and must fail loudly when a ledger row's
 * tables are gone.
 *
 * Incident #401 / #402 (2026-12-04): play_commitments and play_dismissals
 * (0017) were never created in production. The app logged "Could not find the
 * table" 56 times over a week. The migrate job's baseline step would have
 * recorded 0017 as applied without running it, burying the gap for good.
 *
 * No network and no database: a stub `psql` on PATH keeps the ledger and the
 * live table list in two files. Verified against a real Postgres 16 by hand
 * (PR description). Run: npm run test:db-migrate-schema-check
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`ok   ${name}`);
  else { failed++; console.error(`FAIL ${name} ${detail}`); }
}

// 1. The table parser.
function tables(sql: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "mt-"));
  const f = join(dir, "x.sql");
  writeFileSync(f, sql);
  const r = spawnSync("python3", ["-I", "scripts/ops/migration-tables.py", f], { encoding: "utf8" });
  return r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t")[1]);
}
check("0017 creates both play tables",
  JSON.stringify(tables(readFileSync("supabase/migrations/0017_play_commitments.sql", "utf8")))
    === JSON.stringify(["play_commitments", "play_dismissals"]));
check("bare, public, quoted and upper case names",
  JSON.stringify(tables(`create table a (x int);\nCREATE TABLE IF NOT EXISTS public.B (x int);\ncreate table "public"."c" (x int);`))
    === JSON.stringify(["a", "b", "c"]));
check("comments ignored", tables(`-- create table nope (x int);\n/* create table nope2 */`).length === 0);
check("other schemas ignored", tables(`create table auth.users (id uuid);`).length === 0);

// 2. The job, end to end, against a stub psql.
const work = mkdtempSync(join(tmpdir(), "dbm-"));
const bin = join(work, "bin");
const mig = join(work, "mig");
mkdirSync(bin); mkdirSync(mig);
const ledger = join(work, "ledger");
const live = join(work, "live");
writeFileSync(join(mig, "0001_base.sql"), "create table if not exists public.profiles (id int);\n");
copyFileSync("supabase/migrations/0017_play_commitments.sql", join(mig, "0017_play_commitments.sql"));
const stub = `#!/usr/bin/env bash
# Stub psql: ledger rows and live tables live in files.
L="${ledger}"; T="${live}"; touch "$L" "$T"
args=("$@"); file=""; sqls=()
for ((i=0;i<\${#args[@]};i++)); do
  case "\${args[$i]}" in
    -f) file="\${args[$((i+1))]}";;
    -c) sqls+=("\${args[$((i+1))]}");;
  esac
done
if [ -n "$file" ]; then python3 -I "${process.cwd()}/scripts/ops/migration-tables.py" "$file" | cut -f2 >> "$T"; fi
for s in "\${sqls[@]}"; do
  case "$s" in
    *"select filename"*) while read -r f; do [ -n "$f" ] && echo "$f|$(sha256sum "${mig}/$f" | cut -d' ' -f1)"; done < "$L";;
    *information_schema*) cat "$T";;
    *"insert into public.dg_applied_migrations"*) echo "$s" | grep -oE "'[0-9]{4}_[^']+\\.sql'" | tr -d "'" >> "$L";;
  esac
done
exit 0
`;
writeFileSync(join(bin, "psql"), stub);
chmodSync(join(bin, "psql"), 0o755);

function run(mode: string) {
  return spawnSync("bash", ["scripts/ops/db-migrate.sh"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      SUPABASE_DB_URL: "postgresql://u:pw@db.example.com:5432/postgres",
      MIGRATIONS_DIR: mig,
      MODE: mode,
    },
  });
}

// Production on 2026-12-04: profiles exists (applied by hand), 0017 never ran.
writeFileSync(live, "profiles\n");
writeFileSync(ledger, "");
const b = run("baseline");
const led1 = readFileSync(ledger, "utf8");
check("baseline exits 0", b.status === 0, b.stdout + b.stderr);
check("baseline records the file whose tables exist", led1.includes("0001_base.sql"), led1);
check("baseline does NOT record 0017 while its tables are missing", !led1.includes("0017_play_commitments.sql"), led1);
check("baseline says why", /NOT recorded: 0017_play_commitments\.sql \(tables missing: play_commitments play_dismissals\)/.test(b.stdout), b.stdout);

const a = run("apply");
check("apply exits 0", a.status === 0, a.stdout + a.stderr);
check("apply runs 0017", a.stdout.includes("applied: 0017_play_commitments.sql"), a.stdout);
check("0017 tables now live", readFileSync(live, "utf8").includes("play_dismissals"));

// A ledger row whose tables are gone fails the job (opens an incident).
writeFileSync(live, "profiles\nplay_commitments\n");
const c = run("check");
check("check fails on drift", c.status === 1, c.stdout);
check("drift line names the missing table", /DRIFT: 0017_play_commitments\.sql .*play_dismissals/.test(c.stdout), c.stdout);

// A clean database passes check.
writeFileSync(live, "profiles\nplay_commitments\nplay_dismissals\n");
const ok = run("check");
check("check passes when every ledger table exists", ok.status === 0, ok.stdout + ok.stderr);

if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log("\nall db-migrate schema checks passed");
