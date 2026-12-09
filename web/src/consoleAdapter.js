import { visible } from "./safeText";
import { tokensOf } from "./agent-run/tokenChain.js";

const CATEGORY = {
  "a2a-protocol": "Protocol",
  "a2a-handoff": "Delegation",
  "a2a-unregistered": "Authorization",
  "a2a-scope-narrowed": "Authorization",
  "a2a-plain-act": "Delegation",
};

export const scenarioForPrompt = (text, story) => story?.scenarios?.find((scenario) => scenario.title === String(text || "").trim()) || null;
export const promptsFor = (story) => (story?.scenarios || []).map((scenario) => ({ id: scenario.id, text: scenario.title, category: CATEGORY[scenario.id] || "Scenarios" }));
export const unmatchedReply = (story) => `Choose one of the existing scenarios exactly as listed:\n${promptsFor(story).map((prompt) => `• ${prompt.text}`).join("\n")}`;
export const findScenario = (story, id) => story?.scenarios?.find((scenario) => scenario.id === id) || null;

// Only the run supplies evidence edges. The complete request map remains the diagram-studio reference map.
const ACTOR = { agent: ["Agent", "agent"], idp: ["Identity provider", "idp"], upstream: ["Upstream service", "api"], gateway: ["Gateway", "gateway"], registry: ["Agent registry", "registry"], tool: ["Tool", "api"], specialist: ["Specialist agent", "agent"] };
export function diagramReferenceForConsole(pattern) {
  if (!pattern?.nodes?.length) return { graph: null, hops: [] };
  const edges = (pattern.steps || []).map((edge, i) => ({ id: `h${i + 1}`, source: edge.from, target: edge.to, label: edge.label, hop: null }));
  return {
    graph: { nodes: pattern.nodes.map(({ kind, ...node }) => ({ ...node, group: kind })), edges },
    // The reference is deliberately unrevealed: it describes the flow, not evidence from a run.
    hops: edges.map((edge, i) => ({ n: i + 1, from: edge.source, to: edge.target, label: edge.label, title: edge.label })),
  };
}

export function diagramForConsole(graph, hops = []) {
  if (!graph) return null;
  const { steps, ...rest } = graph;
  const labels = new Map((graph.nodes || []).map(({ id, label }) => [id, label]));
  const returned = hops.filter((hop) => hop && hop.from !== hop.to && hop.verdict !== "skip");
  const nodes = [];
  for (const hop of returned) for (const id of [hop.from, hop.to]) if (id && !nodes.some((node) => node.id === id)) {
    const [label, group] = ACTOR[id] || [String(id), "neutral"];
    nodes.push({ id, label: labels.get(id) || label, group });
  }
  return { ...rest, nodes, edges: returned.map((hop) => ({ id: `h${hop.n}`, source: hop.from, target: hop.to, label: `${hop.n}. ${hop.title}`, hop })) };
}

const refusalHop = (hop, run) => {
  const response = typeof hop.response === "string" ? hop.response : JSON.stringify(hop.response || "");
  if (!run.error && /\b401\b|missing_bearer/.test(response)) return true;
  const responseDenial = /(?:^|\n)\s*HTTP\/\d(?:\.\d)?\s+(?:401|403)\b/m.test(response) || response.trimStart().startsWith("DENY") || /"decision"\s*:\s*"DENY"/.test(response);
  if (run.decision === "DENY" && (((run.stage === "policy" || run.stage === "protocol") && responseDenial) || (!run.stage && /gateway/i.test(hop.label || "")) || (run.stage === "gateway" && /gateway/i.test(hop.label || "")))) return true;
  return !run.error && responseDenial;
};

// The run's operational failure contract must not turn a returned DENY into an
// authorization error or relabel an earlier successful exchange. Missing response
// text on a failed client/network request is an error, not evidence of success.
const operationalHop = (hop, run) => {
  if (!run.error || refusalHop(hop, run)) return false;
  const response = typeof hop.response === "string" ? hop.response : JSON.stringify(hop.response || "");
  const failedStatus = /(?:^|\n)\s*HTTP\/\d(?:\.\d)?\s+[45]\d\d\b/m.test(response)
    || (typeof hop.response?.status === "number" && hop.response.status >= 400);
  return failedStatus || !response.trim() || /error|fail|unavailable|timeout|unreachable|bad_upstream|no response|malformed|invalid/i.test(response);
};

const publicClaims = (token) => { const { id, opaque, claimsWithheld, raw, ...claims } = token; return claims; };

// Classify returned token-bearing hops with the published walker, without building a viewer or
// decoding any further credentials in the lab. ConsoleHost passes its returned run through this.
export const tokenEvidence = tokensOf;

/** Adapt returned evidence only. No run-inferred nodes, success, decoded secret or new response. */
export const adaptHops = (hops, run, mode, issued = []) => {
  const indexed = new Set();
  const targets = (hops || []).filter(Boolean).map((hop) => {
    let n = hop.n ?? indexed.size + 1;
    while (indexed.has(n)) n += 1;
    indexed.add(n);
    return { ...hop, n };
  });
  if (mode === "real") {
    const exchanges = targets.filter((hop) => /exchange/i.test(hop.label || ""));
    const seen = new Set();
    for (const [index, item] of issued.entries()) {
      const token = item?.token;
      const exchange = exchanges.find((hop) => !seen.has(hop)) || exchanges[index];
      if (!token || !exchange) continue;
      seen.add(exchange);
      const response = exchange.response;
      const prior = response && typeof response === "object" && !Array.isArray(response) ? response : response == null ? {} : { transcript: response };
      targets[targets.indexOf(exchange)] = { ...exchange, response: { ...prior, ...(token.opaque ? { access_token: "<redacted>" } : { claims: publicClaims(token) }) } };
    }
  }
  return targets.map((hop) => ({
    ...hop, title: hop.label || `Step ${hop.n}`,
    verdict: refusalHop(hop, run) ? "deny" : operationalHop(hop, run) ? "error" : hop.verdict || "ok",
    kind: refusalHop(hop, run) && /gateway/i.test(hop.label || "") ? "gateway-check" : hop.kind,
    mode, source: mode, mock: mode !== "real",
  }));
};

/** Keep the returned internal gateway check below the reference routes. */
export const gatewayEvaluationHops = (hops = []) => hops.flatMap((hop, index) => hop?.from !== "gateway" || hop?.to !== "gateway" ? [] : [{ index, hop: { ...hop, title: hop.title || hop.label, fact: hop.fact || hop.title || hop.label, verdict: hop.verdict || "ok" } }]);

export function explainApiCall(hop) {
  const label = String(hop?.label || hop?.title || "");
  if (/client_credentials/i.test(label)) return "The agent authenticates with its own client credentials to obtain an actor token for the following exchange.";
  if (/(?:exchange|token exchange).*#?1\b/i.test(label)) return "The generalist exchanges the signed-in user's access token for a delegated token acting for that user (RFC 8693).";
  if (/(?:exchange|token exchange).*#?2\b/i.test(label)) return "The specialist exchanges the generalist's delegated token for its own token, preserving the nested actor chain and requested scope (RFC 8693).";
  if (/agent card/i.test(label)) return "The caller requests the agent's public Agent Card to discover its identity, skills and endpoint; this is not tool authorization.";
  if (/no bearer|without a bearer|missing_bearer/i.test(label)) return "The lab calls the gateway without a bearer token to show the protocol's authentication refusal, not a business-policy decision.";
  if (/registry|register/i.test(label)) return "The gateway checks the agent registry for the specialist's registration before deciding whether to route the call.";
  if (/scope|least.privilege|narrow/i.test(label)) return "The authorization stage compares the requested scope with the delegation and grants only what the chain permits.";
  if (/act chain|nested act|chain validat/i.test(label)) return "The gateway checks the token's actor chain so the specialist must act through the generalist for the original user.";
  if (/a2a gateway|gateway|message\/send|dispatch/i.test(label)) return "The specialist sends the A2A request to the gateway with its delegated bearer; the returned response determines what happened.";
  if (/user|subject/i.test(label) && /exchange/i.test(label)) return "The token exchange exchanges a subject token for an actor's delegated token; inspect its returned actor, subject, audience and scope claims.";
  return "This is an API call returned by the run. Inspect the request and response for its role and result; no further behavior is inferred.";
}

export function replyFor(run) {
  if (!run) return "Run complete.";
  if (run.error) return visible(run.fail || "The operation failed.");
  const reason = visible(run.reason || "");
  if (run.decision === "PERMIT") return reason ? `PERMITTED — ${reason}`.slice(0, 2400) : "PERMITTED — the gateway routed the specialist call.";
  if (run.decision === "DENY") return reason ? `DENIED — ${reason}` : "DENIED — the call was refused; nothing executed.";
  if (run.decision === "COMPLETE") return reason ? `EXCHANGE COMPLETE — ${reason}` : "EXCHANGE COMPLETE — no gateway call was requested.";
  return reason || "The returned exchange steps are shown in Trace. No gateway verdict was requested.";
}
