import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("./api", () => ({
  getJson: vi.fn(), resetWorkspace: vi.fn(async () => true), setMode: vi.fn(),
  getSession: vi.fn(async () => ({ signedIn: false })), signIn: vi.fn(), signOut: vi.fn(),
  exchangeOne: vi.fn(), exchangeTwo: vi.fn(), runTool: vi.fn(),
}));
vi.mock("./components/PolicyGate", () => ({ default: () => <div data-testid="lab-details" /> }));
vi.mock("./components/DiagramTab", () => ({ default: () => <div data-testid="full-diagram" /> }));
import App from "./App.jsx";
import { graphForConsoleTopology, hopsForConsoleTopology, switchConsoleView, viewForHistoryState } from "./ConsoleHost.jsx";
import { routeArrows } from "./agent-run/TopologyView.jsx";
import { getJson, exchangeOne, exchangeTwo, runTool, resetWorkspace } from "./api.js";

const STORY = { vertical: "airlines", verticals: ["airlines"], intro: "intro", title: "A2A", talkTrack: [], tools: [],
  cast: { castTool: "get_itinerary_summary" }, scenarios: [{ id: "a2a-handoff", title: "Handoff", user: "u", generalist: "g", specialist: "s", scope: "scope" }, { id: "a2a-plain-act", title: "Plain act", user: "u", generalist: "g", specialist: null, scope: "scope" }] };
const GRAPH = { nodes: [{ id: "user", label: "User" }, { id: "agent", label: "Main Agent" }, { id: "tool", label: "Tool" }],
  steps: [{ from: "user", to: "agent", title: "Ask" }, { from: "agent", to: "tool", title: "Call" }] };
const token = { sub: "u", act: { sub: "s", act: { sub: "g" } } };

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  sessionStorage.setItem("a2a-mode-seen-mock", "1");
  window.history.replaceState(null, "", "#console");
  getJson.mockImplementation(async (url) => url.startsWith("/api/info") ? { mode: "mock", realAvailable: false, hosted: false } : url.startsWith("/api/diagram") ? GRAPH : STORY);
  exchangeOne.mockResolvedValue({ ok: true, body: { token: { sub: "u", act: { sub: "g" }, scope: "scope" }, hops: [{ n: 1, label: "exchange one" }] } });
  exchangeTwo.mockResolvedValue({ ok: true, body: { token, hops: [{ n: 1, label: "exchange two" }] } });
  runTool.mockResolvedValue({ ok: true, body: { decision: "PERMIT", hops: [
    { n: 1, from: "agent", to: "gateway", label: "Specialist calls the A2A gateway", response: "HTTP/1.1 200" },
    { n: 2, from: "gateway", to: "gateway", label: "Gateway reads the nested act chain", response: "PERMIT" },
    { n: 3, from: "gateway", to: "registry", label: "Agent Card registry: is THIS specialist registered?" },
    { n: 4, from: "gateway", to: "tool", label: "PERMIT: the specialist tool dispatches, chain attributable", response: "HTTP/1.1 200" },
  ] } });
});
afterEach(cleanup);

describe("published ConsoleViews integration", () => {
  it("preserves the kit's distinct desktop and phone navigation controls at the shell boundary", () => {
    const desktop = <button data-testid="extra-view-switch">Show details</button>;
    const phone = <button data-testid="extra-view-switch-sheet" data-top-menu-close>Show details</button>;
    expect(switchConsoleView({ extra: { node: desktop, sheet: phone } })).toEqual({ node: desktop, sheet: phone });
    expect(viewForHistoryState({}, "#console")).toBe("console");
    expect(viewForHistoryState({}, "#gate")).toBe("details");
  });

  it("mounting, typed input and Show details submit nothing and preserve one agent host", async () => {
    render(<App />);
    const input = await screen.findByTestId("composer-input");
    expect(document.querySelector("[data-ca-view='console']")).toBeTruthy();
    const header = document.querySelector("header.shell-bar--std");
    expect(document.querySelectorAll("header.shell-bar--std")).toHaveLength(1);
    const summary = document.querySelector(".console-summary");
    expect(header.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".console-title").compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".console-intro__head").nextElementSibling).toBe(summary);
    expect(summary.nextElementSibling).toHaveClass("console-intro__footer");
    expect(screen.getByTestId("a2a-header-summary")).toHaveTextContent("Scoped tokens preserve who acts");
    expect(summary.querySelector(".console-refusal")).toBeNull();
    const how = within(screen.getByTestId("console-intro")).getByRole("button", { name: "How it works", expanded: false });
    expect(within(screen.getByTestId("console-intro")).getByText("Agents discover")).not.toBeVisible();
    expect(document.querySelectorAll(".console-intro__journey .console-journey > li")).toHaveLength(4);
    fireEvent.click(how);
    expect(how).toHaveAttribute("aria-expanded", "true");
    expect(within(screen.getByTestId("console-intro")).getByText("Agents discover")).toBeVisible();
    expect(document.querySelector(".a2a-console-host")).toHaveAttribute("data-empty", "true");
    expect(getComputedStyle(document.querySelector(".a2a-console-host")).display).toBe("block");
    expect(document.querySelector(".a2a-console-host").style.getPropertyValue("--console-reference-lane")).toBe("var(--sq-stroke-neutral, var(--lane-neutral))");
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "not a preset" } });
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(screen.getByTestId("composer-input")).toHaveValue("not a preset");
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByTestId("composer-input")).toHaveValue("not a preset");
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("uses the kit phone-sheet switch, closes the sheet and preserves the same draft", async () => {
    render(<App />);
    const input = await screen.findByTestId("composer-input");
    fireEvent.change(input, { target: { value: "phone draft" } });
    fireEvent.click(screen.getByTestId("menu-button"));
    const control = screen.getByTestId("extra-view-switch-sheet");
    expect(control).toHaveAttribute("data-top-menu-close", "true");
    fireEvent.click(control);
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
    expect(input).toHaveValue("phone draft");
    expect(screen.getByTestId("menu-button")).toHaveFocus();
    fireEvent.click(screen.getByTestId("menu-button"));
    expect(screen.getByTestId("extra-view-switch-sheet")).toHaveTextContent("Console view");
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("draws A2A's complete neutral reference graph before the first run without starting one", async () => {
    render(<App />);
    expect(await screen.findByTestId("tp-node-user")).toHaveAttribute("data-state", "idle");
    expect(await screen.findByTestId("tp-node-api")).toHaveAttribute("data-state", "idle");
    expect(screen.getByTestId("console-empty-run")).toHaveTextContent("Only the steps the run actually reports");
    // The adapter test covers neutral edge data; the real-browser check covers painted geometry.
    expect(screen.getByTestId("tokens-empty")).toHaveTextContent("Nothing is fabricated");
    expect(exchangeOne).not.toHaveBeenCalled();
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
  });

  it("the Agent console navigation and Back restore views and the preserved draft", async () => {
    render(<App />);
    const input = await screen.findByTestId("composer-input");
    fireEvent.change(input, { target: { value: "preserved draft" } });
    fireEvent.click(document.querySelector('[data-testid="nav-gate"]'));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(window.location.hash).toBe("#gate");
    fireEvent.click(document.querySelector('[data-testid="nav-console"]'));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(screen.getByTestId("composer-input")).toHaveValue("preserved draft");
    expect(window.location.hash).toBe("#console");
    fireEvent.click(await screen.findByTestId("extra-view-switch"));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(window.location.hash).toBe("#gate");
    fireEvent.click(await screen.findByTestId("extra-view-switch"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe("#console"));
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#gate"));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(screen.getByTestId("composer-input")).toHaveValue("preserved draft");
    window.history.forward();
    await waitFor(() => expect(window.location.hash).toBe("#gate"));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("restores a busy Back destination and its tab without waiting for the run", async () => {
    let releaseExchange;
    exchangeOne.mockReturnValue(new Promise((resolve) => { releaseExchange = resolve; }));
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByTestId("nav-gate"));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    fireEvent.click(screen.getByTestId("nav-console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    fireEvent.click(screen.getByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(exchangeOne).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("nav-diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(screen.getByTestId("nav-console")).toHaveAttribute("aria-current", "page");
    releaseExchange({ ok: true, body: { token, hops: [{ n: 1, label: "late exchange" }] } });
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("console-view")).toBeTruthy();
    expect(window.location.hash).toBe("#console");
  });

  it("returns the kit to the previous Diagram destination without inserting Gate", async () => {
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByTestId("nav-diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(window.location.hash).toBe("#console");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    expect(window.location.hash).toBe("#diagram");
    expect(window.history.state.a2aTab).toBe("diagram");
    expect(window.history.state.consoleView).toBe("details");
    fireEvent.click(screen.getByTestId("nav-console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    window.history.forward();
    await waitFor(() => expect(window.location.hash).toBe("#console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("the Console guide link opens Details rather than only changing the hash", async () => {
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByRole("link", { name: "More about A2A" }));
    await waitFor(() => expect(window.location.hash).toBe("#gate"));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(screen.getByTestId("nav-gate")).toHaveAttribute("aria-current", "page");
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("Back during a Console run restores the current tab and its pending run", async () => {
    let releaseExchange;
    exchangeOne.mockReturnValue(new Promise((resolve) => { releaseExchange = resolve; }));
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByTestId("nav-diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    fireEvent.click(screen.getByTestId("nav-console"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    fireEvent.click(screen.getByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(exchangeOne).toHaveBeenCalledTimes(1));
    expect(window.location.hash).toBe("#console");
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    expect(screen.getByTestId("nav-diagram")).toHaveAttribute("aria-current", "page");
    releaseExchange({ ok: true, body: { token, hops: [{ n: 1, label: "late exchange" }] } });
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    expect(screen.getByTestId("turn-answer-text").textContent).toContain("PERMITTED");
    expect(window.location.hash).toBe("#diagram");
  });

  it("a native authored scenario hash opens Gate Details and runs exactly once", async () => {
    sessionStorage.setItem("a2a-authored-scenario", "a2a-handoff");
    render(<App />);
    await screen.findByTestId("composer-input");
    const link = document.createElement("a");
    link.href = "#scenario-a2a-handoff";
    link.textContent = "Authored scenario";
    document.body.appendChild(link);
    fireEvent.click(link);
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(screen.getByTestId("nav-gate")).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("turn-answer-text").textContent).toContain("PERMITTED");
    link.remove();
  });

  it.each(["diagram", "talk"])("a scenario hash from %s opens Gate, not the previous tab", async (origin) => {
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByTestId(`nav-${origin}`));
    expect(await screen.findByTestId(origin === "diagram" ? "full-diagram" : "talk-track")).toBeTruthy();
    const link = document.createElement("a");
    link.href = "#scenario-a2a-handoff";
    link.textContent = `Authored scenario from ${origin}`;
    document.body.appendChild(link);
    fireEvent.click(link);
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("nav-gate")).toHaveAttribute("aria-current", "page"));
    expect(screen.queryByTestId(origin === "diagram" ? "full-diagram" : "talk-track")).toBeNull();
    expect(window.location.hash).not.toBe(`#${origin}`);
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    link.remove();
  });

  it.each(["console", "diagram"])("an unknown native scenario hash from %s opens Gate without executing a run", async (origin) => {
    render(<App />);
    await screen.findByTestId("composer-input");
    if (origin === "diagram") {
      fireEvent.click(screen.getByTestId("nav-diagram"));
      expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    }
    const link = document.createElement("a");
    link.href = "#scenario-not-a-scenario";
    link.textContent = "Unknown scenario";
    document.body.appendChild(link);
    fireEvent.click(link);
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("nav-gate")).toHaveAttribute("aria-current", "page"));
    expect(screen.queryByTestId("full-diagram")).toBeNull();
    expect(exchangeOne).not.toHaveBeenCalled();
    link.remove();
  });

  it("a preset fills, immediately submits one run, and carries its returned evidence into Details", async () => {
    render(<App />);
    const preset = await screen.findByTestId("console-prompt-a2a-handoff");
    fireEvent.click(preset);
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Handoff"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(exchangeTwo).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("turns").textContent).toContain("Handoff");
    expect(screen.getByTestId("turns").textContent).toContain("PERMITTED");
    await waitFor(() => expect(screen.getByTestId('mock-token-roles')).toBeTruthy());
    expect(screen.getByTestId('mock-token-roles').closest('.console-tokens')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(screen.getByTestId("turns").textContent).toContain("Handoff");
    expect(screen.getByTestId("verdict-banner").textContent).toContain("ALLOWED");
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("nav-gate")).toHaveAttribute("aria-current", "page");
    for (const view of ["sequence", "reel", "topology", "tokens", "flow"]) {
      fireEvent.click(screen.getByTestId(`evtab-${view}`));
      expect(screen.getByTestId("evpanel")).toHaveAttribute("data-view", view);
      if (view === "tokens") {
        const cards = Array.from(document.querySelectorAll('[data-testid^="token-card-"]'));
        expect(cards.map((card) => card.querySelector('b')?.textContent)).toEqual(["1. User token", "2. Agent token", "3. Delegated token"]);
        expect(screen.getByText("Mock semantic records")).toBeTruthy();
        expect(screen.getByText(/not signed JWTs or additional sign-in/)).toBeTruthy();
      }
      if (view === "topology") {
        expect(screen.getByTestId("topology-canvas")).toBeTruthy();
        expect(document.querySelector(".console-flow-legend")).toBeTruthy();
        // Only the three returned network routes become graph edges; the internal
        // gateway evaluation stays in Evidence without becoming a fifth displayed hop.
        // jsdom cannot lay out React Flow's SVG paths; measured route geometry
        // is covered by the real-browser matrix for all four viewport/themes.
        expect(screen.getByTestId("tp-node-agent")).toHaveTextContent("Specialist");
        expect(screen.getByTestId("tp-node-api")).toHaveTextContent("Tool");
      }
    }
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("turns").textContent).toContain("Handoff");
  });

  it("shows a local no-handoff refusal without fabricating a token, trace or gateway stop", async () => {
    render(<App />);
    fireEvent.click(await screen.findByTestId("console-prompt-a2a-plain-act"));
    // Presets visibly fill, then wait PICK_SEND_MS before the same composer Send.
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Plain act"));
    await waitFor(() => expect(screen.getByTestId("turn-answer-text")).toHaveTextContent("DENIED"), { timeout: 3000 });
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Refused before the gateway");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("depth-1 act chain");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Locally computed");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("User: u · actor: g");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("No bearer or request was sent to the gateway");
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("tokens-empty")).toHaveTextContent("Nothing is fabricated");
    expect(screen.getByTestId("tokens-empty")).toHaveTextContent("No token has been carried yet");
    expect(screen.getByText("No trace entries yet. The run’s own requests and responses appear here.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    expect(await screen.findByTestId("evidence-column")).toBeTruthy();
    expect(screen.getByTestId("verdict-banner")).toHaveTextContent("REFUSED");
    fireEvent.click(screen.getByTestId("evtab-tokens"));
    // A2A supplies the same shared TokensView for a returned no-hop refusal;
    // its real empty state replaces the kit's pre-run starter text.
    expect(screen.getByTestId("evpanel")).toHaveAttribute("data-view", "tokens");
    expect(await screen.findByTestId("tokens-empty")).toHaveTextContent("No token has been carried yet");
    expect(screen.queryByText("Nothing is fabricated")).toBeNull();
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
  });

  it("keeps grouped scenarios and only submits a chosen group explicitly", async () => {
    getJson.mockImplementation(async (url) => url.startsWith("/api/info") ? { mode: "mock", realAvailable: false } : { ...STORY, scenarios: [
      STORY.scenarios[0],
      { ...STORY.scenarios[0], id: "a2a-unregistered", title: "Unregistered specialist" },
      { ...STORY.scenarios[0], id: "a2a-protocol", title: "Protocol probe", protocolProbe: true },
    ] });
    render(<App />);
    expect(await screen.findByTestId("console-prompt-a2a-handoff")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Delegation" })).toBeTruthy();
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: "Authorization" } });
    expect(screen.getByTestId("console-prompt-a2a-unregistered")).toBeTruthy();
    expect(screen.queryByTestId("console-prompt-a2a-handoff")).toBeNull();
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("console-prompt-a2a-unregistered"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Unregistered specialist"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(exchangeOne).toHaveBeenCalledTimes(1);
  });

  it("preserves a returned authorization refusal without turning it into an operational error", async () => {
    runTool.mockResolvedValue({ ok: false, status: 403, body: { decision: "DENY", stage: "policy", code: "unregistered_specialist", reason: "WHO is acting is not registered", hops: [{ n: 1, label: "Gateway authorization refusal", response: "HTTP/1.1 403 unregistered" }] } });
    render(<App />);
    fireEvent.click(await screen.findByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Handoff"));
    await waitFor(() => expect(screen.getByTestId("turns").textContent).toContain("DENIED"), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("verdict-banner")).toHaveTextContent("REFUSED");
    expect(screen.getByTestId("verdict-banner")).toHaveTextContent("WHO is acting");
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("evtab-tokens"));
    expect(screen.getByTestId("evpanel")).toHaveAttribute("data-view", "tokens");
  });

  it("only Send submits typed input and an unknown request has an explicit unmatched reply", async () => {
    render(<App />);
    const input = await screen.findByTestId("composer-input");
    fireEvent.change(input, { target: { value: "not a preset" } });
    fireEvent.click(screen.getByTestId("composer-send"));
    expect(await screen.findByTestId("turn-answer-text")).toHaveTextContent("Choose one of the existing scenarios exactly as listed");
    expect(exchangeOne).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Handoff" } });
    fireEvent.click(screen.getByTestId("composer-send"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    expect(exchangeOne).toHaveBeenCalledTimes(1);
  });

  it("Reset clears a returned run without replaying it", async () => {
    render(<App />);
    fireEvent.click(await screen.findByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Handoff"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1), { timeout: 3000 });
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(resetWorkspace).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(""));
    expect(screen.queryByTestId("turn-answer-text")).toBeNull();
    expect(screen.getByTestId("console-empty-run")).toBeTruthy();
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(exchangeTwo).toHaveBeenCalledTimes(1);
    expect(runTool).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("lab-details")).toBeTruthy();
    expect(exchangeOne).toHaveBeenCalledTimes(1);
  });

  it.each([false, "reject"])("a preset picked during failed server Reset is retained but never auto-submits (%s)", async (failure) => {
    let finishReset;
    resetWorkspace.mockImplementationOnce(() => new Promise((resolve, reject) => { finishReset = () => failure === "reject" ? reject(new Error("offline")) : resolve(false); }));
    render(<App />);
    await screen.findByTestId("composer-input");
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(resetWorkspace).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("console-prompt-a2a-plain-act"));
    finishReset();
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Plain act"));
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(screen.getByTestId("composer-input")).toHaveValue("Plain act");
    expect(screen.queryByText(/Started over/)).toBeNull();
    expect(exchangeOne).not.toHaveBeenCalled();
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
  });

  it("does not accept a late run after Reset or submit it again", async () => {
    let releaseExchange;
    exchangeOne.mockReturnValue(new Promise((resolve) => { releaseExchange = resolve; }));
    render(<App />);
    const input = await screen.findByTestId("composer-input");
    fireEvent.change(input, { target: { value: "Handoff" } });
    fireEvent.click(screen.getByTestId("composer-send"));
    await waitFor(() => expect(exchangeOne).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(resetWorkspace).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("turn-answer-text")).toBeNull());
    expect(screen.queryByTestId("turn")).toBeNull();
    releaseExchange({ ok: true, body: { token, hops: [{ n: 1, label: "late exchange" }] } });
    await waitFor(() => expect(screen.queryByTestId("turn")).toBeNull());
    expect(screen.queryByTestId("turn-answer-text")).toBeNull();
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
    expect(screen.getByTestId("console-empty-run")).toBeTruthy();
  });

  it("preserves a stubbed Real upstream failure as an operational error in the same Chat", async () => {
    getJson.mockImplementation(async (url) => url.startsWith("/api/info") ? { mode: "real", realAvailable: true, hosted: false } : STORY);
    exchangeTwo.mockResolvedValue({ ok: false, status: 503, body: { detail: "Issuer unavailable", hops: [{ n: 2, label: "issuer refusal", response: "HTTP/1.1 503 unavailable" }] } });
    render(<App />);
    fireEvent.click(await screen.findByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Handoff"));
    await waitFor(() => expect(screen.getByTestId("turn-answer-text")).toHaveTextContent("Issuer unavailable"), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("verdict-banner")).toHaveTextContent("ERROR");
    fireEvent.click(screen.getByTestId("evtab-flow"));
    expect(screen.getByTestId("evpanel")).toHaveTextContent("HTTP/1.1 503 unavailable");
    expect(runTool).not.toHaveBeenCalled();
    expect(exchangeOne).toHaveBeenCalledTimes(1);
  });

  it("rearranges only the compact supplied-graph geometry without changing actors or routes", () => {
    const neutral = { user: [0, 0], portal: [190, 0], generalist: [390, 0], gateway: [600, 0], agent: [810, 0], api: [1020, 0], idp: [390, 145], registry: [600, 145], idp2: [810, 145] };
    const graph = {
      nodes: Object.entries(neutral).map(([id, [x, y]]) => ({ id, label: id, x, y })),
      edges: [{ source: "user", target: "portal", hop: null }, { source: "api", target: "idp2", hop: null }, { source: "gateway", target: "tool", hop: null }],
    };
    const desktop = graphForConsoleTopology(graph, false);
    const phone = graphForConsoleTopology(graph, true);
    // A desktop supplied graph keeps its own readable 190/210px horizontal spacing.
    // The former 100.5px compact pitch was applied here too, overlapping 150px cards.
    expect(desktop.nodes.find((node) => node.id === "portal")).toMatchObject({ x: 190, y: 0 });
    expect(desktop.nodes.find((node) => node.id === "registry")).toMatchObject({ x: 600, y: 145 });
    expect(phone.nodes.map((node) => node.id)).toEqual(desktop.nodes.map((node) => node.id));
    expect(phone.edges).toEqual(desktop.edges);
    expect(Object.fromEntries(phone.nodes.map((node) => [node.id, { x: node.x, y: node.y }]))).toEqual({
      user: { x: 0, y: 0 }, portal: { x: 100.5, y: 0 }, generalist: { x: 201, y: 0 },
      idp: { x: 0, y: 100 }, gateway: { x: 100.5, y: 100 }, registry: { x: 201, y: 100 },
      agent: { x: 0, y: 200 }, idp2: { x: 100.5, y: 200 }, api: { x: 201, y: 200 },
    });
    expect(Math.max(...phone.nodes.map((node) => node.y))).toBe(200);
    const returnedOnly = graphForConsoleTopology({ nodes: graph.nodes.map(({ id, label }) => ({ id, label })), edges: graph.edges }, true, graph);
    expect(returnedOnly.nodes.filter((node) => node.id === "agent")[0]).toMatchObject({ x: 0, y: 200 });
    expect(returnedOnly.nodes.filter((node) => node.id === "generalist")[0]).toMatchObject({ x: 201, y: 0 });
    // A selected run can retain the specialist -> api / registry branch from the neutral map.
    // Every resulting actor must join the same three compact rows, not retain a desktop x/y.
    const returnedGraph = {
      nodes: [{ id: "specialist" }, { id: "gateway" }, { id: "registry" }, { id: "tool" }],
      edges: [{ source: "gateway", target: "tool", label: "Tool dispatch", hop: { n: 3 } }],
    };
    const returned = graphForConsoleTopology(returnedGraph, true, graph);
    expect(Object.fromEntries(returned.nodes.map((node) => [node.id, { x: node.x, y: node.y }]))).toEqual({
      agent: { x: 0, y: 200 }, gateway: { x: 100.5, y: 100 }, registry: { x: 201, y: 100 }, api: { x: 201, y: 200 },
    });
    // Special cases are scoped to a real returned tool hop; neutral reference edges never move.
    expect(new Set(returned.nodes.map((node) => `${node.x},${node.y}`)).size).toBe(returned.nodes.length);
    const tablet = graphForConsoleTopology(returnedGraph, true, graph, true);
    const tabletPositions = Object.fromEntries(tablet.nodes.map((node) => [node.id, node]));
    expect(tabletPositions.agent).toMatchObject({ x: 0, y: 0 });
    expect(tabletPositions.api).toMatchObject({ x: 201, y: 0 });
    // Desktop neighbours keep the tool caption inside; compact routes have bounded detours.
    for (const compact of [false, true]) {
      const projected = graphForConsoleTopology(returnedGraph, compact, graph, compact);
      const positions = Object.fromEntries(projected.nodes.map((node) => [node.id, { ...node, width: compact ? 97 : 150, height: node.id === "gateway" ? 40 : 54 }]));
      const hops = hopsForConsoleTopology([
        { n: 1, from: "gateway", to: "registry" },
        { n: 2, from: "specialist", to: "gateway" },
        { n: 3, from: "gateway", to: "tool" },
      ]);
      expect(positions.agent).toMatchObject(compact ? { x: 0, y: 0 } : { x: 390, y: 145 });
      expect(positions.api).toMatchObject(compact ? { x: 201, y: 0 } : { x: 1020, y: 145 });
      const routes = routeArrows(hops, positions, compact ? { width: 97, height: 54 } : { width: 150, height: 56 });
      expect(routes[1].sag).toBeUndefined();
      expect(["r", "b"]).toContain(routes[1].s);
      if (compact && routes[2].sag !== undefined) expect(routes[2].sag).toBeLessThanOrEqual(74);
      else expect(routes[2]).toEqual({ s: "r", t: "l" });
    }
    expect(phone.nodes.filter((node) => ["idp", "idp2", "registry"].includes(node.id)).map((node) => node.label)).toEqual(["Identity #1", "Registry", "Identity #2"]);
    expect(desktop.nodes).toEqual(graph.nodes);
    // Neutral reference routes have no returned hop and must retain their original geometry.
    const neutralReturned = graphForConsoleTopology({ nodes: [], edges: [{ source: "gateway", target: "tool", hop: null }] }, false, graph);
    expect(neutralReturned.nodes).toEqual([]);
    expect(neutralReturned.edges[0]).toMatchObject({ source: "gateway", target: "api", hop: null });
    expect(graphForConsoleTopology(null, true)).toBeNull();
  });

  it("applies the supplied actor aliases to returned route endpoints", () => {
    const hops = [{ n: 1, from: "specialist", to: "gateway" }, { n: 3, from: "gateway", to: "registry" }, { n: 4, from: "gateway", to: "tool" }];
    expect(hopsForConsoleTopology(hops)).toEqual([{ n: 1, from: "agent", to: "gateway" }, { n: 3, from: "gateway", to: "registry" }, { n: 4, from: "gateway", to: "api" }]);
    expect(hops).toEqual([{ n: 1, from: "specialist", to: "gateway" }, { n: 3, from: "gateway", to: "registry" }, { n: 4, from: "gateway", to: "tool" }]);
  });

  it("sizes the guide and empty diagram to their content instead of stretching them into blank rows", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/console-followup.css", "utf8");
    expect(css).toMatch(/main\.console-view \{[\s\S]*grid-template-rows:\s*max-content max-content minmax\(200px, 1fr\)/);
    expect(css).toMatch(/main\.console-view \.console-intro \{ min-height: fit-content/);
    expect(css).toMatch(/grid-template-areas: "intro intro" "summary summary" "guide guide" "journey journey"/);
    expect(css).toMatch(/@media \(min-width: 601px\) and \(max-height: 700px\)/);
    expect(css).toMatch(/--console-grid-min:\s*0px/);
    expect(css).toMatch(/\.console-chat > \.ca-slot > \.work\.console-view \{[^}]*height: auto/);
    expect(css).not.toMatch(/main\.console-view \.console-summary,\s*\n/);
    // A neutral supplied graph is content, not an empty zero-height grid row (real-browser regression).
    expect(css).not.toMatch(/main\.console-view \.console-diagram__canvas[^{]*\{[^}]*height:\s*\d+px\s*!important/);
    expect(css).toMatch(/@media \(max-width: 600px\) \{[\s\S]*main\.console-view \{ height: auto;/);
    expect(css).toMatch(/@media \(max-width: 600px\) \{[\s\S]*grid-template-rows: auto auto auto;/);
    expect(css).toMatch(/main\.console-view \.console-diagram__canvas \{ min-height: 60px;/);
    expect(css).toMatch(/\[data-empty="true"\] main\.console-view \.console-diagram__canvas \{ min-height: 60px; grid-template-rows: auto minmax\(226px, 1fr\) auto; overflow-y: auto;/);
    expect(css).toMatch(/:not\(:has\(\.console-empty\)\) \{ min-height: 60px; grid-template-rows: auto minmax\(206px, 1fr\); overflow-y: auto;/);
    // Keep every readable actor inside at tablet width, and Chat usable above three evidence columns.
    const tabletLayout = css.slice(css.lastIndexOf("@media (min-width: 601px) and (max-width: 1100px)"), css.lastIndexOf("@media (max-width: 600px)"));
    expect(tabletLayout).toMatch(/\.console-view \.console-chat \{ grid-column: 1 \/ -1; grid-row: 1; height: 220px; min-height: 220px; \}/);
    expect(tabletLayout).not.toMatch(/grid-template-columns: clamp\(/);
    // Bounded supplied-graph fitting is supplier-owned. Local 460px overrides enlarge the
    // inner canvas without fitting its actors, so names looked large but escaped the diagram.
    expect(css).not.toMatch(/main\.console-view \.console-diagram__canvas[^\n]*minmax\(460px/);
    expect(css).not.toMatch(/main\.console-view \.console-diagram \.tp-canvas \{ min-height: 460px;/);
    expect(css).toMatch(/main\.console-view \.console-diagram \.tp-node\[data-console="true"\] \{ width: 97px; min-width: 97px;/);
    expect(css).toMatch(/main\.console-view \.console-flow-legend \{ right: -104px;/);
    expect(css).not.toMatch(/\.tp-node__name[^}]*text-overflow: ellipsis/);
    expect(css).not.toMatch(/main\.console-view \.console-grid \{ order: 2;/);
    // Details keeps the kit's docked width on its supplied wrapper; otherwise a
    // 1482px flex child leaves a 26px evidence column and its own scroller escapes.
    expect(css).toMatch(/\.work\[data-agent-sized\] \.console-agent--standard\[data-flow="details"\][^\n]*\{ flex: 0 0 var\(--agent-w\);/);
    expect(css).toMatch(/\.work \.sq-scroll \{ min-width: 0; \}/);
    // An empty list or hidden starter must not retain a padded phone scroller over the dock.
    expect(css).toMatch(/@media \(max-width: 600px\) \{[\s\S]*\.console-view \[data-flow="console"\] \.agentcol__body:has\(\.starters\),\n  \.console-view \[data-flow="console"\] \.agentcol__body:has\(\.turns:empty\) \{ display: none; \}/);
    expect(css).not.toMatch(/main\.console-view \.console-diagram__resize \{ display: none/);
    render(<App />);
    // Canonical's empty greeting removes turns instead of retaining a padded empty list.
    expect(await screen.findByTestId("console-empty-run")).toBeInTheDocument();
    expect(document.querySelector('[data-empty="true"]')).toBeInTheDocument();
    expect(screen.getByTestId("composer-input")).toBeInTheDocument();
    expect(exchangeOne).not.toHaveBeenCalled();
  });

  it("changes the rendered diagram height after a run and after Reset", async () => {
    render(<App />);
    await screen.findByTestId("composer-input");
    const separator = () => screen.getByRole("separator", { name: "Diagram height" });
    const canvas = () => screen.getByTestId("console-diagram-canvas");
    const initial = Number(separator().getAttribute("aria-valuenow"));
    fireEvent.keyDown(separator(), { key: "ArrowDown" });
    expect(canvas()).toHaveStyle({ height: `${initial + 40}px` });
    fireEvent.click(screen.getByTestId("console-prompt-a2a-handoff"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue("Handoff"));
    await screen.findByTestId("console-progress-status");
    const before = Number(separator().getAttribute("aria-valuenow"));
    fireEvent.keyDown(separator(), { key: "ArrowDown" });
    expect(separator()).toHaveAttribute("aria-valuenow", String(before + 40));
    expect(canvas()).toHaveStyle({ height: `${before + 40}px` });
    const resetHeight = before + 40;
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(document.querySelector(".a2a-console-host")).toHaveAttribute("data-empty", "true"));
    expect(canvas()).toHaveStyle({ height: `${resetHeight}px` });
    fireEvent.keyDown(separator(), { key: "ArrowUp" });
    expect(canvas()).toHaveStyle({ height: `${resetHeight - 40}px` });
  });

  it("opens the full reference Diagram rather than the returned-only Console request flow", async () => {
    render(<App />);
    await screen.findByTestId("composer-input");
    expect(screen.queryByTestId("full-diagram")).toBeNull();
    fireEvent.click(screen.getByTestId("nav-diagram"));
    expect(await screen.findByTestId("full-diagram")).toBeTruthy();
    expect(exchangeOne).not.toHaveBeenCalled();
  });
});
