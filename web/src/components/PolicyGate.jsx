import { useCallback, useEffect, useRef, useState } from "react";
import Json from "./Json";
import { runTool, getRegistry, setRegistration, exchangeOne, exchangeTwo, getAgentCard, getRunObservability } from "../api";
import RunObservability from "../run-observability/RunObservability";
import { visible } from "../safeText";

const STATUS_CLASS = { measured: "tag tag--ok", inferred: "tag", UNVERIFIED: "tag tag--warn" };
const GENERALIST = "generalist-agent";

export function Hops({ hops, traceId }) {
  return (
    <section aria-label="Hops with traceparent" data-testid="hops">
      <h3>Hops (W3C traceparent) <span className="muted">trace {traceId}</span></h3>
      <div className="hops-grid">
      {hops.map((h) => (
        <details key={h.n} open={h.n === 1}>
          <summary>{h.n}. {h.label}</summary>
          <p className="muted">Request</p><Json value={h.request} label={`Request of hop ${h.n}`} hot={["method", "skill"]} />
          <p className="muted">Response</p><Json value={h.response} label={`Response of hop ${h.n}`} />
        </details>
      ))}
      </div>
    </section>
  );
}

// Rule 27: where this lab's own logs live and where they stream (the README says the same).
export const RUN_OBS_STREAMS = [
  { product: "A2A Lab server (this lab)", lives: "the lab container's stdout: one timestamped line per decision (actor, outcome, code, trace id; never a token)", streams: "the family log collector to demo-logs-a2a-lab, then a SIEM, when the collector is set to watch this container (the lab does not ship them itself)" },
  { product: "PingOne Authorize, Privilege, the agent gateway", lives: "Mock: not run by this lab, its gateway, registry and policy are mocks. Real: the configured issuer and gateway respond, but this lab reads no product logs.", streams: "nothing to stream from this lab" },
];

/** Mock rows are computed here. Real rows are API responses, never labelled as product-log reads. */
const TITLE = "What each layer logged for this run";
const Note = ({ testId, children }) => (
  <div className="panel">
    <section className="ro" data-testid={testId} aria-label={TITLE}>
      <h2>{TITLE}</h2>
      <p className="ro-muted">{children}</p>
    </section>
  </div>
);

export function RunObs({ run, tick, mode }) {
  // state: null = nothing asked yet, { pending } = a fetch is in flight (the previous record stays on screen), { record, message } = answered.
  const [state, setState] = useState(null);
  useEffect(() => {
    let live = true;
    if (!run) { setState(null); return undefined; }
    setState((s) => ({ ...(s || {}), pending: true }));
    getRunObservability().then((b) => { if (live) setState(b && "record" in b ? { record: b.record, message: b.message } : { record: b }); }, () => { if (live) setState({ record: { error: "unreachable", message: "Could not reach the server." } }); });
    return () => { live = false; };
  }, [run, tick, mode]);
  if (mode === "real") {
    return <div className="panel"><RunObservability record={run && state ? state.record : null} source="real" streams={RUN_OBS_STREAMS} /></div>;
  }
  if (run && (!state || (state.pending && !state.record))) return <Note testId="ro-loading">Collecting this run's logs...</Note>;
  if (run && state && !state.record && state.message) return <Note testId="ro-none">{state.message}</Note>;
  return <div className="panel"><RunObservability record={run && state ? state.record : null} source="mock" streams={RUN_OBS_STREAMS} /></div>;
}

const WORDS = {
  PERMIT: ["allow", "PERMITTED — the gateway routed the specialist call; the chain is fully attributable"],
  DENY: ["deny", "DENIED — the call was refused; nothing executed"],
};

export function Verdict({ run }) {
  if (!run || (!run.decision && !run.hops?.length)) return <p className="muted" data-testid="verdict-empty">Pick a scenario to run it.</p>;
  if (run.error) return <div className="verdict verdict--deny" data-testid="verdict" role="alert"><strong className="verdict__word">UPSTREAM ERROR</strong><p className="reason">{visible(run.fail)}</p></div>;
  if (run.decision === "COMPLETE") return <div className="verdict verdict--allow" data-testid="verdict" role="status"><strong className="verdict__word">EXCHANGE COMPLETE — no gateway call was requested</strong><p className="muted" data-testid="stage">Stage: the CONFIGURED ISSUER responded</p><p className="reason">{visible(run.reason)}</p></div>;
  if (!run.decision) return <div className="panel" data-testid="verdict"><strong>Exchange steps</strong><p className="muted">The returned step responses are shown below. No gateway verdict was requested.</p></div>;
  const [cls, word] = WORDS[run.decision] || ["deny", run.decision];
  const stageText = run.stage === "protocol" ? "the PROTOCOL answered (401 before anything else)"
    : run.stage === "gateway" ? `the GATEWAY ${run.decision === "PERMIT" ? "accepted the specialist call" : "refused the call"}`
    : "the POLICY decided from the registry";
  return (
    <div className={`verdict verdict--${cls}`} data-testid="verdict" role="status">
      <strong className="verdict__word">{word}</strong>
      {run.stage && <p className="muted" data-testid="stage">Stage: {stageText}</p>}
      {run.reason && <p className="reason" data-reason="policy">{visible(run.reason)}</p>}
      {run.user && (
        <p data-testid="who">
          Token: sub=<code>{visible(run.user)}</code>, act=<code>{visible(run.act?.sub || "(none)")}{run.act?.act ? ` -> ${visible(run.act.act.sub)}` : ""}</code>
          {" "}— chain depth {run.chainDepth ?? "?"}, scope [ {visible(run.scope || "")} ]
        </p>
      )}
    </div>
  );
}

/** The A2A handoff: exchange #1 (user consents, generalist acts), exchange #2 (specialist acts
 *  via the generalist), then the gated call. The nested act chain is built step by step. */
function AgentCall({ tools, cast, vertical, onResult, user, mode, run, onRun, resetSignal }) {
  const [specialist, setSpecialist] = useState(cast.castSpecialist1);
  const [scope, setScope] = useState(cast.castScope);
  const [generalist, setGeneralist] = useState(GENERALIST);
  const [t1, setT1] = useState(null);
  const [t2, setT2] = useState(null);
  const [fail, setFail] = useState(null);
  const [stepHops, setStepHops] = useState([]);
  const stepToken = useRef(0);
  useEffect(() => { stepToken.current += 1; setT1(null); setT2(null); setFail(null); setStepHops([]); onResult(null); onRun?.(null); }, [resetSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  const publish = (body, realExchange = false) => {
    const hops = [...stepHops, ...(body.hops || [])].map((hop, i) => ({ ...hop, n: i + 1 }));
    const result = body.decision ? { ...body, hops: mode === "real" ? hops : body.hops } : mode === "real"
      ? { decision: "COMPLETE", stage: "exchange", reason: realExchange ? "The configured issuer completed this exchange. No gateway call was requested by this step." : "The configured issuer returned this token.", hops, traceId: body.traceId, user: body.token?.sub, act: body.token?.act, scope: body.token?.scope }
      : { stage: "exchange", hops, traceId: body.traceId };
    setStepHops(hops); onResult(result); onRun?.(result);
  };
  const publishError = (body, fallback, previousHops = []) => {
    const failText = body.detail || body.error || fallback;
    const result = { error: true, fail: failText, hops: [...previousHops, ...(body.hops || [])].map((hop, i) => ({ ...hop, n: i + 1 })), traceId: body.traceId };
    setFail(failText); onResult(result); onRun?.(result);
  };
  const doExchangeOne = async () => {
    const token = ++stepToken.current;
    setFail(null); setT1(null); setT2(null); setStepHops([]); onResult(null); onRun?.(null);
    const r = await exchangeOne({ user, generalist: generalist || GENERALIST, scope }, vertical).catch(() => ({ ok: false, body: {} }));
    if (token !== stepToken.current) return;
    if (!r.ok) { publishError(r.body, "Exchange #1 failed."); return; }
    setT1(r.body.token); publish(r.body, true);
  };
  const doExchangeTwo = async () => {
    const token = ++stepToken.current;
    setFail(null); setT2(null);
    const r = await exchangeTwo({ generalistToken: t1, specialist: specialist || cast.castSpecialist1, scope }, vertical).catch(() => ({ ok: false, body: {} }));
    if (token !== stepToken.current) return;
    if (!r.ok) { publishError(r.body, "Exchange #2 failed.", stepHops); return; }
    setT2(r.body.token); publish(r.body, true);
  };
  const call = async () => {
    const token = ++stepToken.current;
    setFail(null);
    const r = await runTool({ token: t2, tool: tools[0]?.name || cast.castTool }, vertical).catch(() => ({ ok: false, body: {} }));
    if (token !== stepToken.current) return;
    if (!r.body.decision) { publishError(r.body, `The call failed (${r.status || "network error"}).`, stepHops); return; }
    publish(r.body);
  };
  const chain = (t) => t ? (t.opaque ? "Opaque token received; bearer held by the server" : `sub=${t.sub} -> act={${t.act?.sub}${t.act?.act ? ` -> ${t.act.act.sub}` : ""}}`) : null;
  return (
    <section className="panel" aria-labelledby="call-h" data-testid="agent-call">
      <h2 id="call-h"><span className="step-num" aria-hidden="true">2</span>The A2A handoff</h2>
      <p className="muted">{mode === "real" ? "The configured issuer performs both RFC 8693 exchanges and the remote gateway owns authorization. Actor and subject credentials come from server configuration, not these demo fields. Bearer values stay on the server." : "Two RFC 8693 exchanges build the nested act chain — act={specialist, act:{generalist}} — then the gateway routes the specialist call only when the SPECIALIST is registered."}</p>
      <div className="agent-call-grid">
        <div>
          <label htmlFor="call-user">{mode === "real" ? "Acting for (configured subject)" : "Acting for (token sub)"}</label>
          <input id="call-user" type="text" maxLength={64} defaultValue={mode === "real" ? "Configured on the server" : user} readOnly={mode === "real"} data-testid="call-user" />
        </div>
        <div>
          <label htmlFor="call-generalist">Generalist (exchange #1 actor)</label>
          <input id="call-generalist" type="text" maxLength={64} value={mode === "real" ? "Configured on the server" : generalist} onChange={(e) => setGeneralist(e.target.value)} readOnly={mode === "real"} data-testid="call-generalist" />
        </div>
        <div>
          <label htmlFor="call-specialist">Specialist (exchange #2 actor)</label>
          <input id="call-specialist" type="text" maxLength={64} value={mode === "real" ? "Configured on the server" : specialist} onChange={(e) => setSpecialist(e.target.value)} readOnly={mode === "real"} data-testid="call-specialist" />
        </div>
        <div>
          <label htmlFor="call-scope">Requested scope (narrowed at exchange #2)</label>
          <input id="call-scope" type="text" maxLength={200} value={scope} onChange={(e) => setScope(e.target.value)} data-testid="call-scope" />
        </div>
      </div>
      <div className="agent-call-bottom">
        {mode === "real" && !t1 && <p className="muted" role="note">Choose a scenario above to run both exchanges and call the configured gateway. Its decision and returned token claims appear in the Decision below.</p>}
        <div className="actions" role="group" aria-label="Handoff steps">
          <button type="button" className="primary" onClick={doExchangeOne} data-testid="ex1-run">1. Consent &amp; exchange</button>
          <button type="button" onClick={doExchangeTwo} disabled={!t1} data-testid="ex2-run">2. Handoff to specialist</button>
          <button type="button" onClick={call} disabled={!t2} data-testid="call-run">3. Call as the specialist</button>
        </div>
        <ol className="facts" data-testid="chain-view">
          <li>Exchange #1: <code>{chain(t1) || "(not minted)"}</code></li>
          <li>Exchange #2: <code>{chain(t2) || "(not minted)"}</code></li>
          <li>Scope granted to the specialist: <code>{t2 ? t2.scope || "(narrowed away)" : "—"}</code></li>
        </ol>
      </div>
      {fail && <p className="field-error" role="alert">{fail}</p>}
    </section>
  );
}

/** The live Agent Card registry (UC2.6): register or revoke a specialist; the very next decision moves. */
function RegistryBoard({ vertical, onChanged, mode }) {
  const [specialists, setSpecialists] = useState(null);
  const [name, setName] = useState("rogue-specialist");
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => {
    const j = await getRegistry(vertical).catch(() => null);
    if (j) setSpecialists(j.specialists);
  }, [vertical]);
  useEffect(() => { load(); }, [load, onChanged]);
  const flip = async (registered) => {
    setMsg(null);
    const r = await setRegistration({ specialist: name.trim() || "rogue-specialist", registered }, vertical).catch(() => ({ ok: false, body: {} }));
    if (r.ok) { setMsg(`${r.body.specialist} -> ${r.body.registered ? "registered" : "revoked"}`); await load(); if (onChanged) onChanged(); }
    else setMsg(r.body.detail || "Could not flip the registration.");
  };
  return (
    <section className="panel" aria-labelledby="reg-h" data-testid="registry-board">
      <h2 id="reg-h"><span className="step-num" aria-hidden="true">4</span>Agent Card registry (UC2.6)</h2>
      {mode === "real" && <p className="muted" role="note">Remote-managed in Real mode. Local flips cannot change the upstream gateway's policy.</p>}
      <p className="muted">{mode === "real" ? "Mock demonstrates registry-driven authorization on every decision. In Real the configured remote policy owns registration and this local board cannot alter it." : "The registry is read on EVERY decision — authorization keys on WHO is acting, not just who they act for. Register or revoke a specialist and the next handoff moves. Flips are per workspace."}</p>
      <label htmlFor="reg-name">Specialist</label>
      <input id="reg-name" type="text" maxLength={64} value={name} onChange={(e) => setName(e.target.value)} data-testid="reg-name" />
      <div className="actions" role="group" aria-label="Registration flips">
        <button type="button" data-testid="reg-add" disabled={mode === "real"} onClick={() => flip(true)}>Register</button>
        <button type="button" data-testid="reg-remove" disabled={mode === "real"} onClick={() => flip(false)}>Revoke</button>
      </div>
      {msg && <p className="muted" role="status" data-testid="reg-msg">{msg}</p>}
      {specialists && (
        <ul className="facts" data-testid="reg-list">
          {specialists.map((s) => <li key={s}><code>{visible(s)}</code></li>)}
        </ul>
      )}
    </section>
  );
}

/** UC2.7 protocol beat: the Agent Card is a real document; show it. */
function AgentCardPanel({ vertical, mode }) {
  const [card, setCard] = useState(null);
  useEffect(() => { setCard(null); getAgentCard(vertical).then(setCard, () => setCard(null)); }, [vertical, mode]);
  return (
    <section className="panel" aria-labelledby="card-h" data-testid="agent-card-panel">
      <h2 id="card-h"><span className="step-num" aria-hidden="true">5</span>Agent Card (UC2.7)</h2>
      <p className="muted">{mode === "real" ? "The configured real Agent Card discovery document. A gateway authorization response is shown only after message/send." : "The well-known discovery document of the A2A protocol. The TOOL call is what requires the bearer — a call without one is a real 401 before anything else."}</p>
      {card ? <Json value={card} label="Agent Card" testId="agent-card" hot={["name", "url", "skills"]} /> : <p className="muted">Could not load the card.</p>}
    </section>
  );
}

export default function PolicyGate({ story, resetSignal, requestedId, onSelect, mode = "mock", onRun = null }) {
  const known = (v) => story.scenarios.some((s) => s.id === v);
  const [id, setId] = useState(known(requestedId) ? requestedId : story.scenarios[0].id);
  useEffect(() => { if (known(requestedId)) setId(requestedId); }, [requestedId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [run, setRun] = useState(null);
  const [fail, setFail] = useState(null);
  const scenario = story.scenarios.find((s) => s.id === id) || story.scenarios[0];
  const [boardTick, setBoardTick] = useState(0);

  // Run a shipped scenario: perform the handoff exactly as the scenario states, then the gated call.
  const runToken = useRef(0);
  const runScenario = useCallback(async (sid) => {
    const token = ++runToken.current;
    const drop = () => token !== runToken.current;
    setFail(null);
    let protocolHops = [];
    const sc = story.scenarios.find((s) => s.id === sid) || story.scenarios[0];
    if (sc.protocolProbe && mode !== "real") {
      // UC2.7: show the 401 first (no bearer), then the full handoff and the permit.
      const unauth = await runTool({ tool: story.cast.castTool }, story.vertical).catch(() => ({ ok: false, status: 0, body: {} }));
      if (drop()) return;
      if (unauth.status !== 401) { setRun(null); setFail(`Expected a 401 without the bearer, got ${unauth.status}.`); return; }
      protocolHops = unauth.body.hops || [];
      setRun(unauth.body); onRun?.(unauth.body);
    }
    if (sc.generalist == null) return;
    const e1 = await exchangeOne({ user: sc.user, generalist: sc.generalist, scope: sc.scope }, story.vertical).catch(() => ({ ok: false, body: {} }));
    if (drop()) return;
    if (!e1.ok) { const failure = { error: true, fail: e1.body.detail || e1.body.error || "Exchange #1 failed.", hops: e1.body.hops || [], traceId: e1.body.traceId }; setRun(failure); onRun?.(failure); return; }
    if (sc.specialist == null) {
      const exchangeOnly = mode === "real"
        ? { decision: "COMPLETE", stage: "exchange", reason: "The configured issuer completed exchange #1. This scenario does not request exchange #2 or the gateway call; the depth-1 chain is not eligible for the lab's nested-handoff example.", hops: e1.body.hops || [], traceId: e1.body.traceId, user: e1.body.token?.sub, act: e1.body.token?.act, scope: e1.body.token?.scope }
        : { decision: "DENY", stage: "policy", code: "chain_not_nested", reason: "This scenario has no handoff: exchange #1 alone produces a depth-1 act chain, not the required depth-2 nested handoff.", hops: [], traceId: e1.body.traceId, user: e1.body.token?.sub, act: e1.body.token?.act, scope: e1.body.token?.scope, chainDepth: 1 };
      setRun(exchangeOnly); onRun?.(exchangeOnly); return;
    }
    if (mode === "real") {
      const partial = { decision: "COMPLETE", stage: "exchange", reason: "The configured issuer completed exchange #1. Exchange #2 and the gateway call follow.", hops: e1.body.hops || [], traceId: e1.body.traceId, user: e1.body.token?.sub, act: e1.body.token?.act, scope: e1.body.token?.scope };
      setRun(partial); onRun?.(partial);
    }
    const e2 = await exchangeTwo({ generalistToken: e1.body.token, specialist: sc.specialist, scope: sc.scope }, story.vertical).catch(() => ({ ok: false, body: {} }));
    if (drop()) return;
    if (!e2.ok) { const failure = { error: true, fail: e2.body.detail || e2.body.error || "Exchange #2 failed.", hops: [...(e1.body.hops || []), ...(e2.body.hops || [])].map((hop, i) => ({ ...hop, n: i + 1 })), traceId: e2.body.traceId || e1.body.traceId }; setRun(failure); onRun?.(failure); return; }
    const res = await runTool({ token: e2.body.token, tool: story.cast.castTool }, story.vertical).catch(() => ({ ok: false, status: 0, body: {} }));
    if (drop()) return;
    // The earlier returned no-bearer refusal is this scenario's evidence too, not a new request.
    const hops = mode === "real" ? [...(e1.body.hops || []), ...(e2.body.hops || []), ...(res.body.hops || [])] : res.body.hops || [];
    const allHops = [...protocolHops, ...hops].map((hop, i) => ({ ...hop, n: i + 1 }));
    if (res.body.decision) {
      const response = { ...res.body, ...(protocolHops.length || mode === "real" ? { hops: allHops } : {}) };
      setRun(response); onRun?.(response);
    } else {
      const failure = { error: true, fail: `Could not evaluate (${res.body.detail || res.body.error || res.status}).`, hops: allHops, traceId: res.body.traceId };
      setRun(failure); onRun?.(failure);
    }
  }, [story, onRun, mode]);

  useEffect(() => { runToken.current += 1; setRun(null); onRun?.(null); }, [resetSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { runScenario(id); }, [id, runScenario]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="gate">
      <section className="panel" aria-labelledby="sc-h">
        <h2><span className="step-num" aria-hidden="true">1</span>Scenarios</h2>
        <div className="actions" role="group" aria-label="Scenario">
          {story.scenarios.map((s) => <button key={s.id} type="button" aria-pressed={s.id === id} onClick={() => { setId(s.id); if (onSelect) onSelect(s.id); }}>{s.title}</button>)}
        </div>
        <p className="lesson" data-testid="lesson">{scenario.lesson}</p>
      </section>
      <AgentCall tools={story.tools} cast={story.cast} vertical={story.vertical} onResult={setRun} user="demoUser" mode={mode} run={run} onRun={onRun} resetSignal={resetSignal} />
      <section className="panel" aria-labelledby="res-h">
        <h2><span className="step-num" aria-hidden="true">3</span>Decision</h2>
        {fail && <p className="field-error" role="alert">{fail}</p>}
        <Verdict run={run} />
        {run?.hops?.length > 0 && <Hops hops={run.hops} traceId={run.traceId} />}
      </section>
      <RunObs run={run} tick={`${resetSignal}-${boardTick}`} mode={mode} />
      <div className="duo">
        <RegistryBoard vertical={story.vertical} mode={mode} onChanged={() => setBoardTick((n) => n + 1)} />
        <AgentCardPanel vertical={story.vertical} mode={mode} />
      </div>
      <section className="panel" aria-labelledby="scen-h">
        <h2><span className="step-num" aria-hidden="true">6</span>Scenario (decoded)</h2>
        {mode === "mock" && <p className="tag tag--warn">{story.tokenLabel}</p>}
        <Json value={{ user: scenario.user, generalist: scenario.generalist, specialist: scenario.specialist, scope: scenario.scope, protocolProbe: scenario.protocolProbe, expected: scenario.expected }} label="Scenario input" testId="scenario-prefs" hot={["specialist", "expected"]} />
        <h3>What we know, and how well</h3>
        <ul className="facts" data-testid="facts">
          {story.facts.map((f) => <li key={f.id}><span className={STATUS_CLASS[f.status] || "tag"}>{f.status}</span> {visible(f.text)} <span className="muted">({visible(f.source)})</span></li>)}
        </ul>
      </section>
    </div>
  );
}
