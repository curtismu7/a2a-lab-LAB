import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConsoleViews, { consoleViewKey, nextConsoleStep, startConsoleViewOf } from "./agent-run/ConsoleViews.jsx";
import AgentColumn from "./agent-run/AgentColumn.jsx";
import EvidenceColumn from "./agent-run/EvidenceColumn.jsx";
import useRevealedHops from "./agent-run/useRevealedHops.js";
import { useMediaQuery } from "./agent-run/FlowControls";
import TopologyView from "./agent-run/TopologyView.jsx";
import TokensView from "./agent-run/TokensView.jsx";
import ConsoleTokenRoles, { MockTokenRoles } from "./ConsoleTokenRoles.jsx";
import useChatResume from "./agent-run/useChatResume.js";
import { nowOf } from "./agent-run/nowLine.js";
import { governanceOf } from "./agent-run/governance.js";
import { adaptHops, diagramForConsole, explainApiCall, findScenario, mockTokenRoles, promptsFor, replyFor, scenarioForPrompt, unmatchedReply } from "./consoleAdapter.js";
import Json from "./components/JsonPane.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import { A2A_CONSOLE_GUIDE } from "./consoleGuide.js";
import { laneStroke } from "./evidence/lanes";

export function openDetailsView({ mount = false } = {}) {
  if (startConsoleViewOf("/a2a-lab/", "console") === "details") return;
  if (!mount) {
    openConsoleView("details");
    return;
  }
  try { sessionStorage.setItem(consoleViewKey("/a2a-lab/"), JSON.stringify("details")); } catch { /* no storage */ }
}

export function openConsoleView(view = "console") {
  // The mounted kit switch owns the view and persistent agent portal; App supplies the destination history entry.
  const control = document.querySelector('[data-testid="extra-view-switch"]');
  if (control && ((view === "console" && control.textContent === "Console view") || (view === "details" && control.textContent === "Show details"))) control.click();
}

// Desktop and phone extras have separate TopMenu destinations. Preserve the kit's own controls;
// externalHeader already excludes the lab's recursively supplied shell, so no Fragment traversal
// or second ViewSwitch implementation belongs in this host.
export function switchConsoleView({ extra }) {
  return { node: extra?.node || null, sheet: extra?.sheet || null };
}

// The hash and explicit history state agree on in-app destinations. Direct ordinary hashes show Details.
export function viewForHistoryState(state, hash = "") {
  if (hash === "#console") return "console";
  return ["console", "classic", "details"].includes(state?.consoleView) ? state.consoleView : "details";
}
/** App owns the engine; this mounted host projects its current run into the shared Console, never a second runner. */
// A2A's supplied graph uses protocol names rather than the kit's equal-sized Poppy agent/api
// cards. Translate ONLY those route/layout aliases for this instance; shared supplier bytes,
// the actual graph's labels and all returned request/response evidence remain unchanged.
const TOPOLOGY_ACTOR = { specialist: "agent", a2a: "agent", tool: "api" };
const topologyActor = (id) => TOPOLOGY_ACTOR[id] || id;
const topologyHop = (hop) => ({ ...hop, from: topologyActor(hop.from), to: topologyActor(hop.to) });
const PHONE_LABEL = { idp: "Identity #1", idp2: "Identity #2", registry: "Registry" };
// Only compact canvases use these narrower cards. A supplied desktop graph keeps
// its original coordinates: this 100.5px pitch would overlap full-size 150px cards.
export const PHONE_TOPOLOGY = {
  user: { x: 0, y: 0 }, portal: { x: 100.5, y: 0 }, generalist: { x: 201, y: 0 },
  idp: { x: 0, y: 100 }, gateway: { x: 100.5, y: 100 }, registry: { x: 201, y: 100 },
  agent: { x: 0, y: 200 }, idp2: { x: 100.5, y: 200 }, api: { x: 201, y: 200 },
};
export function graphForConsoleTopology(graph, compact = false, reference = null, tablet = false) {
  if (!graph) return null;
  // Returned evidence omits the reference graph. Keep only those returned actors, but retain
  // their supplied coordinates rather than silently switching to the generic compact layout.
  const supplied = new Map((reference?.nodes || []).map((node) => [topologyActor(node.id), node]));
  const toolCall = graph.edges?.some((edge) => edge.hop && topologyActor(edge.source) === "gateway" && topologyActor(edge.target) === "api");
  const actorX = supplied.get("idp")?.x ?? 390;
  // Desktop keeps neighbouring actors at the neutral graph's second row. Phone keeps
  // its lower corners; a returned tablet graph uses two rows with captions above/below.
  const toolX = supplied.get("api")?.x ?? (compact ? PHONE_TOPOLOGY.api.x : 1020);
  return { ...graph,
    nodes: (graph.nodes || []).map((node) => {
      const id = topologyActor(node.id);
      const known = supplied.get(id);
      const position = node.x != null && node.y != null ? node : known;
      return { ...node, ...(compact && PHONE_LABEL[id] ? { label: PHONE_LABEL[id] } : {}), id, ...(position ? { x: position.x, y: position.y } : {}), ...(toolCall && id === "agent" ? { x: actorX, y: supplied.get("idp")?.y ?? 145 } : {}), ...(toolCall && id === "api" ? { x: toolX, y: supplied.get("idp")?.y ?? 145 } : {}), ...(compact ? PHONE_TOPOLOGY[id] ?? position ?? { x: 0, y: 0 } : {}), ...(toolCall && tablet && id === "agent" ? PHONE_TOPOLOGY.user : {}), ...(toolCall && tablet && id === "api" ? PHONE_TOPOLOGY.generalist : {}) };
    }),
    edges: (graph.edges || []).map((edge) => ({ ...edge, source: topologyActor(edge.source), target: topologyActor(edge.target), hop: edge.hop ? topologyHop(edge.hop) : null })),
  };
}
const topologyGraph = graphForConsoleTopology;
// Both Console and Details must use the graph's actor IDs. Raw specialist/tool
// endpoints cannot attach to React Flow's aliased agent/api nodes.
export const hopsForConsoleTopology = (hops) => hops.map(topologyHop);

function A2aTopologyView({ hops, shown, selected, onSelect, graph, runKey, JsonView }) {
  return <TopologyView hops={hopsForConsoleTopology(hops)} shown={hopsForConsoleTopology(shown)} selected={selected} onSelect={onSelect} graph={graph} JsonView={JsonView} runKey={runKey} futureEdges fitRoutes explain={A2A_CONSOLE_GUIDE.node} />;
}

export default function ConsoleHost({ controller, story, mode, shellBar, onViewChange, onStartOver, onClear, onScenario, renderDetails, graph }) {
  const { run, tokens, busy, selectedId, runScenario } = controller;
  // App owns history and the shared selector; the mounted kit owns the actual view and agent portal.
  // Keep the kit callback stable: an App tab update is not a new kit view transition.
  const viewCallback = useRef(onViewChange);
  useEffect(() => { viewCallback.current = onViewChange; }, [onViewChange]);
  const compact = useMediaQuery("(max-width: 1100px)");
  // TopologyView's own 900px compact breakpoint is an internal fallback; do not
  // compress a supplied desktop graph between 901px and the host's tablet limit.
  const compactGraph = useMediaQuery("(max-width: 900px)");
  const tablet = useMediaQuery("(min-width: 601px) and (max-width: 1100px)");
  const [consoleView, setConsoleView] = useState(() => startConsoleViewOf("/a2a-lab/", "console"));
  const publishView = useCallback((view, extra) => { setConsoleView(view); viewCallback.current?.(view, switchConsoleView({ extra })); }, []);
  const [turns, setTurns] = useState([]);
  const [history, setHistory] = useState([]);
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState(null);
  const active = useRef(null);
  const serial = useRef(0);
  const hops = useMemo(() => adaptHops(run?.hops || [], run || {}, mode, tokens), [run, mode, tokens]);
  const consoleGraph = useMemo(() => topologyGraph(diagramForConsole(graph, hops), compactGraph, graph, tablet), [graph, hops, compactGraph, tablet]);
  const [runKey, setRunKey] = useState(`${mode}:empty`);
  const publishedRun = useRef(null);
  const publication = useRef(0);
  // Update after committing the run, never from render. Manual stages are distinct publications;
  // a Console preset has one final publication, so its Run key cannot reset during reveal.
  useEffect(() => {
    if (run && run !== publishedRun.current) {
      publishedRun.current = run;
      setRunKey(`${mode}:${++publication.current}`);
    } else if (!run && !busy && publishedRun.current) {
      publishedRun.current = null;
      setRunKey(`${mode}:empty`);
    }
  }, [run, busy, mode]);
  const live = useRevealedHops({ hops, runKey });
  const status = busy ? "running" : run?.error || run?.decision === "DENY" ? "refused" : run ? "done" : "ready";
  const currentReply = run ? replyFor(run) : "";
  const ask = useCallback((text = draft) => {
    const clean = String(text || "").trim();
    setDraft("");
    // Close the ref window before React publishes busy: no duplicate placeholder or dropped real reply.
    if (!clean || busy || active.current != null) return;
    const scenario = scenarioForPrompt(clean, story);
    const id = ++serial.current;
    // The final result creates the single publication for this preset.
    setHistory((old) => [...old, clean]);
    setTurns((old) => [...old, { id, you: clean, working: true, steps: [] }]);
    active.current = id;
    if (!scenario) {
      setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: unmatchedReply(story) } : turn));
      active.current = null;
      return;
    }
    onScenario?.(scenario.id);
    runScenario(scenario.id).then((result) => {
      if (active.current !== id) return;
      // The engine publishes and returns the same failure result: clear the working turn and allow recovery.
      if (result == null) { setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: "The request did not complete. Start over before trying another scenario." } : turn)); active.current = null; return; }
      setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: replyFor(result || run), outcome: result?.error ? "ERROR" : result?.decision, governance: governanceOf(adaptHops(result?.hops || [], result || {}, mode)), steps: adaptHops(result?.hops || [], result || {}, mode) } : turn));
      active.current = null;
    });
  }, [busy, draft, story, onScenario, runScenario, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // A Details scenario or manual stage appends to this same mounted conversation exactly once.
  // Console presets publish in ask(); object identity, not an optional trace id, deduplicates stages.
  const seenPublication = useRef(null);
  useEffect(() => {
    if (!run || !["manual", "select"].includes(run.source) || active.current != null || seenPublication.current === run) return;
    seenPublication.current = run;
    const scenario = findScenario(story, selectedId);
    const id = ++serial.current;
    setTurns((old) => [...old, {
      id,
      you: run.source === "select" ? `Details: ${scenario?.title || "selected scenario"}` : `Details: ${run.stage === "gateway" ? "gateway call" : "exchange stage"}`,
      text: currentReply, outcome: run.decision, steps: hops, governance: governanceOf(hops),
    }]);
  }, [run, currentReply, hops, story, selectedId]);

  useChatResume({ labId: "/a2a-lab/", turns, setTurns, mode, modeKnown: true, rebuild: null });
  const mappedInitial = useRef(false);
  useEffect(() => {
    if (mappedInitial.current || run?.source !== "select" || active.current != null) return;
    mappedInitial.current = true;
    onScenario?.(selectedId);
  }, [run, selectedId, onScenario]);
  const clearLocal = useCallback(() => {
    serial.current += 1; active.current = null; seenPublication.current = null;
    setTurns([]); setHistory([]); setDraft(""); setSelected(null);
  }, []);
  const clear = useCallback(async () => {
    clearLocal();
    await onStartOver();
  }, [clearLocal, onStartOver]);
  useEffect(() => {
    if (onClear) { onClear.current = clearLocal; return () => { onClear.current = null; }; }
    return undefined;
  }, [onClear, clearLocal]);

  const { run: engineRun, ...layoutRest } = controller;
  // Semantic records attach to the first real returned gateway operation solely for reveal timing.
  // They never add an operation, network edge or HTTP request/response; Tokens gets this header.
  const shownRoles = mockTokenRoles(live.shown.some((hop) => hop.n === hops[0]?.n) ? tokens : [], mode);
  const showing = live.shown;
  const semanticTokens = shownRoles.length ? <MockTokenRoles records={shownRoles} /> : null;
  const selectedTurn = turns.at(-1);
  const agent = <AgentColumn agent={{ initials: "A2", name: "A2A generalist", actingFor: "demoUser" }} status={status} now={nowOf(live)} turns={turns.map((turn) => turn.id === selectedTurn?.id && busy ? { ...turn, steps: showing } : turn)} live={live} composer={{
    kind: "chat", value: draft, onChange: setDraft, running: busy, onSubmit: ask, history,
    suggestions: { items: promptsFor(story) }, placeholder: "Type an existing scenario exactly", maxLength: 500,
    step: { disabled: !nextConsoleStep({ hops, live }), onStep: () => live.stepForward(), title: "Reveal one entry from the current run; sends nothing" },
  }} />;
  const publicRun = { hops, live, selected, onSelect: setSelected, runKey, JsonView: Json, mode };
  const flowControls = { revealed: live.revealed, total: live.total, playing: live.playing, held: live.held, speed: live.speed, toggle: live.toggle, replay: live.replay, stepBack: live.stepBack, stepForward: live.stepForward, setSpeed: live.setSpeed };
  const localRefusal = !hops.length && run?.decision === "DENY" ? <span className="console-refusal a2a-local-refusal" data-testid="console-refusal" role="status">
    <strong>Refused before the gateway: {run.code}</strong>
    <span>{run.reason}</span>
    <span><strong>Locally computed exchange #1:</strong> User: {run.user} · actor: {run.act?.sub} · scope: {run.scope}. <code>act={JSON.stringify(run.act)}</code></span>
    <span>No issuer or gateway HTTP request is claimed from this local computation. No bearer or request was sent to the gateway; no run token or hop is retained.</span>
  </span> : null;
  // The provider's ordinary Evidence fitting excludes supplied geometry. A2A uses the documented
  // view slot to enable its measured route fitting without changing any pinned supplier source.
  const evidence = <EvidenceColumn hops={hops} shown={showing} started={Boolean(run)} lead={localRefusal} graph={consoleGraph} viewContent={{
    topology: <A2aTopologyView hops={hops} shown={showing} selected={selected} onSelect={setSelected} graph={consoleGraph} JsonView={Json} runKey={runKey} />,
    // The kit's generic no-hop branch is a pre-run starter. This returned refusal still needs
    // the real TokensView's empty state, without a fabricated hop to get past that branch.
    tokens: !hops.length && !run ? undefined : <>{semanticTokens}<TokensView shown={showing} selected={selected} onSelect={setSelected} JsonView={Json} /></>,
  }} selected={selected} onSelect={setSelected} labId="/a2a-lab/" runKey={runKey} JsonView={Json} onReplay={live.replay} onSkip={live.skip} saveTurns={turns.slice(-1)} working={busy} decision={run ? { outcome: run.error ? "ERROR" : run.decision || (run.stage === "exchange1" ? "EXCHANGE COMPLETE" : "IN PROGRESS"), text: run.error ? run.fail : run.reason } : null} flowControls={flowControls} />;
  // A concrete host wrapper keeps data-empty effective on every descendant; display:contents
  // also lost the fourth supplied teaching step in Chrome's layout, not just its own box.
  return <div className="a2a-console-host" data-empty={!hops.length} style={{ "--console-reference-lane": laneStroke("portal") }}><ConsoleTokenRoles records={shownRoles} consoleView={consoleView} runKey={runKey} shownKey={showing.map((hop) => hop.n).join(",")} /><ConsoleViews labId="/a2a-lab/" externalHeader onViewChange={publishView} intro={{ ...A2A_CONSOLE_GUIDE, compact: true, resizeDiagramOnLabReset: false, summary: <><span data-testid="a2a-header-summary">{A2A_CONSOLE_GUIDE.summary}</span>{localRefusal}</>, step: explainApiCall }} prompts={promptsFor(story)} usedPrompts={history} busy={busy} onFill={setDraft} onAsk={ask} shellBar={shellBar} agent={agent} run={{ ...publicRun, shown: hopsForConsoleTopology(showing), hops: hopsForConsoleTopology(hops) }} graph={consoleGraph} layoutProps={{ ...layoutRest, labId: "/a2a-lab/", onStartOver: clear, evidence }} details={(slot) => <div className="console-details"><div className="page-status"><VerifyMark id="a2a-lab" /></div>{renderDetails(slot, { run, hops: showing })}</div>} /></div>;

}
