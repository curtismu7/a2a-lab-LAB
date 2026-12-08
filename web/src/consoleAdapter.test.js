import { describe, expect, it } from "vitest";
import { adaptHops, diagramForConsole, explainApiCall, promptsFor, replyFor, scenarioForPrompt, tokenEvidence, unmatchedReply } from "./consoleAdapter.js";
import { tokensOf } from "./agent-run/tokenChain.js";
import { buildHops } from "../../server/src/trace.js";

const scenarios = [
  { id: "a2a-handoff", title: "UC2: generalist hands off — nested act chain permits" },
  { id: "a2a-unregistered", title: "UC2.6: unregistered specialist — PERMIT_THEN_DENY" },
  { id: "a2a-scope-narrowed", title: "SCOPE: the handoff did not grant the scope" },
  { id: "a2a-plain-act", title: "NOT A HANDOFF: a plain act={agent} token is refused" },
  { id: "a2a-protocol", title: "UC2.7: the Agent Card is served; no bearer is a real 401" },
];
const story = { scenarios };
const hops = [
  { n: 1, from: "agent", to: "idp", label: "Generalist client_credentials actor token", request: "one", response: "two" },
  { n: 2, from: "agent", to: "idp", label: "RFC 8693 exchange #1: user to generalist" },
  { n: 3, from: "agent", to: "idp", label: "Specialist client_credentials actor token" },
  { n: 4, from: "agent", to: "idp", label: "RFC 8693 exchange #2: generalist to specialist" },
  { n: 5, from: "specialist", to: "upstream", label: "A2A gateway", response: "reason here" },
];

describe("Console data adapter", () => {
  it("projects only returned hops, including a returned refusal, in Mock and Real", () => {
    const graph = { title: "A2A", nodes: [{ id: "agent", label: "Generalist" }], steps: [{ from: "user", to: "generalist" }] };
    for (const mode of ["mock", "real"]) {
      const adapted = adaptHops(hops, { decision: "DENY", stage: "gateway" }, mode);
      const projected = diagramForConsole(graph, adapted);
      expect(projected.edges.map((edge) => [edge.id, edge.source, edge.target])).toEqual(hops.map((hop) => [`h${hop.n}`, hop.from, hop.to]));
      expect(projected.edges.every((edge) => edge.hop)).toBe(true);
      expect(projected.edges.at(-1).hop.verdict).toBe("deny");
      expect(projected.nodes[0].label).toBe("Generalist");
      expect(projected.steps).toBeUndefined();
    }
    expect(diagramForConsole(graph, [])).toMatchObject({ nodes: [], edges: [] });
    expect(diagramForConsole(null)).toBeNull();
    expect(diagramForConsole(graph, [null, { from: "agent", to: "agent", label: "internal note" }])).toMatchObject({ nodes: [], edges: [] });
  });

  it("marks returned policy and protocol refusals, not the gateway request or registry lookup", () => {
    const returned = buildHops({ trace: { traceId: "a".repeat(32), span: (() => { let n = 0; return () => (++n).toString(16).padStart(16, "0"); })() }, cast: { castHost: "airguard" }, stage: "policy", code: "unknown_specialist", reason: "The specialist is not registered.", tool: "summary", token: { sub: "demoUser", act: { sub: "specialist", act: { sub: "generalist" } } }, registry: ["other-specialist"] });
    const adapted = adaptHops(returned, { decision: "DENY", stage: "policy", reason: "The specialist is not registered." }, "mock");
    expect(adapted).toHaveLength(4);
    expect([adapted[0], adapted[2]].every((h) => h.verdict !== "deny" && h.kind !== "gateway-check")).toBe(true);
    expect(adapted[1].verdict).toBe("deny");
    expect(adapted[1].kind).toBe("gateway-check");
    expect(adapted[3].verdict).toBe("deny");
    expect(adapted[3].kind).not.toBe("gateway-check");
  });

  it("distinguishes operational failures from returned authorization refusals", () => {
    const failures = [
      { label: "RFC 8693 exchange #1 failure", response: { status: "HTTP/1.1 500", body: { code: "upstream_unavailable", error: "issuer unavailable" } } },
      { label: "A2A gateway unavailable", response: "upstream unavailable after error" },
      { label: "A2A gateway timed out", response: "network timeout; no response" },
    ].map((hop, index) => ({ n: index + 1, from: "agent", to: "gateway", ...hop }));
    expect(adaptHops(failures, { error: true, fail: "Upstream unavailable." }, "real").map((hop) => hop.verdict)).toEqual(["error", "error", "error"]);
    for (const status of [401, 403]) {
      const exchange = { n: 1, from: "agent", to: "idp", label: "RFC 8693 exchange #1 failure", response: `HTTP/1.1 ${status}\ncode: upstream_refused\nissuer rejected the credentials` };
      expect(adaptHops([exchange], { error: true, fail: `Exchange #1 returned HTTP ${status}.` }, "real")[0].verdict).toBe("error");
    }
    expect(adaptHops([{ n: 1, from: "agent", to: "gateway", label: "A2A gateway response", response: { status: "HTTP/1.1 400 Bad Request", body: { error: "invalid_scope" } } }], { error: true, fail: "Exchange refused." }, "real")[0].verdict).toBe("error");
    const denial = { n: 1, from: "specialist", to: "upstream", label: "A2A gateway", response: "HTTP/1.1 403\\n{\"decision\":\"DENY\"}" };
    expect(adaptHops([denial], { decision: "DENY", stage: "gateway", error: true, fail: "Unregistered." }, "real")[0].verdict).toBe("deny");
  });

  it("keeps opaque Real tokens redacted without handles or invented claims", () => {
    const issued = [1, 2].map((number) => ({ number, token: { opaque: true, id: `rt_v1_${number}`, claimsWithheld: true } }));
    const returned = hops.map((hop) => ({ ...hop, response: '{"access_token":"<redacted>"}' }));
    const adapted = adaptHops(returned, { decision: "PERMIT" }, "real", issued);
    expect(adapted.filter((hop) => /exchange/i.test(hop.label)).map((hop) => hop.response.access_token)).toEqual(["<redacted>", "<redacted>"]);
    expect(JSON.stringify(adapted)).not.toContain("rt_v1_");
    expect(JSON.stringify(adapted)).not.toContain("raw-remote-credential");
    const tokens = tokenEvidence(adapted);
    expect(tokens).toHaveLength(2);
    expect(tokens.every((token) => token.masked && token.raw == null && token.payload == null)).toBe(true);
    expect(tokens.map((token) => token.firstHop)).toEqual([2, 4]);
  });

  it("leaves public claims for the published token classifier rather than decoding them here", () => {
    const claims = { iss: "https://issuer.example", sub: "demoUser", act: { sub: "generalist-agent" }, scope: "a2a:get_itinerary_summary", aud: "generalist", exp: 400, iat: 100 };
    const adapted = adaptHops([{ ...hops[1], response: { status: "HTTP/1.1 200" } }], {}, "real", [{ number: 1, token: { ...claims, id: "rt_v1_first", raw: "server-side-only" } }]);
    expect(tokenEvidence(adapted)).toHaveLength(1);
    expect(tokenEvidence(adapted)[0]).toMatchObject({ raw: null, header: null, payload: claims });
    expect(JSON.stringify(adapted)).not.toContain("rt_v1_");
    expect(JSON.stringify(adapted)).not.toContain("server-side-only");
    // #1163 intentionally uncommitted: the current published walker still requires payloads.iss.
    const withoutIssuer = { ...claims };
    delete withoutIssuer.iss;
    const suppressed = adaptHops([{ ...hops[1], response: {} }], {}, "real", [{ number: 1, token: { ...withoutIssuer } }]);
    expect(tokenEvidence(suppressed)).toEqual([]);
  });

  it("classifies raw and malformed Mock token text with the shared walker", () => {
    const valid = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJkZW1vVXNlciJ9.mock";
    const malformed = "eyJhbGciOiJub25lIn0.not-json.signature";
    const tokens = tokenEvidence([{ n: 1, request: { access_token: valid, actor_token: malformed } }]);
    expect(tokenEvidence).toBe(tokensOf); // no lab-owned second classifier
    expect(tokens).toHaveLength(2);
    expect(tokens.find((token) => token.payload)?.payload.sub).toBe("demoUser");
    expect(tokens.find((token) => token.unreadable)).toMatchObject({ raw: malformed, payload: null });
  });

  it("preserves the stubbed Real refusal while attaching public, issuer-less claims", () => {
    const response = { status: "HTTP/1.1 400 Bad Request", body: { detail: "The issuer refused safely." } };
    const claims = { sub: "demoUser", act: { sub: "generalist-agent" }, scope: "a2a:get_itinerary_summary", aud: "generalist", exp: 400, iat: 100 };
    const adapted = adaptHops([{ ...hops[1], response }], { error: true, fail: "Exchange refused." }, "real", [{ number: 1, token: { ...claims, id: "rt_v1_first" } }]);
    expect(adapted[0].response).toEqual({ ...response, claims });
    expect(JSON.stringify(adapted)).toContain("HTTP/1.1 400 Bad Request");
    expect(JSON.stringify(adapted)).toContain("The issuer refused safely.");
    expect(JSON.stringify(adapted)).not.toContain("rt_v1_");
  });

  it("numbers missing or duplicate upstream hops deterministically without fabricating evidence", () => {
    const adapted = adaptHops(hops.map(({ n, ...hop }) => hop), {}, "mock");
    expect(adapted.map((hop) => hop.n)).toEqual([1, 2, 3, 4, 5]);
    const duplicate = adaptHops(hops.map((hop) => ({ ...hop, n: 0 })), {}, "mock");
    expect(new Set(duplicate.map((hop) => hop.n)).size).toBe(5);
    expect(adaptHops([null], {}, "mock")).toEqual([]);
  });

  it("retains an earlier 401 before a final gateway permit", () => {
    const first = { n: 1, from: "agent", to: "gateway", label: "A2A gateway answers 401 without a bearer", response: { code: "missing_bearer", decision: "DENY" } };
    expect(adaptHops([first, hops[4]], { decision: "PERMIT", stage: "gateway" }, "mock").map((hop) => hop.verdict)).toEqual(["deny", "ok"]);
  });

  it("quotes existing scenarios in three groups and never runs an unmatched custom prompt", () => {
    const prompts = promptsFor(story);
    expect(prompts.map((prompt) => prompt.text)).toEqual(scenarios.map((scenario) => scenario.title));
    expect(new Set(prompts.map((prompt) => prompt.category)).size).toBe(3);
    expect(scenarioForPrompt(scenarios[0].title, story)?.id).toBe("a2a-handoff");
    expect(scenarioForPrompt("Perform an unrelated action", story)).toBeNull();
    expect(unmatchedReply(story)).toContain(scenarios[0].title);
  });

  it("returns a factual reply for permit, refusal, partial exchange and upstream failure", () => {
    expect(replyFor({ decision: "DENY", reason: "Unregistered specialist identity." })).toBe("DENIED — Unregistered specialist identity.");
    expect(replyFor({ decision: "COMPLETE", reason: "No gateway call was requested." })).toContain("No gateway call");
    expect(replyFor({ error: true, fail: "The gateway is unavailable." })).toContain("unavailable");
    expect(replyFor({ decision: "PERMIT", reason: "x".repeat(2400) })).toHaveLength(2400);
    expect(replyFor(null)).toBe("Run complete.");
    expect(adaptHops([], { decision: "DENY", stage: "policy" }, "mock")).toEqual([]);
  });

  it("explains protocol roles without asserting an unobserved result", () => {
    expect(explainApiCall(hops[1])).toContain("acting for that user");
    expect(explainApiCall(hops[3])).toContain("nested actor chain");
    expect(explainApiCall(hops[4])).toContain("returned response determines");
    for (const hop of [...hops, null]) expect(explainApiCall(hop)).not.toMatch(/succeeded|permitted|completed successfully/i);
  });
});
