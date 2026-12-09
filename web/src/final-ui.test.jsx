// The final UI standard in this lab (AI-DEMO-Standalone docs/specs/2026-11-29-final-ui-standard.md): the shared one-row header, one theme
// control, one palette (rule T4), the 13px floor and the neutral selection.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("./api", () => ({
  getJson: vi.fn(async (url) => (url.startsWith("/api/info") ? { mode: "mock", realAvailable: false, hosted: false }
    : { title: `A2A at ${AIRLINE.name}`, intro: "i", verticals: ["airlines", "retail"], scenarios: [], talkTrack: [] })),
  resetWorkspace: vi.fn(async () => true), setMode: vi.fn(),
}));
vi.mock("./components/PolicyGate", () => ({ default: () => null }));
vi.mock("./components/DiagramTab", () => ({ default: () => null }));
vi.mock("./ConsoleHost", () => import("./testConsoleHostMock.jsx"));
import App, { TABS } from "./App";
import { getJson } from "./api";
import { AIRLINE } from "../../server/src/brand/airlineBrand.js";

const src = path.join(process.cwd(), "src");
const read = (f) => fs.readFileSync(path.join(src, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem("a2a-mode-seen-mock", "1"); window.history.replaceState(null, "", "#gate"); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("header", () => {
  it("renders the default airline in the page title", async () => {
    render(<App />);
    expect(await screen.findByTestId("story-title")).toHaveTextContent(`A2A at ${AIRLINE.name}`);
  });

  it("has the Mock | Real switch, with Real locked when it is not configured", async () => {
    render(<App />);
    expect(await screen.findByTestId("mode-seg")).toBeInTheDocument();
    expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
    await vi.waitFor(() => expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "true"));
  });

  it("repeats the tabs in the phone menu sheet, and picking one there switches the tab", async () => {
    render(<App />);
    await screen.findByTestId("story-title");
    fireEvent.click(await screen.findByTestId("menu-button"));
    await screen.findByTestId("menu-sheet");
    const sheet = within(screen.getByTestId("menu-sheet"));
    for (const t of TABS) expect(sheet.getByRole("link", { name: t.label })).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("link", { name: "Diagram" }));
    expect(window.location.hash).toBe("#diagram");
  });

  it("offers every vertical once, in the header, and loads the one picked", async () => {
    render(<App />);
    await screen.findByTestId("story-title");
    fireEvent.click(await screen.findByTestId("view-menu"));
    await screen.findByTestId("view-pop");
    const group = await screen.findByTestId("vertical-select");
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["airlines", "retail"]);
    fireEvent.click(within(group).getByRole("button", { name: "retail" }));
    await vi.waitFor(() => expect(getJson).toHaveBeenCalledWith("/api/scenarios?vertical=retail"));
  });

  it("the phone sheet also reaches the vertical (the header hides its select below 600px)", async () => {
    render(<App />);
    await screen.findByTestId("story-title");
    fireEvent.click(await screen.findByTestId("menu-button"));
    await screen.findByTestId("menu-sheet");
    const sheet = within(screen.getByTestId("menu-sheet"));
    const pick = await within(sheet.getByTestId("sheet-vertical-select")).findByRole("button", { name: "retail" });
    fireEvent.click(pick);
    await vi.waitFor(() => expect(getJson).toHaveBeenCalledWith("/api/scenarios?vertical=retail"));
  });

  it("the View menu is the only theme control, and an OS theme change never overrides the viewer's choice", async () => {
    render(<App />);
    await screen.findByTestId("story-title");
    fireEvent.click(await screen.findByTestId("view-menu"));
    await screen.findByTestId("view-pop");
    fireEvent.click(screen.getByTestId("view-theme-dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(read("main.jsx")).not.toMatch(/dataset\.theme|matchMedia/);
  });
});

describe("one palette and type (rules T4, T5)", () => {
  it("tokens.css holds no colour of its own", () => {
    const css = read("tokens.css");
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi)).toBeNull();
    expect(css).not.toMatch(/light-dark\(|-(lt|dk)\s*:/);
  });

  it("no lab stylesheet reads a retired -lt or -dk pair", () => {
    for (const f of ["app.css", "tokens.css", "components/PatternDiagram.css", "components/DiagramStepBar.css"]) expect(read(f), f).not.toMatch(/var\(--th-[a-z-]+-(lt|dk)\)/);
  });

  it("type follows the Text size control: every size token is a rem scale step, never under 0.8125rem", () => {
    const sizes = [...read("tokens.css").matchAll(/--font-size-[a-z0-9]+:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(sizes.length).toBeGreaterThan(5);
    for (const s of sizes) expect(s).toMatch(/^var\(--fs-(xs|sm|md|lg|xl|2xl)\)$/);
    expect(read("app.css")).toMatch(/html\s*\{[^}]*font-size:\s*var\(--fs, 16px\)/);
  });

  it("the lab's own markup never borrows the shared segmented control's class for a row of buttons", () => {
    expect(fs.readFileSync(path.join(src, "components/PolicyGate.jsx"), "utf8")).not.toMatch(/className="seg"/);
    expect(read("app.css")).not.toMatch(/(^|\})\s*\.seg\b/);
  });

  it("the header's tabs give way to the menu sheet below 600px, and one diagram control at most is red", () => {
    expect(read("app.css")).toMatch(/@container shell \(max-width: 599px\) \{ \.shell-nav \{ display: none; \} \}/);
    const reds = read("components/diagram/DiagramControls.css").match(/\.dc-ctrl-btn--[a-z]+[^{]*\{[^}]*accent-gradient/g) || [];
    expect(reds).toHaveLength(1);
  });

  it("red is never a selection, a step number or a tab in the lab's CSS, and nothing is all caps", () => {
    const css = read("app.css");
    for (const rule of css.match(/[^{}]+\{[^}]*\}/g)) {
      const [sel, body] = rule.split("{");
      if (/aria-(pressed|selected|current)|\.step-num|\.shell-nav/.test(sel)) expect(rule).not.toMatch(/accent-gradient|--th-accent\b|var\(--accent\)/);
      expect(body).not.toMatch(/text-transform:\s*uppercase/);
    }
  });
});
