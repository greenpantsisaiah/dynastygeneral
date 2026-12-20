/**
 * Render fingerprint for the guarded emails (#696): a hash of the source of
 * every file an email cron imports, walked from the cron route. It changes
 * when a merged PR changes what the email can render, and never when only
 * the week's data changes, so a notice and its broadcast can be compared.
 *
 * CommonJS on purpose: next.config.ts (CommonJS resolution) computes it at
 * build time into process.env; evals and tests call it directly.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

/** The cron route each guarded email is sent from. */
const RENDER_ENTRIES = {
  "weekly-brief": "src/app/api/cron/weekly-brief/route.ts",
  "game-day": "src/app/api/cron/game-day/route.ts",
};

const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;
const EXTS = ["", ".ts", ".tsx", ".js", ".mjs", ".cjs", "/index.ts", "/index.tsx"];

function resolveImport(root, fromFile, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(root, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // a package: its version is in package-lock, not our render code
  for (const ext of EXTS) {
    const f = base + ext;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

/** Every local source file reachable from `entry` (repo-relative paths, sorted). */
function renderFiles(root, entry) {
  const seen = new Set();
  const stack = [path.join(root, entry)];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2] || m[3];
      const r = spec && resolveImport(root, f, spec);
      if (r && !seen.has(r)) stack.push(r);
    }
  }
  return [...seen].map((f) => path.relative(root, f).split(path.sep).join("/")).sort();
}

/** sha256 over each file's path and content, first 16 hex characters. */
function renderFingerprint(root, entry) {
  const h = crypto.createHash("sha256");
  for (const rel of renderFiles(root, entry)) {
    h.update(rel);
    h.update("\0");
    h.update(fs.readFileSync(path.join(root, rel)));
    h.update("\0");
  }
  return h.digest("hex").slice(0, 16);
}

/** Both guarded emails' fingerprints, keyed as RENDER_ENTRIES. */
function renderFingerprints(root) {
  const out = {};
  for (const [email, entry] of Object.entries(RENDER_ENTRIES)) out[email] = renderFingerprint(root, entry);
  return out;
}

module.exports = { RENDER_ENTRIES, renderFiles, renderFingerprint, renderFingerprints };
