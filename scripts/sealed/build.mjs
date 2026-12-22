#!/usr/bin/env node
/**
 * Seals the weekly team read: bundles src/lib/email/sealed-read/build.ts and
 * every file it imports into one file, sealed/team-read.cjs. Nothing merged
 * later can change what that file does. Rebuilding it makes a NEW version,
 * which has a new fingerprint and needs its own approval.
 *
 *   node scripts/sealed/build.mjs [outfile]
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = process.argv[2] ?? "sealed/team-read.cjs";
const r = await build({
  entryPoints: ["src/lib/email/sealed-read/build.ts"],
  bundle: true, platform: "node", format: "cjs", target: "node20",
  outfile: out, tsconfig: "tsconfig.json", metafile: true, logLevel: "warning", legalComments: "none", minifyWhitespace: true,
  // A deploy setting must not be able to switch anything inside a sealed copy.
  define: { "process.env.FLAG_OVERRIDES": "undefined" },
});
const o = Object.values(r.metafile.outputs)[0];
const outside = [...new Set(o.imports.filter((i) => i.external).map((i) => i.path))].filter((x) => !x.startsWith("node:"));
console.log(JSON.stringify({ file: out, kb: Math.round(o.bytes / 1024), files: Object.keys(r.metafile.inputs).filter((x) => x.startsWith("src/")).length, outside, sha256: createHash("sha256").update(readFileSync(out)).digest("hex") }));
