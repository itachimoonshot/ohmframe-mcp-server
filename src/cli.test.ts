import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SERVER_VERSION } from "./server.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as Record<string, unknown>;

describe("npm package release metadata", () => {
  it("matches SERVER_VERSION to package.json version", () => {
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it("declares public scoped publish metadata, exports, single bin, and engines", () => {
    expect(pkg.name).toBe("@ohmframe/mcp-server");
    expect(pkg.private).not.toBe(true);
    expect(pkg.license).toBe("Apache-2.0");
    expect(pkg.type).toBe("module");
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect((pkg.repository as Record<string, string>)?.url).toBe(
      "git+https://github.com/itachimoonshot/ohmframe-mcp-server.git"
    );
    expect(pkg.engines).toEqual({ node: ">=20" });

    // Single bin entry ensures `npx -y @ohmframe/mcp-server` resolves cleanly without ambiguity
    const bins = pkg.bin as Record<string, string>;
    expect(Object.keys(bins)).toEqual(["ohmframe-mcp"]);
    expect(bins["ohmframe-mcp"]).toBe("./dist/cli.js");

    const exportsMap = pkg.exports as Record<string, unknown>;
    expect(exportsMap["."]).toEqual({ types: "./dist/server.d.ts", import: "./dist/server.js" });
    expect(exportsMap["./schemas/feature-set.v0.json"]).toBe("./schemas/feature-set.v0.schema.json");
  });

  it("ships required release files in package.json files list", () => {
    const files = pkg.files as string[];
    for (const expected of ["dist", "schemas", "skills", "CHANGELOG.md", "LICENSE", "README.md"]) {
      expect(files).toContain(expected);
    }
  });
});
