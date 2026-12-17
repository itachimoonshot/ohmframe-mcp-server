#!/usr/bin/env node
// Write or check the hash-pinned skill manifest (plan 1E-09 interim).
//   node scripts/skill-manifest.mjs          check (exit 1 on mismatch)
//   node scripts/skill-manifest.mjs --write  regenerate
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = "skills";
let bad = 0;
for (const skill of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const dir = path.join(root, skill.name);
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name !== "manifest.json") files.push(p);
    }
  };
  walk(dir);
  const entries = files.sort().map((p) => ({
    path: path.relative(dir, p).split(path.sep).join("/"),
    sha256: createHash("sha256").update(readFileSync(p)).digest("hex"),
  }));
  const manifestPath = path.join(dir, "manifest.json");
  const current = JSON.parse(readFileSync(manifestPath, "utf8"));
  const next = { ...current, files: entries };
  if (process.argv.includes("--write")) {
    writeFileSync(manifestPath, JSON.stringify(next, null, 2) + "\n");
    console.log(`wrote ${manifestPath} (${entries.length} files)`);
  } else if (JSON.stringify(current.files) !== JSON.stringify(entries)) {
    console.error(`${manifestPath} does not match the files; run: node scripts/skill-manifest.mjs --write`);
    bad++;
  } else {
    console.log(`${manifestPath}: ${entries.length} files pinned`);
  }
}
process.exit(bad ? 1 : 0);
