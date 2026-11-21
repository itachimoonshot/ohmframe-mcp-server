import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "./tools.js";
import { checkFeatureSet } from "./feature-set.js";

const dir = new URL("../skills/ohmframe-release-brain/", import.meta.url);
const skill = readFileSync(new URL("SKILL.md", dir), "utf8");

describe("Release Brain skill pack", () => {
  it("has name and description frontmatter", () => {
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(skill);
    expect(fm).not.toBeNull();
    expect(fm![1]).toMatch(/^name: ohmframe-release-brain$/m);
    expect(fm![1]).toMatch(/^description: .{40,1024}$/m);
  });

  it("only names tools the server has", () => {
    const names = new Set(TOOLS.map((t) => t.name));
    for (const [, name = ""] of skill.matchAll(/`([a-z]+_[a-z_]+)`/g)) {
      if (/^(dfm|cost|tolerance|gdt|material|standards|fmea|patent)_/.test(name)) {
        expect(names.has(name), name).toBe(true);
      }
    }
  });

  it("tells the agent never to send raw CAD", () => {
    expect(skill).toMatch(/Never send the CAD file itself/);
  });

  it("ships a valid example feature set", () => {
    const example = JSON.parse(readFileSync(new URL("examples/bracket.feature-set.json", dir), "utf8"));
    expect(checkFeatureSet(example)).toEqual({ ok: true });
  });

  it("manifest pins every file by SHA-256", () => {
    expect(() => execFileSync(process.execPath, ["scripts/skill-manifest.mjs"], { stdio: "pipe" })).not.toThrow();
  });
});
