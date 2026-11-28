#!/usr/bin/env node
/**
 * Packaging & clean-install verification for @ohmframe/mcp-server (no npm publish).
 *
 * 1. Verifies dist/cli.js has an LF shebang (no CRLF break on Linux/macOS).
 * 2. Runs `npm pack --dry-run --json` and asserts required files are present and no dev/test files leak.
 * 3. Packs a tarball into a temp directory, installs it in a clean isolated folder with `--omit=dev`,
 *    and exercises the installed CLI entrypoint (`--version`, `--help`, and stdio MCP `tools/list`).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));

function runNpm(args, cwd) {
  if (process.env.npm_execpath && existsSync(process.env.npm_execpath)) {
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  return execFileSync(npmBin, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// 1. Check built CLI shebang is Unix LF
const cliPath = path.join(repoRoot, "dist", "cli.js");
assert.ok(existsSync(cliPath), "dist/cli.js missing — run npm run build first");
const cliHead = readFileSync(cliPath, "utf8").slice(0, 64);
assert.ok(cliHead.startsWith("#!/usr/bin/env node\n"), "dist/cli.js must start with LF shebang #!/usr/bin/env node\\n");
assert.ok(!cliHead.includes("\r"), "dist/cli.js shebang must not contain CR (\\r)");
console.log("ok: dist/cli.js shebang is clean Unix LF");

// 2. Inspect npm pack --dry-run --json
const dryOut = runNpm(["pack", "--dry-run", "--json"], repoRoot);
const dryJson = JSON.parse(dryOut.slice(dryOut.indexOf("[")));
assert.equal(dryJson.length, 1);
const packInfo = dryJson[0];
assert.equal(packInfo.name, "@ohmframe/mcp-server");
assert.equal(packInfo.version, pkg.version);

const filePaths = new Set(packInfo.files.map((f) => f.path));
const requiredFiles = [
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "dist/cli.js",
  "dist/server.js",
  "dist/server.d.ts",
  "schemas/feature-set.v0.schema.json",
  "skills/ohmframe-release-brain/SKILL.md",
  "skills/ohmframe-release-brain/manifest.json",
];
for (const req of requiredFiles) {
  assert.ok(filePaths.has(req), `tarball missing required file: ${req}`);
}

const forbiddenPrefixes = ["src/", "scripts/", "docs/", ".github/"];
for (const fp of filePaths) {
  for (const bad of forbiddenPrefixes) {
    assert.ok(!fp.startsWith(bad), `tarball leaked non-shipped path: ${fp}`);
  }
  assert.ok(!/\.test\.(js|ts|d\.ts)$/.test(fp), `tarball leaked test file: ${fp}`);
}
console.log(`ok: npm pack --dry-run verified (${packInfo.entryCount} files, ${packInfo.size} bytes)`);

// 3. Pack tarball and install into an isolated temp directory
const work = mkdtempSync(path.join(tmpdir(), "ohmframe-mcp-pack-"));
try {
  const packOut = runNpm(["pack", "--pack-destination", work, "--json"], repoRoot);
  const packed = JSON.parse(packOut.slice(packOut.indexOf("[")))[0];
  const tgzPath = path.join(work, packed.filename);
  assert.ok(existsSync(tgzPath), `packed tarball not found at ${tgzPath}`);

  const consumerDir = path.join(work, "consumer");
  writeFileSync(
    path.join(work, "setup.mjs"),
    `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(${JSON.stringify(consumerDir)}, { recursive: true }); writeFileSync(${JSON.stringify(path.join(consumerDir, "package.json"))}, JSON.stringify({ name: "consumer", private: true }));`
  );
  execFileSync(process.execPath, [path.join(work, "setup.mjs")], { stdio: "pipe" });

  runNpm(["install", "--omit=dev", "--no-audit", "--no-fund", tgzPath], consumerDir);

  const installedCli = path.join(consumerDir, "node_modules", "@ohmframe", "mcp-server", "dist", "cli.js");
  assert.ok(existsSync(installedCli), "installed dist/cli.js missing");

  const binPath = path.join(
    consumerDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "ohmframe-mcp.cmd" : "ohmframe-mcp"
  );
  assert.ok(existsSync(binPath), `installed bin shim missing at ${binPath}`);

  // Test --version and --help via installed bin shim
  const ver = execFileSync(binPath, ["--version"], {
    cwd: consumerDir,
    encoding: "utf8",
    shell: process.platform === "win32",
  }).trim();
  assert.equal(ver, pkg.version, `--version mismatch: ${ver}`);

  const help = execFileSync(binPath, ["--help"], {
    cwd: consumerDir,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  assert.match(help, /OHMFRAME_API_KEY/);
  assert.match(help, /@ohmframe\/mcp-server/);

  // Test live MCP stdio initialize + tools/list from outside the repo
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [installedCli],
    cwd: consumerDir,
    stderr: "pipe",
    env: { ...process.env, OHMFRAME_API_KEY: "" },
  });
  const client = new Client({ name: "pack-check", version: "0.1.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes("dfm_analyze"), "installed package exposes dfm_analyze");
    assert.ok(names.includes("cost_estimate"), "installed package exposes cost_estimate");
    assert.ok(names.includes("job_status"), "installed package exposes job_status");
    console.log(`ok: clean tarball install CLI verified (--version ${ver}, --help, ${names.length} stdio MCP tools)`);
  } finally {
    await client.close();
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
