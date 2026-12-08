import { useEffect, useMemo, useState } from "react";
import PatternDiagram from "./PatternDiagram";
import { getJson } from "../api";

// These are route semantics, not run outcomes. Only an explicitly adapted hop supplies a verdict.
// Unreturned reference routes remain grey. Returned refusal routes use red, never the brand accent.
export const TRAFFIC = {
  "user>portal": "neutral", "portal>generalist": "neutral",
  "generalist>idp": "exchange", "idp>generalist": "response",
  "specialist>idp2": "exchange", "idp2>specialist": "response",
  "generalist>gateway": "handoff", "specialist>gateway": "handoff",
  "gateway>registry": "registry", "gateway>tool": "dispatch",
  "gateway>specialist": "refusal",
};
const HOP_NODE = { agent: "specialist" };
const exchangeNumber = (label) => /(?:^Generalist\b.*actor token)|#1\b/i.test(label || "") ? 1 : /(?:^Specialist\b.*actor token)|#2\b/i.test(label || "") ? 2 : null;
const isActorToken = (label) => /client_credentials/i.test(label || "");
const nodeFor = (id, exchange) => id === "agent" && exchange ? exchange === 1 ? "generalist" : "specialist" : HOP_NODE[id] ?? id;

/** Adapt only returned/revealed hops. Compute a verdict per hop, never from a run-wide DENY. */
export function hopCalls(run, hops = null) {
  if (!run || !Array.isArray(hops)) return [];
  return hops
    .map((h) => {
      const title = h.title || h.label;
      const exchange = exchangeNumber(title);
      const upstream = h.to === "upstream";
      const gateway = upstream && title === "A2A gateway";
      const denied = gateway && (h.verdict === "deny" || h.verdict === "error");
      const from = denied ? "gateway" : nodeFor(h.from, exchange);
      const to = upstream && exchange ? exchange === 1 ? "idp" : "idp2" : upstream && gateway ? denied ? "specialist" : "gateway" : exchange && h.to === "idp" ? exchange === 1 ? "idp" : "idp2" : nodeFor(h.to, exchange);
      return { from, to, actorToken: isActorToken(title), hop: { title, fact: h.fact || title, verdict: h.verdict || "ok", request: h.request, response: h.response } };
    })
    .filter((c) => c.from && c.to && c.from !== c.to);
}

export function mapDiagram(pattern, run, hops) {
  if (!pattern) return null;
  const calls = hopCalls(run, hops);
  const steps = pattern.steps.map((s) => ({ ...s, traffic: TRAFFIC[`${s.from}>${s.to}`] }));
  if (!calls.length) return { ...pattern, steps };
  const available = [...calls];
  // Exchange #1 and #2 share the physical agent→issuer route. Match each occurrence to its returned exchange.
  for (const s of steps) {
    if (s.hop || !["idp", "idp2"].includes(s.to)) continue;
    const i = available.findIndex((c) => !c.actorToken && c.from === s.from && c.to === s.to);
    if (i >= 0) s.hop = available.splice(i, 1)[0].hop;
  }
  // Other routes match actual source/target, not static topology order; exchanging an actor token is not a reply.
  for (const s of steps) {
    if (s.hop || !TRAFFIC[`${s.from}>${s.to}`] || TRAFFIC[`${s.from}>${s.to}`] === "neutral") continue;
    const i = available.findLastIndex((c) => !c.actorToken && c.from === s.from && c.to === s.to);
    if (i >= 0) s.hop = available.splice(i, 1)[0].hop;
  }
  return { ...pattern, steps };
}

export default function DiagramTab({ vertical, resetSignal, run = null, hops = null }) {
  const [pattern, setPattern] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setPattern(null); getJson(`/api/diagram?vertical=${encodeURIComponent(vertical)}&name=a2a-flow`).then(setPattern, (e) => setError(e.message)); }, [vertical]);
  // Only hops actually returned by the last run appear on matching arrows: reference traffic stays unreturned.
  const withHops = useMemo(() => mapDiagram(pattern, run, hops), [pattern, run, hops]);
  if (error) return <p className="field-error" role="alert">Could not load the diagram ({error}).</p>;
  if (!pattern) return <p className="muted">Loading...</p>;
  return (
    <>
      <PatternDiagram key={vertical} pattern={withHops} resetSignal={resetSignal} />
    </>
  );
}
