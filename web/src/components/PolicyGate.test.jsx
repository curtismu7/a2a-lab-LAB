import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PolicyGate, { Hops, Verdict } from "./PolicyGate";
import useA2aRun from "../useA2aRun.js";
import { setJsonView } from "./JsonPane.jsx";

vi.mock("../api", () => ({
  runTool: vi.fn(),
  getRegistry: vi.fn(async () => ({ specialists: ["itinerary-specialist", "rebooking-specialist"] })),
  setRegistration: vi.fn(async (p) => ({ ok: true, status: 200, body: { ...p, specialists: [] } })),
  exchangeOne: vi.fn(),
  exchangeTwo: vi.fn(),
  getAgentCard: vi.fn(async () => ({ name: "Generalist Travel Agent", skills: [{ id: "itinerary" }] })),
  getRunObservability: vi.fn(async () => ({ record: null, message: "No run yet" })),
}));

import { runTool, exchangeOne, exchangeTwo } from "../api";

const STORY = {
  vertical: "airlines",
  cast: { castSpecialist1: "itinerary-specialist", castSpecialist2: "rebooking-specialist", castTool: "get_itinerary_summary", castScope: "a2a:get_itinerary_summary" },
  tokenLabel: "TOKEN-LABEL",
  tools: [{ name: "get_itinerary_summary", tier: "specialist", lesson: "" }],
  facts: [{ id: "f1", status: "measured", text: "a fact", source: "src" }],
  scenarios: [
    { id: "a2a-handoff", title: "UC2 handoff", user: "demoUser", generalist: "generalist-agent", specialist: "itinerary-specialist", scope: "a2a:get_itinerary_summary", expected: "PERMIT", lesson: "the lesson" },
    { id: "a2a-unregistered", title: "UC2.6 unregistered", user: "demoUser", generalist: "generalist-agent", specialist: "rogue-specialist", scope: "a2a:get_itinerary_summary", expected: "DENY", lesson: "denied" },
    { id: "a2a-plain-act", title: "plain act", user: "demoUser", generalist: "generalist-agent", specialist: null, scope: "a2a:get_itinerary_summary", expected: "DENY", lesson: "refused" },
    { id: "a2a-protocol", title: "protocol beat", user: "demoUser", generalist: "generalist-agent", specialist: "itinerary-specialist", scope: "a2a:get_itinerary_summary", protocolProbe: true, expected: "PERMIT", lesson: "401 first" },
  ],
};

beforeEach(() => { vi.clearAllMocks(); setJsonView("form"); });

describe("Verdict", () => {
  it("renders the empty state and the A2A stage wording", () => {
    render(<Verdict run={null} />);
    expect(screen.getByTestId("verdict-empty")).toBeTruthy();
    render(<Verdict run={{ decision: "PERMIT", stage: "policy", user: "u", act: { sub: "s", act: { sub: "g" } }, chainDepth: 2, scope: "a2a:get_itinerary_summary" }} />);
    expect(screen.getByTestId("verdict").textContent).toContain("fully attributable");
    expect(screen.getByTestId("who").textContent).toContain("s -> g");
    expect(screen.getByTestId("who").textContent).toContain("chain depth 2");
  });
  it("does not call a permitted Real gateway response a refusal", () => {
    render(<Verdict run={{ decision: "PERMIT", stage: "gateway", reason: "The configured gateway accepted message/send." }} />);
    expect(screen.getByTestId("stage").textContent).toBe("Stage: the GATEWAY accepted the specialist call");
    expect(screen.getByTestId("stage").textContent).not.toContain("refused");
    render(<Verdict run={{ decision: "DENY", stage: "gateway" }} />);
    expect(screen.getAllByTestId("stage").at(-1).textContent).toBe("Stage: the GATEWAY refused the call");
  });
});

describe("Hops", () => {
  it("renders each hop with its label", () => {
    render(<Hops hops={[{ n: 1, label: "one", request: "r", response: "s" }, { n: 2, label: "two", request: "r2", response: "s2" }]} traceId="abc" />);
    expect(screen.getByTestId("hops").textContent).toContain("one");
    expect(screen.getByTestId("hops").textContent).toContain("two");
  });
});

describe("PolicyGate", () => {
  function Harness({ id = null, mode = "mock", resetSignal = 0, onRun = null, rawHops = false }) {
    const controller = useA2aRun({ story: STORY, mode, requestedId: id, resetSignal, onRun });
    return <><PolicyGate story={STORY} controller={controller} mode={mode} /><button type="button" data-testid="test-run" onClick={() => controller.runScenario(id || controller.selectedId)}>Run scenario</button>{rawHops && controller.run?.hops?.length > 0 && <Hops hops={controller.run.hops} traceId={controller.run.traceId} />}</>;
  }
  const start = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByTestId("test-run"));
  };

  it("does not submit on mount or Details navigation", () => {
    render(<Harness id="a2a-handoff" />);
    expect(exchangeOne).not.toHaveBeenCalled();
    expect(screen.getByTestId("verdict-empty")).toBeTruthy();
  });

  it("runs the happy handoff only after its explicit scenario action", async () => {
    const t1 = { sub: "demoUser", act: { sub: "generalist-agent" }, scope: "a2a:get_itinerary_summary" };
    const t2 = { sub: "demoUser", act: { sub: "itinerary-specialist", act: { sub: "generalist-agent" } }, scope: "a2a:get_itinerary_summary" };
    exchangeOne.mockResolvedValue({ ok: true, body: { token: t1 } });
    exchangeTwo.mockResolvedValue({ ok: true, body: { token: t2 } });
    runTool.mockResolvedValue({ ok: true, status: 200, body: { decision: "PERMIT", stage: "policy", user: "demoUser", act: t2.act, chainDepth: 2, scope: t2.scope, hops: [{ n: 1, label: "x", request: "r", response: "s" }], traceId: "t" } });
    render(<Harness id="a2a-handoff" />);
    await start();
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("PERMITTED"));
    expect(exchangeOne).toHaveBeenCalledWith({ user: "demoUser", generalist: "generalist-agent", scope: "a2a:get_itinerary_summary" }, "airlines");
    expect(exchangeTwo).toHaveBeenCalledWith({ generalistToken: t1, specialist: "itinerary-specialist", scope: "a2a:get_itinerary_summary" }, "airlines");
    expect(runTool).toHaveBeenCalledWith({ token: t2, tool: "get_itinerary_summary" }, "airlines");
  });

  it("UC2.6: shows the DENY reason for an unregistered specialist", async () => {
    const t1 = { sub: "demoUser", act: { sub: "generalist-agent" }, scope: "s" };
    const t2 = { sub: "demoUser", act: { sub: "rogue-specialist", act: { sub: "generalist-agent" } }, scope: "s" };
    exchangeOne.mockResolvedValue({ ok: true, body: { token: t1 } });
    exchangeTwo.mockResolvedValue({ ok: true, body: { token: t2 } });
    runTool.mockResolvedValue({ ok: false, status: 403, body: { decision: "DENY", stage: "policy", code: "unregistered_specialist", reason: "keys on WHO is acting", user: "demoUser", act: t2.act, chainDepth: 2, hops: [], traceId: "t" } });
    render(<Harness id="a2a-unregistered" />);
    await start("a2a-unregistered");
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("DENIED"));
    expect(screen.getByTestId("verdict").textContent).toContain("WHO is acting");
  });

  it("plain-act scenario explains the depth-1 refusal", async () => {
    exchangeOne.mockResolvedValue({ ok: true, body: { token: { sub: "demoUser", act: { sub: "g" }, scope: "s" } } });
    render(<Harness id="a2a-plain-act" />);
    await start("a2a-plain-act");
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("DENIED"));
    expect(screen.getByTestId("verdict").textContent).toContain("no handoff");
  });

  it("protocol probe expects a 401 first, then runs the handoff", async () => {
    runTool.mockResolvedValueOnce({ ok: false, status: 401, body: { decision: "DENY", stage: "protocol", code: "missing_bearer", reason: "No bearer token: the A2A gateway answers 401 before anything else.", hops: [{ n: 1, label: "a", request: "r", response: "s" }, { n: 2, label: "b", request: "r", response: "HTTP/1.1 401\ncode: missing_bearer" }], traceId: "t" } });
    const t1 = { sub: "u", act: { sub: "g" }, scope: "s" };
    const t2 = { sub: "u", act: { sub: "s", act: { sub: "g" } }, scope: "s" };
    exchangeOne.mockResolvedValue({ ok: true, body: { token: t1 } });
    exchangeTwo.mockResolvedValue({ ok: true, body: { token: t2 } });
    runTool.mockResolvedValueOnce({ ok: true, status: 200, body: { decision: "PERMIT", stage: "policy", user: "u", act: t2.act, chainDepth: 2, hops: [{ n: 1, label: "c", request: "r", response: "s" }], traceId: "t" } });
    const onRun = vi.fn();
    render(<Harness id="a2a-protocol" onRun={onRun} />);
    await start("a2a-protocol");
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("PERMITTED"));
    expect(runTool).toHaveBeenNthCalledWith(1, { tool: "get_itinerary_summary" }, "airlines");
    expect(onRun).toHaveBeenLastCalledWith(expect.objectContaining({ decision: "PERMIT", hops: [expect.objectContaining({ n: 1, label: "a" }), expect.objectContaining({ n: 2, label: "b" }), expect.objectContaining({ n: 3, label: "c" })] }));
    expect(exchangeOne).toHaveBeenCalled();
  });

  it("Real exchange-only scenario reports the received exchange, never a fabricated gateway DENY", async () => {
    exchangeOne.mockResolvedValue({ ok: true, body: { token: { sub: "u", act: { sub: "g" }, scope: "s" }, traceId: "trace-one", hops: [{ n: 1, label: "Received actor token", request: "redacted request", response: "HTTP/1.1 200 received" }] } });
    const user = userEvent.setup();
    render(<PolicyGate story={STORY} requestedId="a2a-plain-act" mode="real" />);
    await user.click(screen.getByTestId("ex1-run"));
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("EXCHANGE COMPLETE"));
    expect(screen.getByTestId("verdict").textContent).not.toContain("DENIED");
    expect(screen.getByTestId("hops").textContent).toContain("HTTP/1.1 200 received");
    expect(exchangeTwo).not.toHaveBeenCalled(); expect(runTool).not.toHaveBeenCalled();
  });

  it("Real manual exchanges and a failed gateway call retain every returned hop in the shared run", async () => {
    const token1 = { sub: "u", act: { sub: "g" } };
    const token2 = { sub: "u", act: { sub: "s", act: { sub: "g" } } };
    exchangeOne.mockResolvedValue({ ok: true, body: { token: token1, hops: [{ n: 0, label: "exchange one", response: "HTTP/1.1 200 one" }], traceId: "trace-one" } });
    exchangeTwo.mockResolvedValue({ ok: true, body: { token: token2, hops: [{ n: 0, label: "exchange two", response: "HTTP/1.1 200 two" }], traceId: "trace-two" } });
    runTool.mockResolvedValue({ ok: false, status: 403, body: { decision: "DENY", stage: "gateway", hops: [{ n: 1, label: "gateway refusal", response: "HTTP/1.1 403 refused safely" }] } });
    const user = userEvent.setup();
    render(<PolicyGate story={STORY} resetSignal={0} requestedId="a2a-handoff" mode="real" />);
    await user.click(screen.getByTestId("ex1-run"));
    await waitFor(() => expect(screen.getByTestId("ex2-run").disabled).toBe(false));
    await user.click(screen.getByTestId("ex2-run"));
    await waitFor(() => expect(screen.getByTestId("call-run").disabled).toBe(false));
    await user.click(screen.getByTestId("call-run"));
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("DENIED"));
    const text = screen.getByTestId("hops").textContent;
    expect(text).toContain("exchange one"); expect(text).toContain("exchange two"); expect(text).toContain("gateway refusal");
    expect([...screen.getByTestId("hops").querySelectorAll("summary")].map((n) => n.textContent)).toEqual(["1. exchange one", "2. exchange two", "3. gateway refusal"]);
    expect(exchangeTwo).toHaveBeenCalledWith(expect.objectContaining({ generalistToken: token1 }), "airlines");
  });

  it("Reset discards a late manual response and its stale handle and result", async () => {
    let release;
    exchangeOne.mockResolvedValue({ ok: true, body: { token: { act: { sub: "g" } } } });
    runTool.mockResolvedValue({ ok: true, body: { decision: "PERMIT" } }); exchangeTwo.mockResolvedValue({ ok: true, body: { token: {} } });
    const user = userEvent.setup();
    const { rerender } = render(<PolicyGate story={STORY} resetSignal={0} requestedId="a2a-handoff" mode="real" />);
    exchangeOne.mockReturnValue(new Promise((r) => { release = () => r({ ok: true, body: { token: { id: "rt_v1_stale", sub: "old" }, hops: [{ n: 1, label: "stale evidence", response: "old" }] } }); }));
    await user.click(screen.getByTestId("ex1-run"));
    rerender(<PolicyGate story={STORY} resetSignal={1} requestedId="a2a-handoff" mode="real" />);
    release();
    await waitFor(() => expect(screen.getByTestId("ex2-run").disabled).toBe(true));
    expect(screen.queryByTestId("verdict")).toBeNull();
    expect(screen.getByTestId("chain-view").textContent).not.toContain("sub=old");
    expect(screen.queryByText("stale evidence")).toBeNull();
  });

  it("a failed automatic exchange keeps upstream error evidence in the Decision panel", async () => {
    exchangeOne.mockResolvedValue({ ok: false, status: 502, body: { error: "upstream_unavailable", detail: "issuer refused safely", traceId: "trace-failed", hops: [{ n: 1, label: "failed exchange", response: "HTTP/1.1 503 received refusal" }] } });
    render(<Harness id="a2a-handoff" mode="real" rawHops />);
    await start();
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("UPSTREAM ERROR"));
    expect(screen.getByTestId("verdict").textContent).toContain("issuer refused safely");
    expect(screen.getByTestId("hops").textContent).toContain("HTTP/1.1 503 received refusal");
  });

  it("registry board: register and revoke flip the live registry", async () => {
    const user = userEvent.setup();
    render(<PolicyGate story={STORY} resetSignal={0} requestedId={null} onSelect={() => {}} />);
    await screen.findByTestId("registry-board");
    await user.click(screen.getByTestId("reg-add"));
    await waitFor(() => expect(screen.getByTestId("reg-msg").textContent).toContain("registered"));
    await user.click(screen.getByTestId("reg-remove"));
    await waitFor(() => expect(screen.getByTestId("reg-msg").textContent).toContain("revoked"));
  });

  it("renders the Agent Card panel and the fact statuses", async () => {
    render(<PolicyGate story={STORY} resetSignal={0} requestedId={null} onSelect={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("agent-card").textContent).toContain("Generalist Travel Agent"));
    expect(screen.getByTestId("facts").textContent).toContain("measured");
  });

  it("Rule 24: the Agent Card and the scenario input go through JsonPane (Form | JSON), the lab's own keys are hot", async () => {
    const user = userEvent.setup();
    render(<PolicyGate story={STORY} resetSignal={0} requestedId={null} onSelect={() => {}} />);
    const card = await screen.findByTestId("agent-card");
    // Form view: a label and a value per field, the lab's hot keys marked.
    expect(card.className).toContain("json--form");
    const hotKeys = [...card.querySelectorAll('[data-hot="true"] > .jform__k')].map((n) => n.textContent);
    expect(hotKeys).toEqual(expect.arrayContaining(["name", "skills"]));
    const scen = screen.getByTestId("scenario-prefs");
    const scenHot = [...scen.querySelectorAll('[data-hot="true"] > .jform__k')].map((n) => n.textContent);
    expect(scenHot).toEqual(expect.arrayContaining(["specialist", "scope", "expected"]));
    expect(scenHot).not.toContain("user");
    // JSON view: the exact text, keys in the hot colour, and no capped pane.
    await user.click(screen.getByTestId("agent-card-raw"));
    const raw = screen.getByTestId("agent-card");
    expect(raw.tagName).toBe("PRE");
    expect(raw.textContent).toContain('"name": "Generalist Travel Agent"');
    expect(raw.querySelector(".jtok--hot")?.textContent).toBe('"name"');
    expect(raw.className).not.toMatch(/max|scroll/);
    expect(screen.getByTestId("agent-card-box").querySelector(".jsonbox__toggle").textContent).toBe("FormJSON");
  });

  it("Rule 24: a hop's HTTP transcript with a JSON body keeps its headers as text and gives the body its own Form | JSON pane", () => {
    const request = 'POST https://a2a.example/a2a\nAuthorization: Bearer <delegated: sub=u>\ncontent-type: application/json\n\n{"jsonrpc":"2.0","id":1,"method":"message/send","params":{"skill":"get_itinerary_summary"}}';
    render(<Hops hops={[{ n: 1, label: "one", request, response: "traceparent: 00-aa-bb-01" }]} traceId="abc" />);
    const head = screen.getByLabelText("Request of hop 1 headers");
    expect(head.tagName).toBe("PRE");
    expect(head.textContent).toContain("Authorization: Bearer <delegated: sub=u>");
    expect(head.textContent).not.toContain("jsonrpc");
    const body = screen.getByLabelText("Request of hop 1 body");
    expect(body.className).toContain("json--form");
    const hot = [...body.querySelectorAll('[data-hot="true"] > .jform__k')].map((n) => n.textContent);
    expect(hot).toEqual(expect.arrayContaining(["method"]));
    expect(screen.getByRole("group", { name: "Request of hop 1 body view" }).textContent).toBe("FormJSON");
  });

  it("Rule 24: a hop's raw text that is not JSON stays text through JsonPane (no Form | JSON toggle)", () => {
    render(<Hops hops={[{ n: 1, label: "one", request: "POST https://a2a.example/a2a\ncontent-type: application/json", response: "HTTP/1.1 200" }]} traceId="abc" />);
    const box = screen.getByTestId("hops").querySelector(".jsonbox");
    expect(box.getAttribute("data-view")).toBe("text");
    expect(box.querySelector(".jsonbox__toggle")).toBeNull();
    expect(box.querySelector("pre").textContent).toContain("POST https://a2a.example/a2a");
  });
});
