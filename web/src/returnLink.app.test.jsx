// Opened from Customer Agent LAB: the strip and the header button show, the mapped scenario and vertical are preselected.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { scenarioFor, verticalFor, UC_SCENARIO } from "./handoffMap";
import { SCENARIOS } from "../../server/src/policyData.js";
import { VERTICALS } from "../../server/src/cast.js";

const calls = [];
vi.mock("./api", () => ({
  getJson: vi.fn(async (url) => { calls.push(url); return url.startsWith("/api/info") ? { mode: "mock", realAvailable: false, hosted: false } : { banner: "SIMULATED", intro: "i", verticals: ["retail", "health", "finance"], scenarios: SCENARIOS, talkTrack: [] }; }),
  resetWorkspace: vi.fn(), setMode: vi.fn(),
}));
vi.mock("./components/PolicyGate", () => ({ default: ({ controller }) => <p data-testid="pg">{String(controller.selectedId ?? null)}</p> }));
vi.mock("./components/DiagramTab", () => ({ default: () => <div data-testid="full-diagram" /> }));
vi.mock("./components/ShelfLink", () => ({ default: () => null }));
vi.mock("./ConsoleHost", () => import("./testConsoleHostMock.jsx"));
import App from "./App";

afterEach(() => { cleanup(); calls.length = 0; sessionStorage.clear(); window.history.replaceState(null, "", "/"); });
const seenMock = () => sessionStorage.setItem("a2a-mode-seen-mock", "1");

describe("hand-off from Customer Agent LAB", () => {
  it("every mapped use case names a real scenario, every mapped vertical a real vertical", () => {
    const ids = SCENARIOS.map((s) => s.id);
    for (const s of Object.values(UC_SCENARIO)) expect(ids).toContain(s);
    for (const v of ["banking", "healthcare", "retail", "airline", "airlines"]) expect(Object.keys(VERTICALS)).toContain(verticalFor({ vertical: v }));
    expect(scenarioFor({ uc: "UC37" })).toBeNull();
    expect(scenarioFor({ uc: "toString" })).toBeNull();
    expect(verticalFor({ vertical: "constructor" })).toBeNull();
  });

  it("UC2.6 in banking: strip + header Back, the unregistered scenario and the finance vertical are preselected", async () => {
    window.history.replaceState(null, "", "/?from=customer-agent&uc=UC2.6&vertical=banking");
    seenMock();
    render(<App />);
    expect(screen.getByRole("note", { name: "Opened from Customer Agent LAB" }).textContent).toContain("UC2.6");
    expect(screen.queryByTestId("banner")).toBeNull();
    expect(screen.getAllByTestId("return-link", { exact: false })).toHaveLength(1); // the header's shared typed link
    expect(document.querySelector("main .return-link")).not.toBeNull(); // the hand-off strip's lab-owned return link
    expect(document.querySelector("header.shell-bar .shell-right a[data-testid='return-link']")).not.toBeNull(); // header Back in the published shell
    expect(document.querySelector("main").firstElementChild).toBe(screen.getByRole("note", { name: "Opened from Customer Agent LAB" })); // shell bar first, then main opens with the strip
    await waitFor(() => expect(screen.getByTestId("pg").textContent).toBe("a2a-unregistered"));
    expect(calls).toContain("/api/scenarios?vertical=finance");
    expect(calls).not.toContain("/api/exchange/one");
    expect(sessionStorage.getItem("a2a-authored-scenario")).toBe("a2a-unregistered");
    fireEvent.click(document.querySelector('[data-testid="nav-diagram"]'));
    await waitFor(() => expect(window.location.hash).toBe("#diagram"));
    expect(screen.getByTestId("full-diagram")).toBeTruthy();
    fireEvent.click(document.querySelector('[data-testid="nav-gate"]'));
    // The same mapped request survives in-page navigation and still does not auto-run.
    await waitFor(() => expect(screen.getByTestId("pg").textContent).toBe("a2a-unregistered"));
    expect(calls).not.toContain("/api/exchange/one");
  });

  it("UC37 (no matching scenario): strip only, defaults kept", async () => {
    window.history.replaceState(null, "", "/?from=customer-agent&uc=UC37&vertical=retail");
    render(<App />);
    expect(screen.getByRole("note", { name: "Opened from Customer Agent LAB" })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("pg").textContent).toBe("null"));
  });

  it("no from, an unknown from or a bad id: no strip, no button, defaults", async () => {
    for (const q of ["/", "/?from=elsewhere&uc=UC2", "/?from=customer-agent&uc=%3Cb%3E"]) {
      window.history.replaceState(null, "", q);
      render(<App />);
      expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
      await waitFor(() => expect(screen.getByTestId("pg").textContent).toBe("null"));
      cleanup();
    }
    expect(calls.filter((u) => u.startsWith("/api/scenarios")).every((u) => u.endsWith("airlines"))).toBe(true);
  });
});
