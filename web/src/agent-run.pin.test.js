// The published shared token classifier is data-only here: no Agent Run or token viewer is vendored.
// Change the upstream shared/agent-run/tokenChain.js, then re-vendor and re-pin; never edit the copy.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "agent-run");

describe("vendored shared token classifier", () => {
  it("matches its upstream-parent hash and contains no viewer files", () => {
    const pin = fs.readFileSync(path.join(dir, "agent-run.sha256"), "utf8");
    expect(pin.split("\n")[0]).toMatch(/^# vendored byte for byte from curtismu7\/AI-DEMO-Standalone shared\/agent-run at [0-9a-f]{40} \(main\); re-vendor, do not edit\.$/);
    const [hash, name] = pin.split("\n").find((line) => line && !line.startsWith("#")).split(/\s+/);
    expect(name).toBe("tokenChain.js");
    expect(createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex")).toBe(hash);
    expect(fs.readdirSync(dir).sort()).toEqual(["agent-run.sha256", "tokenChain.js"]);
  });
});
