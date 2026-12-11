import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("a standalone CI checkout without a canonical sibling can inspect its pins without invoking git", async () => {
  const original = { CONSOLE_META: process.env.CONSOLE_META, PATH: process.env.PATH };
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "a2a-console-ci-"));
  const emptyPath = path.join(fixture, "bin");
  fs.mkdirSync(emptyPath);
  try {
    process.env.CONSOLE_META = path.join(fixture, "absent-meta-repository");
    process.env.PATH = emptyPath;
    const suppliers = await import("./check-console-suppliers.mjs?standalone-ci");
    assert.equal(suppliers.hasCanonicalSource(), false);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
