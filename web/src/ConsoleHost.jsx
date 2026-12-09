import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConsoleViews, { consoleViewKey, nextConsoleStep, startConsoleViewOf } from "./agent-run/ConsoleViews.jsx";
import AgentColumn from "./agent-run/AgentColumn.jsx";
import EvidenceColumn from "./agent-run/EvidenceColumn.jsx";
import useRevealedHops from "./agent-run/useRevealedHops.js";
import useChatResume from "./agent-run/useChatResume.js";
import { nowOf } from "./agent-run/nowLine.js";
import { governanceOf } from "./agent-run/governance.js";
import { adaptHops, diagramForConsole, explainApiCall, findScenario, promptsFor, replyFor, scenarioForPrompt, unmatchedReply } from "./consoleAdapter.js";
import Json from "./components/JsonPane.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import { A2A_CONSOLE_GUIDE } from "./consoleGuide.js";

export function openDetailsView({ mount = false } = {}) {
  if (startConsoleViewOf("/a2a-lab/", "console") === "details") return;
  if (!mount) {
    // Enter Details through the kit's own control: its mounted hook owns the view and the agent portal.
    const control = document.querySelector('[data-testid="extra-view-switch"]');
    if (control) { control.click(); return; }
  }
  try { sessionStorage.setItem(consoleViewKey("/a2a-lab/"), JSON.stringify("details")); } catch { /* no storage */ }
}

// A Console history entry is explicit; ordinary lab hashes and direct scenario links belong to Details.
export function viewForHistoryState(state) {
  return ["console", "classic", "details"].includes(state?.consoleView) ? state.consoleView : "details";
}

export function historyEventTarget(event) {
  return event.type === "hashchange" ? event.source : event.target;
}

/** App owns the engine; this mounted host projects its current run into the shared Console, never a second runner. */
export default function ConsoleHost({ controller, story, mode, shellBar, onViewChange, onStartOver, onClear, onScenario, renderDetails, graph }) {
  const { run, tokens, busy, selectedId, runScenario } = controller;
  // The published external-header callback supplies navigation; retain its committed view
  // so a stale event cannot move an open Console to Details before the callback has committed.
  const viewRef = useRef(startConsoleViewOf("/a2a-lab/", "console"));
  const publishView = useCallback((view, extra) => {
    viewRef.current = view;
    onViewChange?.(view, extra);
  }, [onViewChange]);
  const [, refreshView] = useState(0);
  useEffect(() => {
    // Back restores the existing kit state. A fresh/pasted ordinary hash still enters Details.
    const on = (event) => {
      // A busy or resetting scenario navigation is rejected by App; do not independently turn it into Details.
      if (busy || controller.locked?.() || controller.working.current) return;
      if (event.type === "hashchange" && event.state?.consoleView) return;
      if (viewForHistoryState(event.state) === "details" && viewRef.current === "console") openDetailsView();
      refreshView((n) => n + 1);
    };
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, [busy, controller.locked, controller.working]);
  const [turns, setTurns] = useState([]);
  const [history, setHistory] = useState([]);
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState(null);
  const active = useRef(null);
  const serial = useRef(0);
  const hops = useMemo(() => adaptHops(run?.hops || [], run || {}, mode, tokens), [run, mode, tokens]);
  const consoleGraph = useMemo(() => diagramForConsole(graph, hops), [graph, hops]);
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

  const { run: engineRun, tokens: issuedTokens, runScenario: executeScenario, select: chooseScenario, runManual: manualRun, clear: clearRun, ...layoutRest } = controller;
  const showing = live.shown;
  const selectedTurn = turns.at(-1);
  const agent = <AgentColumn agent={{ initials: "A2", name: "A2A generalist", actingFor: "demoUser" }} status={status} now={nowOf(live)} turns={turns.map((turn) => turn.id === selectedTurn?.id && busy ? { ...turn, steps: showing } : turn)} live={live} composer={{
    kind: "chat", value: draft, onChange: setDraft, running: busy, onSubmit: ask, history,
    suggestions: { items: promptsFor(story) }, placeholder: "Type an existing scenario exactly", maxLength: 500,
    step: { disabled: !nextConsoleStep({ hops, live }), onStep: () => live.stepForward(), title: "Reveal one entry from the current run; sends nothing" },
  }} />;
  const publicRun = { hops, shown: showing, live, selected, onSelect: setSelected, runKey, JsonView: Json, mode };
  const flowControls = { revealed: live.revealed, total: live.total, playing: live.playing, held: live.held, speed: live.speed, toggle: live.toggle, replay: live.replay, stepBack: live.stepBack, stepForward: live.stepForward, setSpeed: live.setSpeed };
  const evidence = <EvidenceColumn hops={hops} shown={showing} started={Boolean(run)} selected={selected} onSelect={setSelected} labId="/a2a-lab/" runKey={runKey} JsonView={Json} onReplay={live.replay} onSkip={live.skip} saveTurns={turns.slice(-1)} working={busy} decision={run ? { outcome: run.error ? "ERROR" : run.decision || (run.stage === "exchange1" ? "EXCHANGE COMPLETE" : "IN PROGRESS"), text: run.error ? run.fail : run.reason } : null} flowControls={flowControls} />;
  return <ConsoleViews labId="/a2a-lab/" externalHeader onViewChange={publishView} intro={A2A_CONSOLE_GUIDE} prompts={promptsFor(story)} usedPrompts={history} busy={busy} onFill={setDraft} onAsk={ask} shellBar={shellBar} agent={agent} run={publicRun} graph={consoleGraph} layoutProps={{ ...layoutRest, labId: "/a2a-lab/", onStartOver: clear, evidence }} details={(slot) => <div className="console-details"><div className="page-status"><VerifyMark id="a2a-lab" /></div>{renderDetails(slot, { run, hops: showing })}</div>} />;

}
