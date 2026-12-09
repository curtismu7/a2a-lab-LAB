// The complete diagram kit and its recursive controls/animation dependencies stay byte for byte
// what their manifests pin. Re-vendor the canonical directory; never edit the lab's copies.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "diagram-kit");
const manifests = ["diagram-kit.sha256", "animation/animation.sha256", "controls/controls.sha256"];
const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort();
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

describe("vendored diagram-kit", () => {
  it("matches every recursive manifest, whose root names the canonical source", () => {
    const root = fs.readFileSync(path.join(dir, manifests[0]), "utf8");
    expect(root.split("\n")[0]).toMatch(/^# vendored byte for byte from curtismu7\/AI-DEMO-Standalone shared\/diagram-kit at [0-9a-f]{7,40}/);
    const covered = [];
    for (const manifest of manifests) {
      const base = path.dirname(path.join(dir, manifest));
      const pins = fs.readFileSync(path.join(dir, manifest), "utf8").split("\n")
        .filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/));
      for (const [hash, file] of pins) {
        expect(path.isAbsolute(file) || file.split("/").includes(".."), file).toBe(false);
        expect(sha(path.join(base, file)), `${manifest}: ${file}`).toBe(hash);
        covered.push(path.relative(dir, path.join(base, file)));
      }
    }
    expect([...new Set(covered)].sort()).toEqual(files.filter((file) => !manifests.includes(file) && !file.endsWith("README.md")));
  });
});
