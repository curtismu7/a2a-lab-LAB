// The published Console and agent-run kit stays byte for byte what its manifest pins.
// Change the canonical shared/agent-run, then re-vendor and re-pin; never edit this copy.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { checkPin } from "../../scripts/agent-run-checkPin.mjs";
import { hasCanonicalSource, verifyLayout } from "../../scripts/check-console-suppliers.mjs";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "agent-run");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const files = (base) => fs.readdirSync(base, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(base, path.join(entry.parentPath, entry.name)))
  .sort();
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

describe("vendored shared Console and agent-run kit", () => {
  it("matches the canonical manifest and every recursive pin", () => {
    const text = fs.readFileSync(path.join(dir, "agent-run.sha256"), "utf8");
    const pins = text.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/));
    const pinnedFiles = pins.map(([, file]) => file).sort();
    expect(pinnedFiles).toEqual(files(dir).filter((file) => !(["agent-run.sha256", "README.md"].includes(file))));
    for (const [hash, file] of pins) {
      expect(path.isAbsolute(file) || file.split("/").includes(".."), file).toBe(false);
      expect(sha(path.join(dir, file)), file).toBe(hash);
    }
  });

  it("checks both the web helper and the byte-identical scripts entry point", () => {
    expect(fs.readFileSync(path.join(root, "scripts/agent-run-checkPin.mjs"))).toEqual(fs.readFileSync(path.join(dir, "checkPin.mjs")));
    expect(checkPin(root)).toEqual([]);
  });

  // Standalone CI cannot see a sibling meta-repository; every recursive file is pinned above.
  it.runIf(hasCanonicalSource())("matches every byte at the merged canonical supplier revision", () => {
    expect(verifyLayout(root)).toEqual([]);
  }, 30000);
});
