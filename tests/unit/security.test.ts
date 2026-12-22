import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertWithin, canonicalPath, pathAllowed, resolveRelative } from "../../src/security/path-safety.js";
import { isSensitivePath, redactSecrets } from "../../src/security/redaction.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0).reverse()) rmSync(root, { recursive: true, force: true });
});

describe("path and secret safety", () => {
  it("matches allowed and forbidden repository globs and rejects parent traversal", () => {
    expect(pathAllowed("apps/server/src/a.ts", ["apps/**"], [])).toBe(true);
    expect(pathAllowed("apps/.env", ["apps/**"], ["**/.env*"])).toBe(false);
    expect(pathAllowed("../outside", ["**"], [])).toBe(false);
  });

  it("resolves only paths inside the workspace and rejects escapes", () => {
    const root = mkdtempSync(join(tmpdir(), "hearth-maintainer-path-"));
    roots.push(root);
    writeFileSync(join(root, "file.txt"), "ok");
    expect(resolveRelative(root, "file.txt")).toContain("file.txt");
    expect(() => assertWithin(root, join(root, "..", "outside"))).toThrow(/路径逃逸/u);
  });

  it("canonicalizes missing descendants through their existing parent", () => {
    const root = mkdtempSync(join(tmpdir(), "hearth-maintainer-path-missing-"));
    roots.push(root);
    expect(canonicalPath(join(root, "evidence", "check.json"))).toBe(
      join(realpathSync.native(root), "evidence", "check.json"),
    );
  });

  it("redacts common tokens and identifies sensitive files", () => {
    const token = `ghp_${"A".repeat(30)}`;
    expect(redactSecrets(`token=${token}`)).not.toContain(token);
    expect(isSensitivePath("apps/.env.local")).toBe(true);
    expect(isSensitivePath("keys/id_ed25519")).toBe(true);
    expect(isSensitivePath("src/index.ts")).toBe(false);
  });
});
