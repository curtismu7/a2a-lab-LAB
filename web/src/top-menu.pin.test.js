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
  "README.md": "129aa29259e3e33be9db165c4a6c47f2d86c8c3725a4769ba1b511c4c60886c8",
  "page-scroll-cursor.svg": "43c778bcc53335d1a3588cc937fdf83d5d97d0acd23a81652bd3a56f7bf4ab45",
};

describe("vendored top-menu", () => {
  it("matches the supplier manifest and names its canonical merge commit", () => {
    const manifest = fs.readFileSync(path.join(dir, "top-menu.sha256"), "utf8");
    expect(manifest.split("\n")[0]).toBe("# vendored byte for byte from curtismu7/AI-DEMO-Standalone shared/top-menu at 8fcaee966a58a20634344710a91ea7165693c1c1 (main); re-vendor, do not edit.");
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
