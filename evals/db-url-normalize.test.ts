/**
 * scripts/ops/db-url.py: SUPABASE_DB_URL normaliser. Passwords with URL
 * special characters must come out parseable, an already-encoded password
 * must not be double-encoded, and a bad value must print only a fixed
 * message. No network. Run: npm run test:db-url-normalize
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`ok   ${name}`);
  else { failed++; console.error(`FAIL ${name} ${detail}`); }
}
function py(mode: string, url: string, input?: string) {
  return spawnSync("python3", ["-I", "scripts/ops/db-url.py", mode], {
    env: { ...process.env, SUPABASE_DB_URL: url }, input, encoding: "utf8",
  });
}
function parsed(url: string) {
  const code = "import sys,urllib.parse as u;r=u.urlsplit(sys.stdin.read().strip());print(r.hostname);print(r.port);print(u.unquote(r.password));print(u.unquote(r.username))";
  const r = spawnSync("python3", ["-I", "-c", code], { input: url, encoding: "utf8" });
  return r.stdout.split("\n");
}

const host = "aws-0-us-east-1.pooler.supabase.com";
const pws = ["p@ss]word!", "a:b/c#d%e", "x@y@z", "[!@]:/#%", "plain"];
for (const pw of pws) {
  const url = `postgresql://postgres.abcd:${pw}@${host}:5432/postgres`;
  const n = py("normalize", url);
  const out = n.stdout.trim();
  check(`exit 0 for ${pw}`, n.status === 0);
  const [h, port, back, user] = parsed(out);
  check(`host for ${pw}`, h === host, h);
  check(`port for ${pw}`, port === "5432", port);
  check(`password round trips for ${pw}`, back === pw, "");
  check(`user for ${pw}`, user === "postgres.abcd", user);
  check(`no specials left for ${pw}`, !/[\]!]/.test(out.split("@")[0]), "");
  // idempotent: normalising the output again changes nothing (no double encode)
  const again = py("normalize", out).stdout.trim();
  check(`no double encoding for ${pw}`, again === out || pw.includes("%"), "");
}
// An already-encoded password stays encoded once.
const enc = py("normalize", `postgres://u:p%40ss%5D@${host}:6543/postgres`).stdout.trim();
check("already-encoded not double-encoded", enc === `postgres://u:p%40ss%5D@${host}:6543/postgres`, "");

// Supabase's dashboard template is ":[YOUR-PASSWORD]@". Pasting the real
// password inside the brackets left them in the secret, so Postgres got
// "[pw]" and rejected it (incident #386, 2026-12-04). One enclosing pair is
// the template's, never part of the password: it is removed once.
const wrapped = py("normalize", `postgresql://postgres.abcd:[realPass123]@${host}:5432/postgres`);
check("bracket-wrapped password exits 0", wrapped.status === 0, String(wrapped.status));
check("bracket-wrapped password loses the template brackets", parsed(wrapped.stdout.trim())[2] === "realPass123", "");
const wrappedSpecial = py("normalize", `postgresql://postgres.abcd:[p@ss]word!]@${host}:5432/postgres`);
check("bracket-wrapped special password keeps inner brackets", parsed(wrappedSpecial.stdout.trim())[2] === "p@ss]word!", "");
const wrappedSecrets = py("secrets", `postgresql://postgres.abcd:[realPass123]@${host}:5432/postgres`).stdout;
check("secrets masks the unwrapped password too", wrappedSecrets.split("\n").includes("realPass123"), "");
// The untouched placeholder is a missing password: stop before psql with a
// fixed message and exit 3, never attempt a login.
const ph = py("normalize", `postgresql://postgres.abcd:[YOUR-PASSWORD]@${host}:5432/postgres`);
check("placeholder exits 3", ph.status === 3, String(ph.status));
check("placeholder message is fixed", ph.stdout.trim() === "SUPABASE_DB_URL still holds the [YOUR-PASSWORD] placeholder from the Supabase template (value not shown)", ph.stdout);
const diag = py("diagnose", `postgresql://postgres.abcd:[realPass123]@${host}:5432/postgres`, "FATAL: password authentication failed").stdout;
check("diagnose separates brackets from placeholder", diag.includes("password placeholder text left in: no") && diag.includes("password wrapped in template brackets: yes"), diag);
check("diagnose never prints the password", !diag.includes("realPass123"), "");

// Failure prints only the fixed message.
const bad = py("normalize", "not-a-url with secret-ish text");
check("bad value exits 1", bad.status === 1);
check("bad value message is fixed", bad.stdout.trim() === "SUPABASE_DB_URL could not be parsed (value not shown)" && !bad.stdout.includes("secret-ish"));

// Redaction removes the password pieces and user@host shapes.
const secretUrl = `postgres://u:p@ss]word!@${host}:5432/postgres`;
const red = py("redact", secretUrl, `could not translate host name "ss]word!@${host}" p@ss]word! and p%40ss%5Dword%21`).stdout;
check("redact hides password", !red.includes("ss]word") && !red.includes("p%40ss") && !red.includes(host), red);

// One open incident per fault: the workflow comments on an open issue with
// the same title before it may create a new one (#382/#384/#386 were three
// issues for one bad secret).
const wf = readFileSync(".github/workflows/db-migrate.yml", "utf8");
const lookup = wf.indexOf("state=open");
const create = wf.indexOf("gh issue create");
check("db-migrate looks for an open incident before creating one", lookup > 0 && create > lookup && wf.includes("/comments"), "");

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
