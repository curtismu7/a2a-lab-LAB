// The published Console and agent-run kit stays byte for byte what its manifest pins.
// Change the canonical shared/agent-run, then re-vendor and re-pin; never edit this copy.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "agent-run");
const files = (base) => fs.readdirSync(base, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(base, path.join(entry.parentPath, entry.name)))
  .sort();
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

describe("vendored shared Console and agent-run kit", () => {
  it("matches every recursive manifest pin and names its canonical source", () => {
    const text = fs.readFileSync(path.join(dir, "agent-run.sha256"), "utf8");
    expect(text.split("\n")[0]).toMatch(/^# vendored byte for byte from curtismu7\/AI-DEMO-Standalone shared\/agent-run at [0-9a-f]{40} \(main\); re-vendor, do not edit\.$/);
    const pins = text.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/));
    const pinnedFiles = pins.map(([, file]) => file).sort();
    expect(pinnedFiles).toEqual(files(dir).filter((file) => !(["agent-run.sha256", "README.md"].includes(file))));
    for (const [hash, file] of pins) {
      expect(path.isAbsolute(file) || file.split("/").includes(".."), file).toBe(false);
      expect(sha(path.join(dir, file)), file).toBe(hash);
    }
  });
});
