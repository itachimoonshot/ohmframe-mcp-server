#!/usr/bin/env node
/**
 * License gate for shipped (non-dev) dependencies.
 * Policy: same as ohmframe-portal docs/license-policy.md. Reads package-lock.json only; no network.
 *
 * - Allowed: permissive licenses in ALLOWED.
 * - LGPL: allowed only for packages listed in REVIEWED_LGPL (dynamic linking reviewed).
 * - GPL / AGPL / SSPL / unknown: fail.
 * SPDX "OR" passes if any branch passes; "AND" requires every part to pass.
 */
import { readFileSync } from "node:fs";

const ALLOWED = new Set([
  "MIT", "MIT-0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "Apache-2.0",
  "BlueOak-1.0.0", "CC0-1.0", "Unlicense", "Zlib", "CC-BY-4.0", "Python-2.0",
]);

/** LGPL packages reviewed as dynamically linked (see docs/license-policy.md). */
const REVIEWED_LGPL = [];

const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url)));

function isLgpl(id) {
  return /^LGPL-/.test(id);
}

/** Evaluate a (simple) SPDX expression for one package. */
function passes(expr, name) {
  const e = expr.trim().replace(/^\((.*)\)$/, "$1");
  if (/\sOR\s/.test(e)) return e.split(/\s+OR\s+/).some((part) => passes(part, name));
  if (/\sAND\s/.test(e)) return e.split(/\s+AND\s+/).every((part) => passes(part, name));
  if (ALLOWED.has(e)) return true;
  if (isLgpl(e)) return REVIEWED_LGPL.some((re) => re.test(name));
  return false;
}

const failures = [];
let checked = 0;

for (const [path, meta] of Object.entries(lock.packages ?? {})) {
  if (!path || meta.dev || meta.devOptional) continue;
  const name = path.replace(/^.*node_modules\//, "");
  const license = typeof meta.license === "string" ? meta.license : null;
  checked++;
  if (!license) {
    failures.push(`${name}@${meta.version}: no license declared`);
  } else if (!passes(license, name)) {
    failures.push(`${name}@${meta.version}: ${license}`);
  }
}

if (failures.length) {
  console.error(`License check failed for ${failures.length} of ${checked} shipped packages:`);
  for (const f of failures) console.error(`  - ${f}`);
  console.error("See ohmframe-portal docs/license-policy.md to review or replace these dependencies.");
  process.exit(1);
}

console.log(`License check passed: ${checked} shipped packages.`);
