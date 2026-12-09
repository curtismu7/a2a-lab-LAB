import { describe, expect, it } from "vitest";
import { adaptHops, diagramForConsole, explainApiCall, mockTokenRoles, promptsFor, replyFor, scenarioForPrompt, tokenEvidence, unmatchedReply } from "./consoleAdapter.js";
import { tokensOf } from "./agent-run/tokenChain.js";

const scenarios = [
  { id: "a2a-handoff", title: "UC2: generalist hands off — nested act chain permits" },
  { id: "a2a-unregistered", title: "UC2.6: unregistered specialist — PERMIT_THEN_DENY" },
  { id: "a2a-scope-narrowed", title: "SCOPE: the handoff did not grant the scope" },
  { id: "a2a-plain-act", title: "NOT A HANDOFF: a plain act={agent} token is refused" },
  { id: "a2a-protocol", title: "UC2.7: the Agent Card is served; no bearer is a real 401" },
];
const story = { scenarios };
const returned = [
  { n: 1, from: "agent", to: "idp", label: "exchange #1", request: "redacted #1", response: "HTTP/1.1 200" },
  { n: 2, from: "agent", to: "idp", label: "exchange #2", request: "redacted #2", response: "HTTP/1.1 200" },
  { n: 3, from: "agent", to: "gateway", label: "Specialist gateway", request: "redacted call", response: "HTTP/1.1 403\ncode: unregistered_specialist" },
  { n: 4, from: "gateway", to: "gateway", label: "registry check", request: "redacted check", response: '{"decision":"DENY"}' },
];

describe("lab adapter into the published evidence kit", () => {
  it("keeps all four returned gateway hops, refusals and the separate Console map", () => {
    const run = { decision: "DENY", stage: "policy", reason: "Not registered." };
    const hops = adaptHops(returned, run, "mock");
    expect(hops).toHaveLength(4);
    expect(hops.map((hop) => hop.verdict)).toEqual(["ok", "ok", "deny", "deny"]);
    expect(hops.every((hop) => hop.mock && !JSON.stringify(hop).includes(" supersecret"))).toBe(true);
    const flow = diagramForConsole({ id: "complete", nodes: [{ id: "user" }, { id: "agent" }], steps: [{ id: "reference" }] }, hops);
    expect(flow.id).toBe("complete");
    expect(flow.edges.map((edge) => [edge.id, edge.source, edge.target])).toEqual([["h1", "generalist", "idp"], ["h2", "generalist", "idp"], ["h3", "generalist", "gateway"]]);
    expect(flow.nodes.map((node) => node.id)).toEqual(["generalist", "idp", "gateway"]);
    expect(replyFor(run)).toBe("DENIED — Not registered.");
  });

  it.each([
    ["mock", "a2a", "specialist", "tool", "tool"],
    ["real", "specialist", "specialist", "tool", "tool"],
  ])("keeps %s returned route ids aligned with their graph nodes", (mode, from, node, to, target) => {
    const source = [
      { n: 1, from, to: "gateway", label: "Specialist calls the A2A gateway" },
      { n: 2, from: "gateway", to: "registry", label: "Agent Card registry check" },
      { n: 3, from: "gateway", to, label: "Tool dispatch" },
    ];
    const flow = diagramForConsole({ id: "a2a-flow", nodes: [{ id: "specialist", label: "Specialist", sub: ["Returned agent identity"] }, { id: "tool", label: "Tool" }], steps: [] }, adaptHops(source, { decision: "PERMIT" }, mode));
    expect(flow.nodes.map((item) => item.id)).toEqual([node, "gateway", "registry", target]);
    expect(flow.edges.map((edge) => [edge.id, edge.source, edge.target])).toEqual([["h1", node, "gateway"], ["h2", "gateway", "registry"], ["h3", "gateway", target]]);
    const ids = new Set(flow.nodes.map((item) => item.id));
    expect(flow.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))).toBe(true);
    expect(flow.nodes[0]).toMatchObject({ label: "Specialist", sub: ["Returned agent identity"] });
  });

  it("keeps the complete supplied reference as neutral geometry before a run", () => {
    const graph = {
      id: "reference",
      nodes: [{ id: "user", label: "User" }, { id: "agent", label: "Main Agent" }, { id: "tool", label: "Tool" }],
      steps: [{ from: "user", to: "agent", title: "Ask" }, { from: "agent", to: "tool", title: "Call" }],
    };
    const flow = diagramForConsole(graph);
    expect(flow).not.toBe(graph);
    expect(flow.nodes).toEqual(graph.nodes);
    expect(flow.edges.map((edge) => [edge.source, edge.target])).toEqual([["user", "agent"], ["agent", "tool"]]);
    expect(flow.edges.every((edge) => edge.hop == null)).toBe(true);
    expect(flow.steps).toBeUndefined();
    expect(graph).not.toHaveProperty("edges");
  });

  it("maps returned Mock and stubbed Real operations to the actors that actually participated", () => {
    const raw = "eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL215dGg6Ly9tb2NrLmV4YW1wbGUiLCJzdWIiOiJkZW1vVXNlciIsImFjdCI6eyJzdWIiOiJzcGVjaWFsaXN0In19.mock";
    const protocol = [
      { n: 1, from: "gateway", to: "gateway", label: "exchange #1" },
      { n: 2, from: "gateway", to: "gateway", label: "exchange #2" },
      { n: 3, from: "gateway", to: "agent", label: "Specialist calls the A2A gateway", response: raw },
      { n: 4, from: "gateway", to: "agent", label: "DENY: the registry decides, not just the shape", response: "HTTP/1.1 403" },
    ];
    const hops = adaptHops(protocol, { decision: "DENY", stage: "policy" }, "mock");
    expect(hops.map(({ from, to, title }) => ({ from, to, title }))).toEqual([
      { from: "gateway", to: "gateway", title: "RFC 8693 exchange #1: user to generalist" },
      { from: "gateway", to: "gateway", title: "RFC 8693 exchange #2: generalist to specialist" },
      { from: "specialist", to: "gateway", title: "Specialist calls the A2A gateway" },
      { from: "gateway", to: "specialist", title: "DENY: the registry decides, not just the shape" },
    ]);
    expect(hops[2].response).toBe(raw); // Mock's existing teaching-token disclosure stays intact.
    const real = adaptHops([
      { n: 1, from: "agent", to: "upstream", label: "RFC 8693 exchange #1: user to generalist" },
      { n: 2, from: "agent", to: "upstream", label: "Specialist client_credentials: actor token" },
      { n: 3, from: "agent", to: "upstream", label: "RFC 8693 exchange #2: generalist to specialist" },
      { n: 4, from: "specialist", to: "upstream", label: "A2A gateway" },
    ], { decision: "PERMIT" }, "real", [{ token: { opaque: true } }, { token: { opaque: true } }]);
    expect(real.map((hop) => [hop.from, hop.to])).toEqual([["agent", "idp"], ["specialist", "idp"], ["specialist", "idp"], ["specialist", "gateway"]]);
    expect(diagramForConsole({ nodes: [], steps: [] }, real).edges.map(({ source, target }) => [source, target])).toEqual([["generalist", "idp"], ["specialist", "idp"], ["specialist", "idp"], ["specialist", "gateway"]]);
  });

  it("distinguishes a returned no-bearer protocol refusal from an operational failure", () => {
    const probe = adaptHops([{ label: "A2A gateway no bearer", response: "HTTP/1.1 401\ncode: missing_bearer" }], { decision: "PERMIT", stage: "policy" }, "mock");
    expect(probe[0]).toMatchObject({ verdict: "deny", kind: "gateway-check" });
    const failure = adaptHops([{ label: "issuer", response: "HTTP/1.1 503 upstream unavailable" }], { error: true, fail: "issuer unavailable" }, "real");
    expect(failure[0].verdict).toBe("error");
    expect(replyFor({ error: true, fail: "issuer unavailable" })).toBe("issuer unavailable");
  });

  it("classifies issued Real tokens and exposes public claims without a raw or opaque token", () => {
    const claims = { iss: "https://issuer.example", sub: "demoUser", act: { sub: "generalist" } };
    const issued = [{ number: 1, token: { ...claims, id: "rt_v1_server_handle", raw: "not-public" } }];
    const [hop] = adaptHops([returned[0]], { error: true, fail: "later exchange failed" }, "real", issued);
    expect(hop.verdict).toBe("ok");
    expect(hop.response.claims).toEqual(claims);
    expect(JSON.stringify(hop)).not.toContain("rt_v1_server_handle");
    expect(JSON.stringify(hop)).not.toContain("not-public");
    expect(tokenEvidence([hop])[0]).toMatchObject({ raw: null, payload: claims });
    const [opaque] = adaptHops([returned[0]], {}, "real", [{ token: { id: "rt_v1_opaque", opaque: true } }]);
    expect(opaque.response.access_token).toBe("<redacted>");
    expect(opaque.response.claims).toBeUndefined();
    expect(JSON.stringify(opaque)).not.toContain("rt_v1_opaque");
    expect(tokenEvidence([opaque])[0]).toMatchObject({ masked: true, raw: null, payload: null });
    // Supplier #1163 remains separate: the published walker requires iss for unredacted claims.
    const withoutIssuer = { sub: "demoUser", act: { sub: "generalist" } };
    expect(tokenEvidence(adaptHops([returned[0]], {}, "real", [{ token: withoutIssuer }]))).toEqual([]);
  });

  it("shows Mock's existing subject, actor and exchange records as three distinct token roles", () => {
    const issued = [{ number: 1, token: { iss: "mock exchange #1", sub: "demoUser", act: { sub: "generalist-agent" } } }, { number: 2, token: { iss: "mock exchange #2", sub: "demoUser", act: { sub: "itinerary-specialist", act: { sub: "generalist-agent" } } } }];
    const hops = adaptHops([{ n: 2, from: "gateway", to: "gateway", label: "Gateway reads the nested act chain" }], { decision: "PERMIT" }, "mock", issued);
    expect(hops).toHaveLength(1);
    const records = mockTokenRoles(issued);
    expect(records.map(({ title, exchange, claims }) => ({ title, exchange, claims }))).toEqual([
      { title: "User token", exchange: 1, claims: { sub: "demoUser", aud: "a2a-gateway", source: "local mock exchange #1; not a separate sign-in or issuer HTTP request" } },
      { title: "Agent token", exchange: 1, claims: { sub: "generalist-agent", client_id: "generalist-agent", aud: "a2a-gateway", source: "local mock actor claim; not a separate actor-token issuance or issuer HTTP request" } },
      { title: "Delegated token", exchange: 2, claims: issued[1].token },
    ]);
    expect(records.every(({ claims }) => !Object.hasOwn(claims, "raw") && !Object.hasOwn(claims, "id"))).toBe(true);
    expect(hops[0].mockSemanticClaims).toEqual(records);
    // Transport discovery remains entirely the pinned walker's responsibility.
    expect(tokenEvidence(hops)).toEqual(tokensOf(hops));
    expect(hops[0].request).toBeUndefined();
    expect(hops[0].response).toBeUndefined();
    expect(mockTokenRoles([issued[0]], "mock").map(({ title }) => title)).toEqual(["User token", "Agent token"]);
    expect(mockTokenRoles(issued, "real")).toEqual([]);
  });

  it("uses the published walker for malformed and opaque returned token text", () => {
    const valid = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJkZW1vVXNlciJ9.mock";
    const malformed = "eyJhbGciOiJub25lIn0.not-json.signature";
    const tokens = tokenEvidence([{ n: 1, request: { access_token: valid, actor_token: malformed } }]);
    expect(tokensOf).toBeTypeOf("function"); // the shared walker remains the transport-token authority
    expect(tokens.find((token) => token.payload)?.payload.sub).toBe("demoUser");
    expect(tokens.find((token) => token.unreadable)).toMatchObject({ raw: malformed, payload: null });
    const issued = [1, 2].map((number) => ({ number, token: { opaque: true, id: `rt_v1_${number}` } }));
    const adapted = adaptHops([returned[0], returned[1]], { decision: "PERMIT" }, "real", issued);
    const opaque = tokenEvidence(adapted);
    expect(opaque).toHaveLength(2);
    expect(opaque.every((token) => token.masked && token.raw == null && token.payload == null)).toBe(true);
    expect(JSON.stringify(adapted)).not.toContain("rt_v1_");
  });

  it("numbers missing or duplicate hops without fabricating evidence and retains a protocol 401", () => {
    expect(adaptHops(returned.map(({ n, ...hop }) => hop), {}, "mock").map((hop) => hop.n)).toEqual([1, 2, 3, 4]);
    expect(new Set(adaptHops(returned.map((hop) => ({ ...hop, n: 0 })), {}, "mock").map((hop) => hop.n)).size).toBe(4);
    expect(adaptHops([null], {}, "mock")).toEqual([]);
    const first = { n: 1, from: "agent", to: "gateway", label: "A2A gateway answers 401 without a bearer", response: { code: "missing_bearer", decision: "DENY" } };
    const permitted = { n: 2, from: "specialist", to: "upstream", label: "A2A gateway response", response: "HTTP/1.1 200" };
    expect(adaptHops([first, permitted], { decision: "PERMIT", stage: "gateway" }, "mock").map((hop) => hop.verdict)).toEqual(["deny", "ok"]);
  });

  it("quotes existing scenarios in three groups and never runs an unmatched custom prompt", () => {
    expect(promptsFor(story).map((prompt) => prompt.text)).toEqual(scenarios.map((scenario) => scenario.title));
    expect(new Set(promptsFor(story).map((prompt) => prompt.category)).size).toBe(3);
    expect(scenarioForPrompt(scenarios[0].title, story)?.id).toBe("a2a-handoff");
    expect(scenarioForPrompt("Perform an unrelated action", story)).toBeNull();
    expect(unmatchedReply(story)).toContain(scenarios[0].title);
    expect(replyFor({ decision: "PERMIT", reason: "x".repeat(2400) })).toHaveLength(2400);
    expect(replyFor({ decision: "COMPLETE", reason: "No gateway call was requested." })).toContain("No gateway call");
    expect(replyFor(null)).toBe("Run complete.");
    for (const hop of [...returned, null]) expect(explainApiCall(hop)).not.toMatch(/succeeded|permitted|completed successfully/i);
  });
});
