// The Real-or-mock modal replaced the simulation banner. Each state the old banner had (local, hosted) and Real have their own line;
// the banner element is gone; "Got it" closes the modal for the rest of the session; nothing shows until /api/info answers (and nothing if it fails).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

let info; let scenarios;
vi.mock("./api", () => ({
  getJson: vi.fn((url) => (url.startsWith("/api/info") ? info() : scenarios())),
  resetWorkspace: vi.fn(), setMode: vi.fn(),
}));
vi.mock("./components/PolicyGate", () => ({ default: ({ mode }) => <div data-testid="mounted-gate" data-mode={mode}>scenario actions</div> }));
vi.mock("./components/DiagramTab", () => ({ default: () => null }));
vi.mock("./ConsoleHost", () => import("./testConsoleHostMock.jsx"));

import App, { MODE_LINES } from "./App";
import { setMode } from "./api";

const STORY = (extra = {}) => ({ banner: "SERVER SENT", intro: "i", verticals: ["retail"], scenarios: [], talkTrack: [], ...extra });
beforeEach(() => { sessionStorage.clear(); info = async () => ({ mode: "mock", realAvailable: false, hosted: false }); scenarios = async () => STORY({ hosted: false }); });
afterEach(() => { cleanup(); sessionStorage.clear(); });

describe("Real-or-mock modal", () => {
  it("opens on MOCK with the local line, has no banner, and closes on Got it for the rest of the session", async () => {
    const { unmount } = render(<App />);
    const modal = await screen.findByTestId("mode-modal");
    await waitFor(() => expect(screen.getByTestId("mode-modal").textContent).toContain(MODE_LINES.mock));
    expect(modal.dataset.mode).toBe("mock");
    expect(modal.textContent).toMatch(/MOCK/);
    expect(modal.textContent).toMatch(/Nothing here calls a real gateway, identity provider or tenant/);
    expect(screen.queryByTestId("banner")).toBeNull();
    expect(document.querySelector(".banner")).toBeNull();
    expect(screen.queryByText(/SERVER SENT/)).toBeNull();
    fireEvent.click(screen.getByTestId("mode-modal-ok"));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    unmount();
    render(<App />);
    await screen.findByTestId("top-menu");
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });

  it("says HOSTED simulation on the hosted build, still MOCK", async () => {
    info = async () => ({ mode: "mock", realAvailable: false, hosted: true });
    scenarios = async () => STORY({ hosted: true });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal").textContent).toContain(MODE_LINES.hosted));
    expect(screen.getByTestId("mode-modal").dataset.mode).toBe("mock");
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/Hosted simulation/);
  });

  it("shows nothing while /api/info is in flight, and nothing if it fails (the mode is not known)", async () => {
    let fail;
    info = () => new Promise((_r, rej) => { fail = () => rej(new Error("down")); });
    scenarios = async () => { throw new Error("down"); };
    render(<App />);
    await screen.findByRole("alert");
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    fail();
    await waitFor(() => expect(screen.getByTestId("mode-badge").textContent).toBe("Unavailable"));
    expect(screen.getByTestId("info-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("mode-seg")).toBeNull();
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("no Real or Mock operation");
  });

  it("shows nothing first, then REAL with the upstream-response evidence line when /api/info answers Real", async () => {
    let release;
    info = () => new Promise((r) => { release = () => r({ mode: "real", realAvailable: true, hosted: false }); });
    render(<App />);
    await screen.findByTestId("top-menu");
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    release();
    await waitFor(() => expect(screen.getByTestId("mode-modal").dataset.mode).toBe("real"));
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/REAL/);
    expect(screen.getByTestId("mode-modal").textContent).toContain(MODE_LINES.real);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/configured issuer/);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/not a product-log read/);
  });

  it("switches immediately through the header and navigates to reload all data without a restart", async () => {
    info = async () => ({ mode: "mock", realAvailable: true, hosted: false });
    setMode.mockResolvedValue({ ok: true, status: 200, body: { source: "real" } });
    const errors = [];
    const consoleError = vi.spyOn(console, "error").mockImplementation((...args) => { errors.push(args.join(" ")); });
    try {
      render(<App />);
      await screen.findByTestId("mode-modal");
      fireEvent.click(screen.getByTestId("mode-real"));
      await waitFor(() => expect(setMode).toHaveBeenCalledWith("real"));
      // jsdom cannot perform a reload; its navigation error proves the page reload was requested.
      await waitFor(() => expect(errors.some((e) => e.includes("Not implemented: navigation"))).toBe(true));
    } finally { consoleError.mockRestore(); }
  });

  it("never mounts scenario actions with a guessed mode during startup or a mode-service outage", async () => {
    let release;
    info = () => new Promise((r) => { release = () => r({ mode: "real", realAvailable: true, hosted: false }); });
    render(<App />);
    await screen.findByTestId("top-menu");
    expect(screen.queryByTestId("mounted-gate")).toBeNull();
    expect(screen.queryByTestId("mode-seg")).toBeNull();
    expect(screen.getByTestId("mode-badge").textContent).toBe("Loading");
    release();
    await waitFor(() => expect(screen.getByTestId("mounted-gate").dataset.mode).toBe("real"));
    cleanup();
    info = async () => { throw new Error("mode service unavailable"); };
    render(<App />);
    await screen.findByTestId("info-unavailable");
    expect(screen.queryByTestId("mounted-gate")).toBeNull();
    expect(screen.queryByTestId("mode-seg")).toBeNull();
  });

  it("a dismissed MOCK does not hide REAL", async () => {
    sessionStorage.setItem("a2a-mode-seen-mock", "1");
    info = async () => ({ mode: "real", realAvailable: true, hosted: false });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal").dataset.mode).toBe("real"));
  });
});
