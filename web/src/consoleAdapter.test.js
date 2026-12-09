import { describe, expect, it } from "vitest";
import { adaptHops, diagramForConsole, diagramReferenceForConsole, explainApiCall, promptsFor, replyFor, scenarioForPrompt, tokenEvidence, unmatchedReply } from "./consoleAdapter.js";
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
    expect(flow.edges).toHaveLength(3); // the internal policy evaluation has no invented network edge
    expect(flow.edges.map((edge) => edge.hop.n)).toEqual([1, 2, 3]);
    expect(replyFor(run)).toBe("DENIED — Not registered.");
  });

  it("maps the server reference flow without inventing run evidence", () => {
    const reference = diagramReferenceForConsole({ nodes: [{ id: "generalist", kind: "actor", sub: ["Hands off"] }, { id: "idp", kind: "resource" }], steps: [{ from: "generalist", to: "idp", label: "Token exchange #1" }] });
    expect(reference.graph.nodes[0]).toMatchObject({ id: "generalist", group: "actor", sub: ["Hands off"] });
    expect(reference.graph.edges).toEqual([{ id: "h1", source: "generalist", target: "idp", label: "Token exchange #1", hop: null }]);
    expect(reference.hops).toEqual([{ n: 1, from: "generalist", to: "idp", label: "Token exchange #1", title: "Token exchange #1" }]);
    expect(diagramReferenceForConsole(null)).toEqual({ graph: null, hops: [] });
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

  it("uses the published walker for malformed and opaque returned token text", () => {
    const valid = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJkZW1vVXNlciJ9.mock";
    const malformed = "eyJhbGciOiJub25lIn0.not-json.signature";
    const tokens = tokenEvidence([{ n: 1, request: { access_token: valid, actor_token: malformed } }]);
    expect(tokenEvidence).toBe(tokensOf);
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
