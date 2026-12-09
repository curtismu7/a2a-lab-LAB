import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import useA2aRun from "./useA2aRun.js";
import { exchangeOne, exchangeTwo, runTool } from "./api.js";

vi.mock("./api.js", () => ({ exchangeOne: vi.fn(), exchangeTwo: vi.fn(), runTool: vi.fn() }));

const story = { vertical: "airlines", cast: { castTool: "get_itinerary_summary" }, scenarios: [{ id: "a2a-handoff", user: "demoUser", generalist: "generalist-agent", specialist: "itinerary-specialist", scope: "a2a:get_itinerary_summary" }] };
const token1 = { sub: "demoUser", act: { sub: "generalist-agent" }, scope: "a2a:get_itinerary_summary" };
const token2 = { sub: "demoUser", act: { sub: "itinerary-specialist", act: { sub: "generalist-agent" } }, scope: "a2a:get_itinerary_summary" };
const hop = (label) => ({ from: "agent", to: "idp", label, response: label });
const first = [hop("first hop")];
const second = [hop("second hop")];
const success = (token, hops, traceId) => ({ ok: true, body: { token, hops, traceId } });
const mount = (props = {}) => renderHook((current) => useA2aRun({ story, mode: "real", autoRun: false, ...current }), { initialProps: props });

beforeEach(() => {
  vi.clearAllMocks();
  exchangeOne.mockResolvedValue(success(token1, first, "one"));
  exchangeTwo.mockResolvedValue(success(token2, second, "two"));
  runTool.mockResolvedValue({ ok: true, body: { decision: "PERMIT", hops: second } });
});
afterEach(cleanup);

describe("one existing run across Console and Details", () => {
  it("does not run on mount, runs a chosen preset exactly once and does not re-run on a rerender", async () => {
    const { result, rerender } = mount();
    expect(exchangeOne).not.toHaveBeenCalled();
    let returned;
    await act(async () => { returned = await Promise.all([result.current.runScenario("a2a-handoff"), result.current.runScenario("a2a-handoff")]); });
    expect(returned[0].decision).toBe("PERMIT");
    expect(returned[1]).toBeNull();
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(exchangeTwo).toHaveBeenCalledTimes(1);
    expect(runTool).toHaveBeenCalledTimes(1);
    expect(result.current.tokens.map((item) => item.number)).toEqual([1, 2]);
    expect(result.current.run.hops.map((item) => item.label)).toEqual(["first hop", "second hop", "second hop"]);
    rerender({ resetSignal: 0 });
    expect(result.current.run.decision).toBe("PERMIT");
    expect(result.current.tokens).toHaveLength(2);
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    let release;
    exchangeOne.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    let selection;
    act(() => { selection = result.current.runManual(1, story.scenarios[0]); });
    expect(result.current.select("a2a-handoff")).toBeNull();
    expect(result.current.select("unknown")).toBeNull();
    await act(async () => { release(success(token1, first, "one")); await selection; });
  });

  it("rejects unknown scenarios and clears the run without replaying on reset", async () => {
    const { result, rerender } = mount();
    expect(result.current.runScenario("not-in-the-story")).toBeNull();
    await act(async () => { await result.current.runScenario("a2a-handoff"); });
    act(() => { result.current.clear(); });
    expect(result.current.selectedId).toBeNull();
    expect(result.current.run).toBeNull();
    rerender({ resetSignal: 1 });
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(result.current.run).toBeNull();
  });

  it("never auto-submits a default or requested preset on initialization", () => {
    const { result } = mount({ autoRun: true, requestedId: "a2a-handoff" });
    expect(result.current.selectedId).toBe("a2a-handoff");
    expect(result.current.run).toBeNull();
    expect(exchangeOne).not.toHaveBeenCalled();
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
  });

  it("retains the returned no-bearer evidence before a permitted handoff", async () => {
    const protocol = { ...story, scenarios: [{ ...story.scenarios[0], id: "a2a-protocol", protocolProbe: true }] };
    const { result } = renderHook(() => useA2aRun({ story: protocol, mode: "mock", autoRun: false }));
    const refused = [hop("A2A gateway answers 401 without a bearer")];
    runTool.mockReset();
    runTool.mockResolvedValueOnce({ ok: false, status: 401, body: { decision: "DENY", stage: "protocol", reason: "Missing bearer.", hops: refused, traceId: "protocol" } });
    runTool.mockResolvedValueOnce({ ok: true, body: { decision: "PERMIT", hops: second, traceId: "gateway" } });
    await act(async () => { await result.current.runScenario("a2a-protocol"); });
    expect(result.current.run.hops.map((item) => item.label)).toEqual([...refused, ...second].map((item) => item.label));
    expect(result.current.run.decision).toBe("PERMIT");
    expect(result.current.run.stage).not.toBe("protocol");
  });
});

describe("stubbed Real failure and manual-step contracts", () => {
  it("retains successful exchange-one evidence before a refused exchange two", async () => {
    const { result } = mount();
    exchangeTwo.mockResolvedValue({ ok: false, body: { detail: "Exchange #2 refused.", hops: [hop("returned failure")], traceId: "two-failed" } });
    await act(async () => { await result.current.runScenario("a2a-handoff"); });
    expect(result.current.run).toMatchObject({ error: true, fail: "Exchange #2 refused." });
    expect(result.current.run.hops.map((item) => item.label)).toEqual(["first hop", "returned failure"]);
    expect(result.current.run.hops.map((item) => item.n)).toEqual([1, 2]);
    expect(result.current.tokens.map((item) => item.number)).toEqual([1]);
    expect(runTool).not.toHaveBeenCalled();
  });

  it("drops the previous specialist token and its success evidence when manual exchange two fails", async () => {
    const { result } = mount();
    await act(async () => { await result.current.runManual(1, story.scenarios[0]); });
    await act(async () => { await result.current.runManual(2, story.scenarios[0]); });
    expect(result.current.tokens[1].token).toEqual(token2);
    exchangeTwo.mockResolvedValueOnce({ ok: false, body: { detail: "Retry refused.", hops: [hop("retry failure")], traceId: "retry-failed" } });
    await act(async () => { await result.current.runManual(2, { ...story.scenarios[0], specialist: "rogue-specialist" }); });
    expect(result.current.tokens.map((item) => item.number)).toEqual([1]);
    expect(result.current.tokens.some((item) => item.token === token2)).toBe(false);
    expect(result.current.run.hops.map((item) => item.label)).toEqual(["first hop", "retry failure"]);
    expect(runTool).not.toHaveBeenCalled();
  });

  it("drops both captured tokens after a failed exchange-one retry and permits a sequential rerun", async () => {
    const { result } = mount();
    await act(async () => { await result.current.runScenario("a2a-handoff"); });
    expect(result.current.tokens.map((item) => item.number)).toEqual([1, 2]);
    exchangeOne.mockResolvedValueOnce({ ok: false, body: { detail: "Issuer unavailable.", hops: [] } });
    await act(async () => { await result.current.runManual(1, { ...story.scenarios[0], specialist: "rogue-specialist" }); });
    expect(result.current.tokens).toEqual([]);
    expect(result.current.run.fail).toBe("Issuer unavailable.");
    exchangeTwo.mockClear();
    runTool.mockClear();
    await act(async () => { await result.current.runManual(3, story.scenarios[0]); });
    expect(result.current.run.fail).toBe("Run exchange #1 before this step.");
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
    exchangeOne.mockClear();
    exchangeTwo.mockClear();
    await act(async () => { await result.current.select("a2a-handoff"); });
    expect(exchangeOne).toHaveBeenCalledTimes(1);
    expect(exchangeTwo).toHaveBeenCalledTimes(1);
    expect(runTool).toHaveBeenCalledTimes(1);
    expect(result.current.run.decision).toBe("PERMIT");
  });

  it("retains only the issued-token evidence and newest gateway response on each manual retry", async () => {
    const { result } = mount();
    runTool.mockResolvedValueOnce({ ok: true, body: { decision: "DENY", hops: [hop("first gateway refusal")] } });
    await act(async () => { await result.current.runScenario("a2a-handoff"); });
    runTool.mockResolvedValueOnce({ ok: true, body: { decision: "PERMIT", hops: [hop("second gateway response")] } });
    await act(async () => { await result.current.runManual(3, story.scenarios[0]); });
    expect(result.current.run.hops.map((item) => [item.n, item.label])).toEqual([
      [1, "first hop"], [2, "second hop"], [3, "second gateway response"],
    ]);
    expect(result.current.run.decision).toBe("PERMIT");
    expect(runTool).toHaveBeenCalledTimes(2);
  });

  it("cannot skip a missing earlier exchange or leave stale selected input", async () => {
    const { result } = mount();
    await act(async () => { await result.current.runManual(3, story.scenarios[0]); });
    expect(result.current.run.fail).toContain("Run exchange #1");
    expect(exchangeTwo).not.toHaveBeenCalled();
    expect(runTool).not.toHaveBeenCalled();
  });
});
