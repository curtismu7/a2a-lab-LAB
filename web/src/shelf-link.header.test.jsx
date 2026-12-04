// The header's Shelf link (owner, 2026-12-03): TopMenu's shelf prop asks this lab's GET /api/shelf, which answers from SHELF_URL.
// The lab had a ShelfLink component but never rendered it, so the header had no way back to the Demo Shelf.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("./api", () => ({
  getJson: vi.fn(async (url) => (url.startsWith("/api/info") ? { mode: "mock", realAvailable: false, hosted: false } : { intro: "i", verticals: ["retail"], scenarios: [], talkTrack: [] })),
  resetWorkspace: vi.fn(), setMode: vi.fn(),
}));
vi.mock("./components/PolicyGate", () => ({ default: () => null }));
vi.mock("./components/DiagramTab", () => ({ default: () => null }));
import App from "./App";

const stubShelf = (payload) => {
  const f = vi.fn(async (url) => (String(url) === "/api/shelf" ? { ok: true, json: async () => payload } : { ok: false, json: async () => ({}) }));
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

describe("Shelf link in the header", () => {
  it("shows once in the bar and in the phone menu, opening the Demo Shelf from /api/shelf", async () => {
    stubShelf({ shelfUrl: "https://shelf.example:8443/demo-shelf" });
    render(<App />);
    const link = await screen.findByTestId("shelf-link");
    expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(within(screen.getByTestId("top-menu")).getAllByRole("link", { name: /Shelf/ })).toHaveLength(1);
    fireEvent.click(screen.getByTestId("menu-button"));
    expect(within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Shelf" })).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
  });

  it("without a shelf URL there is no link, never a broken one", async () => {
    const f = stubShelf({ shelfUrl: null });
    render(<App />);
    await screen.findByTestId("top-menu");
    await vi.waitFor(() => expect(f.mock.calls.some(([u]) => String(u) === "/api/shelf")).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId("shelf-link")).toBeNull();
  });
});
