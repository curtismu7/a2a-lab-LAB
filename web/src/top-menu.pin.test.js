// The complete shipped top-menu stays byte for byte what its manifest pins.
// The cursor and README are published companions outside the supplier manifest;
// explicit pins here make an accidental lab edit visible without editing supplier files.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "top-menu");
const sha = (file) => createHash("sha256").update(fs.readFileSync(path.join(dir, file))).digest("hex");
const files = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
const companions = {
  "TopMenu.jsx": "71f0d52f9b24f1ac460447797bb2f3671a5eca20748dd245ebd9b925dfde0f35",  "README.md": "023ae6d024c850cc45b471faeebd294adcee93036b9b0d3a4f3a8bede52d0f09",
  "page-scroll-cursor.svg": "43c778bcc53335d1a3588cc937fdf83d5d97d0acd23a81652bd3a56f7bf4ab45",
};

describe("vendored top-menu", () => {
  it("matches the supplier manifest and names its canonical merge commit", () => {
    const manifest = fs.readFileSync(path.join(dir, "top-menu.sha256"), "utf8");
    expect(manifest.split("\n")[0]).toBe("# vendored byte for byte from curtismu7/AI-DEMO-Standalone shared/top-menu at 2a9733c8d1e7ef87de0b12a7e902bc3934f6e315 (main); re-vendor, do not edit.");
    const pins = manifest.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/));
    expect(pins.map(([, file]) => file).sort()).toEqual(files.filter((file) => !(file in companions) && !file.endsWith(".sha256") && file !== "pageScroll.test.jsx"));
    for (const [hash, file] of pins) {
      expect(path.isAbsolute(file) || file.split("/").includes(".."), file).toBe(false);
      expect(sha(file), file).toBe(hash);
    }
  });

  it("pins the three shipped companions outside the supplier manifest", () => {
    for (const [file, hash] of Object.entries(companions)) expect(sha(file), file).toBe(hash);
  });
});
