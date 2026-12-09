import { useCallback, useEffect, useRef, useState } from "react";
import PolicyGate from "./components/PolicyGate";
import DiagramTab from "./components/DiagramTab";
import TalkTrack from "./components/TalkTrack";
import TalkTrackDialog from "./talk-track/TalkTrackDialog";
import HelpDialog from "./help-dialog/HelpDialog";
import { HELP_SECTIONS } from "./helpContent";
import ShellBar from "./top-menu/ShellBar.jsx";
import { applyFontSize } from "./top-menu/TopMenu.jsx";
import ConsoleHost, { openConsoleView, openDetailsView } from "./ConsoleHost.jsx";
import { A2A_CONSOLE_GUIDE } from "./consoleGuide.js";
import { startConsoleViewOf } from "./agent-run/ConsoleViews.jsx";
import usePageTabs, { pageRoute, tabForHistoryState } from "./usePageTabs.js";
import useA2aRun from "./useA2aRun.js";
import "./agent-run/agent-run.css";
import "./agent-run/console.css";
import "./console-followup.css";
import "./agent-run/consumer.css";
import "./evidence/evidence.css";
import "./diagram-kit/diagram-kit.css";
import "./top-menu/top-menu.css";
import ReturnLink from "./return-link/ReturnLink.jsx";
import { readReturnContext, returnLinkFor } from "./return-link/returnTargets.js";
import { scenarioFor, verticalFor } from "./handoffMap";
import { getJson, resetWorkspace, setMode } from "./api";
import VerifyMark from "./components/VerifyMark.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

export const TABS = [
  { id: "console", label: "Agent console" },
  { id: "gate", label: "Delegation & entitlement" },
  { id: "diagram", label: "Diagram" },
  { id: "talk", label: "Talk track" },
];
// Until /api/info answers (and if it fails) the mode is not known, so no wrong MOCK modal or operation appears.
const TAIL = "Nothing here calls a real gateway, identity provider or tenant.";
const CHAIN = "a mock A2A delegation chain, a mock Agent Card registry and a mock RFC 8693 exchange";
export const MODE_LINES = {
  mock: `Everything on this page is simulated: ${CHAIN}. ${TAIL}`,
  hosted: `Hosted simulation: ${CHAIN}. ${TAIL}`,
  real: "Real mode: the configured issuer performs two RFC 8693 exchanges and the configured A2A gateway answers the specialist call. Credentials and bearer tokens stay on the server. The remote policy service owns authorization; the response panel is evidence, not a product-log read.",
};

const AUTHORED_SCENARIO = "a2a-authored-scenario";
const authoredScenario = () => {
  try { return sessionStorage.getItem(AUTHORED_SCENARIO); } catch { return null; }
};

const hashParts = () => {
  const route = pageRoute(window.location.hash, TABS);
  return route.scenario ? { tab: "gate", scenario: route.scenario } : route;
};

const ModeBadge = ({ info }) => <span className="mode-chip" data-mode={info?.mode || "unavailable"} data-testid="mode-badge">{info ? (info.mode === "real" ? "Real" : "Mock") : info === null ? "Unavailable" : "Loading"}</span>;
const UnavailableShell = ({ info }) => <main className="page"><ReturnLink app="a2a-lab" /><p className="muted" role="status"><ModeBadge info={info} /> {info === null ? "Mode unavailable; no Real or Mock operation was started." : "Loading"}</p></main>;

export default function App() {
  const [handoff] = useState(() => readReturnContext(window.location.search));
  const [vertical, setVertical] = useState(() => verticalFor(handoff) || "airlines");
  const [story, setStory] = useState(null);
  const [info, setInfo] = useState(undefined);
  const [error, setError] = useState(null);
  const [graph, setGraph] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem("a2a-theme") || "auto");
  const [fontStep, setFontStep] = useState(() => localStorage.getItem("a2a-font") || "M");
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("a2a-theme", theme); }, [theme]);
  useEffect(() => { applyFontSize(fontStep); localStorage.setItem("a2a-font", fontStep); }, [fontStep]);
  useEffect(() => { getJson("/api/info").then(setInfo, () => setInfo(null)); }, []);
  useEffect(() => { getJson(`/api/scenarios?vertical=${encodeURIComponent(vertical)}`).then((j) => { setStory(j); setError(null); }, (e) => setError(e.message)); }, [vertical]);
  useEffect(() => { getJson(`/api/diagram?vertical=${encodeURIComponent(vertical)}`).then(setGraph, () => setGraph(null)); }, [vertical]);

  const loading = !story || !info;
  return <div className="app">
    {error ? <p className="app-error" role="alert">Could not load the lab ({error}). Is the server running?</p> : null}
    {info === null ? <p className="app-error" role="alert" data-testid="info-unavailable">The lab mode could not be determined. Scenario actions are disabled; retry by reloading this page.</p> : null}
    {loading && <ShellBar brand={{ mark: "A2A", name: "Agent-to-Agent (A2A)", href: "#console" }} theme={{ value: theme, onChange: setTheme }} fontSize={{ value: fontStep, onChange: setFontStep }} returnTo={returnLinkFor("a2a-lab", window.location)} />}
    {!loading && <LoadedApp key={story.vertical} story={story} info={info} vertical={vertical} setVertical={setVertical} graph={graph} theme={theme} setTheme={setTheme} fontStep={fontStep} setFontStep={setFontStep} />}
    {loading && <UnavailableShell info={info} />}
    <ModeModal mode={info ? (info.mode === "real" ? "real" : "mock") : null} lines={{ mock: story?.hosted ? MODE_LINES.hosted : MODE_LINES.mock, real: MODE_LINES.real }} storageKey="a2a-mode" />
  </div>;
}

function LoadedApp({ story, info, vertical, setVertical, graph, theme, setTheme, fontStep, setFontStep }) {
  const [handoff] = useState(() => readReturnContext(window.location.search));
  const [initial] = useState(hashParts);
  const [requested, setRequested] = useState(() => {
    if (scenarioFor(handoff)) {
      sessionStorage.setItem(AUTHORED_SCENARIO, scenarioFor(handoff));
      return scenarioFor(handoff);
    }
    // An explicit external scenario selects Details, but does not run the request before its button is pressed.
    return initial.scenario && authoredScenario() !== initial.scenario ? initial.scenario : null;
  });
  const [detailsEntry] = useState(() => !!handoff || ((!!window.location.hash && window.location.hash !== "#console") || new URLSearchParams(window.location.search).has("details")));
  const [standardView] = useState(() => window.location.hash === "#console" ? "console" : detailsEntry ? "details" : null);
  if (standardView === "details" && startConsoleViewOf("/a2a-lab/", "console") === "console") openDetailsView({ mount: true });
  const [helpOpen, setHelpOpen] = useState(false);
  const [presenter, setPresenter] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [consoleView, setConsoleView] = useState(() => standardView || startConsoleViewOf("/a2a-lab/", "console"));
  const consoleViewRef = useRef(consoleView);
  const publishView = useCallback((next) => {
    consoleViewRef.current = next;
    setConsoleView(next);
  }, []);
  const [kitExtra, setKitExtra] = useState(null);
  useEffect(() => {
    const on = (event) => {
      if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key.toLowerCase() === "p") setPresenter((active) => !active);
      else if (event.key === "Escape") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const [resetSignal, setResetSignal] = useState(0);
  const [resetMsg, setResetMsg] = useState("");
  const controller = useA2aRun({ story, mode: info.mode, requestedId: requested, autoRun: false, resetSignal });
  const resettingRef = useRef(false);
  const locked = () => resettingRef.current || controller.working.current;
  const acceptedHash = useRef(window.location.hash);
  useEffect(() => {
    const on = () => {
      const p = hashParts();
      if (resettingRef.current) {
        if (p.scenario) window.history.replaceState(window.history.state, "", acceptedHash.current || window.location.pathname + window.location.search);
        return;
      }
      if (p.scenario) {
        if (guarded.busy || controller.working.current) {
          const active = controller.selectedId;
          try {
            if (active) {
              sessionStorage.setItem(AUTHORED_SCENARIO, active);
              window.history.replaceState(window.history.state, "", `#scenario-${active}`);
            }
          } catch { /* embedded page */ }
          setRequested(active || null);
          return;
        }
        setRequested(p.scenario);
        const accepted = guarded.select(p.scenario);
        if (!accepted && controller.selectedId === p.scenario) setRequested(null);
        acceptedHash.current = window.location.hash;
        return;
      }
      setRequested(null);
      acceptedHash.current = window.location.hash;
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, [controller.select, controller.selectedId]);
  const select = useCallback((id) => {
    setRequested(null);
    const next = id === "console" ? "console" : "details";
    if (next !== consoleViewRef.current || id === "gate") openConsoleView(next);
    // Neither destination executes a run. The mounted kit and primary tabs share one history route.
  }, []);
  const selectFromHistory = useCallback(() => {
    const route = tabForHistoryState(window.history.state, window.location.hash, TABS);
    // A native scenario destination opens Details while the scenario listener owns execution.
    // Mounting and ordinary Console/Details navigation never execute a request.
    select(route.scenario ? "gate" : route.tab);
  }, [select]);
  const activeTab = useRef("gate");
  const { tab, selectTab, publishRoute } = usePageTabs({ pages: TABS, initialTab: "gate", onSelect: select, onRoute: (route) => { activeTab.current = route.tab; } });
  activeTab.current = tab;
  const onConsoleView = useCallback((view, extra) => {
    publishView(view);
    setKitExtra(extra);
    // Preserve Diagram or Talk track on an ordinary round trip. A native route updates the
    // ref synchronously, before this kit effect can publish with the previous render's callback.
    const previous = window.history.state?.a2aTab;
    const restore = TABS.some((item) => item.id === previous && item.id !== "console") ? previous : "gate";
    const current = activeTab.current;
    const destination = view === "console" ? "console" : current !== "console" ? current : restore;
    if (view === "details") publishRoute({ tab: restore, scenario: null });
    const outgoing = selectTab(destination);
    // The Console entry remembers the Details tab that it came from.
    if (view === "console" && TABS.some((item) => item.id === outgoing && item.id !== "console")) {
      window.history.replaceState({ ...window.history.state, a2aTab: outgoing }, "", window.location.href);
    }
  }, [publishView, publishRoute, selectTab, tab]);
  useEffect(() => {
    // Hash destinations emit popstate and hashchange in Chromium. Consume only the latter:
    // handling both would issue opposite kit switches before ConsoleViews commits its next view.
    window.addEventListener("hashchange", selectFromHistory);
    return () => window.removeEventListener("hashchange", selectFromHistory);
  }, [selectFromHistory]);
  const currentTab = tab === "console" ? "gate" : tab;
  const pickScenario = useCallback((id) => {
    // A run is not a new view: keep its Console/Details destination in history.
    try { sessionStorage.setItem(AUTHORED_SCENARIO, id); } catch { /* embedded page */ }
    setRequested(id);
  }, []);
  const clearConversation = useRef(null);
  const [resetting, setResetting] = useState(false);
  const reset = useCallback(async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setResetting(true);
    controller.clear();
    clearConversation.current?.();
    const ok = await resetWorkspace().catch(() => false);
    controller.clear();
    setResetSignal((n) => n + 1);
    setResetMsg(ok ? "Reset: your workspace's registry flips, runs, chat and evidence are back to defaults." : "Reset failed on the server; the local view was cleared.");
    resettingRef.current = false;
    setResetting(false);
  }, []);
  const guardScenario = (choose) => (...args) => resettingRef.current ? null : choose(...args);
  const guarded = { ...controller,
    busy: controller.busy || resetting,
    locked,
    runScenario: guardScenario(controller.runScenario),
    select: guardScenario(controller.select),
    runManual: guardScenario(controller.runManual),
  };
  const changeMode = async (mode) => {
    const result = await setMode(mode).catch(() => ({ ok: false }));
    if (result.ok) window.location.reload(); else setResetMsg(result.body?.detail || "Could not switch mode.");
  };
  const shellBar = {
    standardTabs: true,
    brand: { mark: "A2A", name: "Agent-to-Agent (A2A)", href: "#console" },
    nav: { items: TABS, current: consoleView === "console" ? "console" : tab === "console" ? "gate" : tab, onSelect: selectTab },
    mode: { value: info.mode, onChange: changeMode, realAvailable: info.realAvailable },
    vertical: { value: vertical, onChange: setVertical, options: story.verticals },
    theme: { value: theme, onChange: setTheme },
    fontSize: { value: fontStep, onChange: setFontStep },
    onReset: reset,
    shelf: true,
    help: { onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" },
    present: { active: presenter, onToggle: () => setPresenter((active) => !active) },
    talkTrack: { active: talkOpen, onToggle: () => setTalkOpen((active) => !active) },
    extra: { node: <><VerifyMark id="a2a-lab" />{kitExtra?.node}</>, sheet: kitExtra?.sheet },
    returnTo: handoff ? { href: returnLinkFor("a2a-lab", window.location).href, label: handoff.label } : null,
  };
  return <div className={presenter ? "app--presenter" : undefined}>
    <ShellBar {...shellBar} />
    <p className="a2a-header-summary intro" data-testid="a2a-header-summary">{A2A_CONSOLE_GUIDE.summary}</p>
    <ConsoleHost controller={guarded} story={story} mode={info.mode} shellBar={shellBar} onViewChange={onConsoleView} onStartOver={reset} onClear={clearConversation} graph={graph} onScenario={(id) => { if (!resettingRef.current) pickScenario(id); }} renderDetails={(slot, diagramRun) => <main className="page">
      <ReturnLink app="a2a-lab" />
      {slot}
      <p className="sr-only" role="status" aria-live="polite">{resetMsg}</p>
      {currentTab !== "diagram" && <div className="page-head"><h2 className="page-title" data-testid="story-title">{story.title}</h2><p className="intro">{story.intro}</p></div>}
      <div id={`panel-${currentTab}`}>
        {presenter && currentTab !== "talk" && <aside className="presenter-say" data-testid="presenter-say" aria-label="Talk track">
          {story.talkTrack.filter((item) => (currentTab === "gate" ? ["say-first", "two-things", "chain", "least-privilege", "who-acting", "unverified"] : ["say-first"]).includes(item.id)).map((item) => <p key={item.id}><strong>{item.title}.</strong> {item.say}</p>)}
        </aside>}
        {currentTab === "gate" && <PolicyGate story={story} onSelect={pickScenario} mode={info.mode} controller={guarded} />}
        {currentTab === "diagram" && <DiagramTab vertical={vertical} resetSignal={resetSignal} run={diagramRun.run} hops={diagramRun.hops} />}
        {currentTab === "talk" && <TalkTrack talk={story.talkTrack} />}
      </div>
    </main>} />
    <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={story.talkTrack} />
    <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/a2a-lab-LAB#readme" />
  </div>;
}
