import { describe, expect, it } from "vitest";
import { A2A_CONSOLE_GUIDE } from "./consoleGuide.js";

describe("A2A Console teaching data", () => {
  it("auto-submits a filled preset, teaches four steps and documents reserved-host API examples", () => {
    expect(A2A_CONSOLE_GUIDE.title).toBeTruthy();
    expect(A2A_CONSOLE_GUIDE.summary).toBe("A generalist delegates to a specialist. Scoped tokens preserve who acts; the gateway checks permitted scope before routing—no password sharing.");
    expect(A2A_CONSOLE_GUIDE.steps).toHaveLength(4);
    expect(A2A_CONSOLE_GUIDE.steps[0].text).toMatch(/immediately submits/);
    expect(A2A_CONSOLE_GUIDE.steps[0].text).not.toMatch(/review it before sending/);
    expect(A2A_CONSOLE_GUIDE.apis.map((api) => api.term)).toEqual(expect.arrayContaining([
      expect.stringContaining("Agent Card"), expect.stringContaining("Client credentials"),
      expect.stringContaining("Token exchange #1"), expect.stringContaining("Token exchange #2"), expect.stringContaining("message/send"),
    ]));
    const examples = A2A_CONSOLE_GUIDE.apis.map((api) => api.example).join("\n");
    for (const host of examples.matchAll(/https:\/\/([^\s/]+)/g)) expect(host[1]).toMatch(/(?:^|\.)example$/);
    expect(examples).not.toMatch(/sk-(?!MOCK-)/);
  });

  it("distinguishes Mock simulation from Real upstream responses", () => {
    expect(A2A_CONSOLE_GUIDE.modeNote.mock).toMatch(/simulated/);
    expect(A2A_CONSOLE_GUIDE.modeNote.real).toMatch(/upstream response/);
    expect(A2A_CONSOLE_GUIDE.modeNote.real).toMatch(/not (?:a |an )?(?:product-)?log/i);
  });
});
