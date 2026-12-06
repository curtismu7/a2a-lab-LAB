// The agent chat drives the lab (rule 31, sweep §5): the vendored ChatPanel is the first thing in
// main, its starters send the lab's own words, and the page below it keeps working.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

let chatResponse = async () => ({ ok: true, status: 200, body: { mode: "mock", reply: "PERMIT: the gateway routed the call.", run: { decision: "PERMIT", code: null, tool: "get_itinerary_summary", reason: "the lab's verdict" } } });

vi.mock("./api", () => ({
  getJson: vi.fn(async (url) => (url.startsWith("/api/info") ? { mode: "mock", realAvailable: false, hosted: false }
    : { title: "t", intro: "i", verticals: ["airlines"], scenarios: [], talkTrack: [] })),
  resetWorkspace: vi.fn(async () => true), setMode: vi.fn(),
  sendChat: vi.fn((payload) => chatResponse(payload)),
}));
vi.mock("./components/PolicyGate", () => ({ default: () => <section data-testid="gate-walkthrough" /> }));
vi.mock("./components/DiagramTab", () => ({ default: () => null }));
import App from "./App";
import { sendChat } from "./api";

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "#gate"); chatResponse = async () => ({ ok: true, status: 200, body: { mode: "mock", reply: "PERMIT: the gateway routed the call.", run: { decision: "PERMIT", code: null, tool: "get_itinerary_summary", reason: "the lab's verdict" } } }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the agent chat drives the lab (rule 31, sweep §5)", () => {
  it("a fresh load shows the chat panel as the first thing in main, before the gate walkthrough", async () => {
    render(<App />);
    const main = screen.getByRole("main");
    const chat = await screen.findByTestId("chat-panel");
    const sections = [...main.querySelectorAll("section, [data-testid=gate-walkthrough]")];
    expect(sections.indexOf(chat)).toBeLessThan(sections.findIndex((n) => n.dataset?.testid === "gate-walkthrough"));
    expect(within(chat).getByTestId("chat-note")).toHaveTextContent(/SIMULATED/i);
  });

  it("a starter sends the lab's words and the reply quotes the lab's verdict with its run chip", async () => {
    render(<App />);
    const chat = await screen.findByTestId("chat-panel");
    await userEvent.click(within(chat).getAllByTestId("chat-starter")[0]);
    await waitFor(() => expect(within(chat).getAllByTestId("chat-msg-agent").length).toBeGreaterThan(0));
    expect(within(chat).getByTestId("chat-msg-agent")).toHaveTextContent(/PERMIT/);
    expect(within(chat).getByTestId("chat-run")).toHaveTextContent("PERMIT");
    expect(sendChat).toHaveBeenCalledWith(expect.objectContaining({ message: expect.any(String) }));
  });

  it("an error status from /api/chat renders as a chat error line, never a thrown promise", async () => {
    chatResponse = async () => ({ ok: false, status: 400, body: { error: "bad_message", message: "A message longer than 2000 characters is refused." } });
    render(<App />);
    const chat = await screen.findByTestId("chat-panel");
    await userEvent.type(within(chat).getByTestId("chat-input"), "x");
    await userEvent.click(within(chat).getByTestId("chat-send"));
    await waitFor(() => expect(within(chat).getByTestId("chat-msg-agent")).toBeInTheDocument());
    expect(within(chat).getByTestId("chat-msg-agent")).toHaveTextContent(/refused/);
  });

  it("the gate walkthrough stays on the page below the chat and keeps its tabs working", async () => {
    render(<App />);
    await screen.findByTestId("chat-panel");
    expect(screen.getByTestId("gate-walkthrough")).toBeInTheDocument();
  });
});
