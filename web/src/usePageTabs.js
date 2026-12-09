import { useCallback, useEffect, useRef, useState } from "react";

// Lab-specific page tabs live below Console/Details navigation. Scenario execution and the
// Console view transition remain the mounted host's responsibility; each selection is a history destination.
export function pageRoute(hash, pages = []) {
  const value = String(hash || "").replace(/^#/, "");
  const scenario = /^scenario-([a-z0-9-]{1,40})$/.exec(value);
  if (scenario) return { tab: "gate", scenario: scenario[1] };
  return { tab: pages.some((p) => p.id === value) ? value : (pages[0]?.id ?? null), scenario: null };
}

export default function usePageTabs({ pages, initialTab = "gate", onRoute, onSelect }) {
  const [tab, setTab] = useState(() => {
    if (typeof window === "undefined") return initialTab;
    const route = pageRoute(window.location.hash, pages);
    return route.scenario ? initialTab : route.tab;
  });
  const latest = useRef({ pages, initialTab, onRoute, onSelect });
  latest.current = { pages, initialTab, onRoute, onSelect };
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = () => {
      const route = pageRoute(window.location.hash, latest.current.pages);
      const next = route.scenario ? latest.current.initialTab : route.tab;
      setTab(next);
      latest.current.onRoute?.({ ...route, tab: next });
    };
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);
  const selectTab = useCallback((id) => {
    const current = latest.current;
    if (!current.pages.some((p) => p.id === id)) return;
    const changed = window.location.hash !== `#${id}`;
    setTab(id);
    try {
      const u = new URL(window.location.href);
      u.hash = id;
      const state = { ...window.history.state, consoleView: id === "console" ? "console" : "details" };
      // A kit view switch can precede this lab callback; reconcile its hash in this destination entry.
      if (changed) window.history.pushState(state, "", `${u.pathname}${u.search}${u.hash}`);
      else window.history.replaceState(state, "", `${u.pathname}${u.search}${u.hash}`);
    } catch { /* an embedded DOM without history still has its in-memory tab */ }
    current.onSelect?.(id);
  }, []);
  return { tab, selectTab, route: typeof window === "undefined" ? { tab: initialTab, scenario: null } : pageRoute(window.location.hash, pages) };
}
