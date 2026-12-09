import { useCallback, useEffect, useRef, useState } from "react";
import { exchangeOne, exchangeTwo, runTool } from "./api";

/** One run engine for Console and Details. No mount, view change or reset replays a request. */
export default function useA2aRun({ story, mode = "mock", resetSignal = 0, requestedId = null, autoRun = false, onRun = null }) {
  const initial = useRef(story.scenarios.some((scenario) => scenario.id === requestedId) ? requestedId : autoRun ? (story.scenarios[0]?.id || null) : null);
  const [selectedId, setSelectedId] = useState(initial.current);
  const [run, setRun] = useState(null);
  const [tokens, setTokens] = useState([]);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  const origin = useRef("preset");
  const state = useRef({ selectedId });
  state.current = { selectedId, tokens, run };
  useEffect(() => () => { mounted.current = false; working.current = false; generation.current += 1; }, []);
  const wasReset = useRef(resetSignal);

  const publish = useCallback((result, issued, serial) => {
    if (!mounted.current || serial !== generation.current) return;
    setRun({ ...result, source: origin.current });
    if (issued) setTokens(issued);
    onRun?.(result);
  }, [onRun]);
  const clear = useCallback(() => {
    generation.current += 1; working.current = false;
    setSelectedId(null); setRun(null); setTokens([]); setBusy(false); onRun?.(null);
    state.current = { ...state.current, selectedId: null, tokens: [], run: null };
  }, [onRun]);

  useEffect(() => {
    if (wasReset.current === resetSignal) return;
    wasReset.current = resetSignal;
    clear();
    setSelectedId(autoRun ? initial.current || null : null);
  }, [resetSignal, clear, autoRun]);

  const execute = useCallback(async (input, only = null, source = "preset") => {
    if (working.current || !input) return null;
    origin.current = source;
    const serial = ++generation.current;
    const commit = (result, issued) => publish(result, issued, serial);
    const drop = () => serial !== generation.current || !mounted.current;
    working.current = true; setBusy(true);
    if (!only) { setRun(null); setTokens([]); onRun?.(null); }
    // A manual retry rebuilds only the issued exchanges; older gateway attempts are not this run.
    const previous = mode === "real" && only > 1
      ? state.current.tokens.filter((item) => item.number <= only - 1).flatMap((item) => item.hops || [])
      : [];
    let issued = only > 1 ? state.current.tokens : [];
    if (only === 1) issued = [];
    let one = null; let two = null; let protocolHops = [];
    const hopsOf = () => [...previous, ...(one?.hops || []), ...(two?.hops || [])];
    const fail = (body, fallback, prior = []) => {
      const result = { error: true, fail: body.detail || body.error || fallback, hops: [...prior, ...(body.hops || [])].map((hop, index) => ({ ...hop, n: index + 1 })), traceId: body.traceId };
      commit(result, issued); return result;
    };
    try {
      if (only === 1) setTokens([]);
      if (only === 2) issued = issued.filter((item) => item.number === 1);
      if (only === 3) setRun(null);
      if (input.protocolProbe && mode !== "real" && !only) {
        const response = await runTool({ tool: story.cast.castTool }, story.vertical).catch(() => ({ status: 0, body: {} }));
        if (drop()) return null;
        if (response.status !== 401) return fail(response.body, `Expected a 401 without the bearer, got ${response.status}.`);
        protocolHops = response.body.hops || [];
        commit(response.body, []);
      }
      if (input.generalist == null) { const result = { stage: "scenario", hops: [] }; commit(result, []); return result; }

      if (!only || only === 1) {
        const response = await exchangeOne({ user: input.user || "demoUser", generalist: input.generalist, scope: input.scope }, story.vertical).catch(() => ({ ok: false, body: {} }));
        if (drop()) return null;
        if (!response.ok) return fail(response.body, "Exchange #1 failed.");
        one = response.body; issued = [{ number: 1, token: one.token, hops: one.hops || [], traceId: one.traceId }];
      } else one = { token: issued.find((item) => item.number === 1)?.token };
      if (!one.token) return fail({}, "Run exchange #1 before this step.");
      if (input.specialist == null) {
        const result = mode === "real"
          ? { decision: "COMPLETE", stage: "exchange", reason: "The configured issuer completed exchange #1. This scenario does not request exchange #2 or the gateway call; the depth-1 chain is not eligible for the lab's nested-handoff example.", hops: one.hops || [], traceId: one.traceId, user: one.token?.sub, act: one.token?.act, scope: one.token?.scope }
          : { decision: "DENY", stage: "policy", code: "chain_not_nested", reason: "This scenario has no handoff: exchange #1 alone produces a depth-1 act chain, not the required depth-2 nested handoff.", hops: [], traceId: one.traceId, user: one.token?.sub, act: one.token?.act, scope: one.token?.scope, chainDepth: 1 };
        commit(result, issued); return result;
      }
      if (only === 1 || (only === 2 && mode === "real")) {
        const partial = { decision: mode === "real" ? "COMPLETE" : undefined, stage: "exchange", reason: mode === "real" ? "The configured issuer completed exchange #1. Exchange #2 and the gateway call follow." : undefined, hops: hopsOf().map((hop, index) => ({ ...hop, n: index + 1 })), traceId: one.traceId, user: one.token?.sub, act: one.token?.act, scope: one.token?.scope };
        commit(partial, issued);
        state.current = { ...state.current, tokens: issued, run: partial };
        if (only === 1) return partial;
      }
      if (!only || only === 2) {
        const response = await exchangeTwo({ generalistToken: one.token, specialist: input.specialist, scope: input.scope }, story.vertical).catch(() => ({ ok: false, body: {} }));
        if (drop()) return null;
        if (!response.ok) return fail(response.body, "Exchange #2 failed.", [...previous, ...(one?.hops || [])]);
        two = response.body; issued = [...issued.filter((item) => item.number === 1), { number: 2, token: two.token, hops: two.hops || [], traceId: two.traceId }];
        if (only) {
          const partial = { decision: mode === "real" ? "COMPLETE" : undefined, stage: "exchange", reason: mode === "real" ? "The configured issuer completed exchange #2. The gateway call is the next step." : undefined, hops: hopsOf().map((hop, index) => ({ ...hop, n: index + 1 })), traceId: two.traceId, user: two.token?.sub, act: two.token?.act, scope: two.token?.scope };
          commit(partial, issued);
          state.current = { ...state.current, tokens: issued, run: partial };
          if (only === 2) return partial;
        }
      } else two = { token: issued.find((item) => item.number === 2)?.token };
      if (!two.token) return fail({}, "Run exchange #2 before the gateway call.");

      const response = await runTool({ token: two.token, tool: story.cast.castTool }, story.vertical).catch(() => ({ ok: false, status: 0, body: {} }));
      if (drop()) return null;
      const hops = mode === "real" ? [...hopsOf(), ...(response.body.hops || [])].map((hop, index) => ({ ...hop, n: index + 1 })) : response.body.hops || [];
      const result = response.body.decision ? { ...response.body, ...(protocolHops.length || mode === "real" ? { hops: [...protocolHops, ...hops].map((hop, index) => ({ ...hop, n: index + 1 })) } : {}) }
        : { error: true, fail: response.body.detail || response.body.error || `Could not evaluate (${response.status || "network error"}).`, hops, traceId: response.body.traceId };
      commit(result, issued); return result;
    } finally {
      if (!drop()) { working.current = false; setBusy(false); }
    }
  }, [story, mode, publish, onRun]);

  const runScenario = useCallback((id) => {
    if (working.current || !story.scenarios.some((scenario) => scenario.id === id)) return null;
    setSelectedId(id);
    state.current = { ...state.current, selectedId: id };
    return execute(story.scenarios.find((scenario) => scenario.id === id));
  }, [story.scenarios, execute]);
  const runManual = useCallback((stage, values) => execute(values, stage, "manual"), [execute]);
  const select = useCallback((id) => {
    if (working.current || !story.scenarios.some((scenario) => scenario.id === id)) return null;
    setSelectedId(id);
    state.current = { ...state.current, selectedId: id };
    return execute(story.scenarios.find((scenario) => scenario.id === id), null, "select");
  }, [execute, story.scenarios]);
  useEffect(() => {
    clear();
    const target = autoRun ? initial.current : requestedId && story.scenarios.some((scenario) => scenario.id === requestedId) ? requestedId : null;
    setSelectedId(target || null);
    // A Console host explicitly submits a filled preset; mounting/Show details never runs one.
  }, []); // initialization only; reset/view changes do not replay

  return { run, tokens, busy, working, selectedId, runScenario, select, runManual, clear };
}
