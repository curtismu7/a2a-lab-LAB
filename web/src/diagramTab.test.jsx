import { describe, expect, it } from "vitest";
import { hopCalls, mapDiagram } from "./components/DiagramTab";
import { adaptHops } from "./consoleAdapter";
import { buildHops } from "../../server/src/trace";

const nodes = [["generalist", "actor"], ["gateway", "policy"], ["registry", "resource"], ["tool", "resource"], ["specialist", "actor"], ["idp", "resource"], ["idp2", "resource"], ["user", "human"], ["portal", "resource"]].map(([id, kind], i) => ({ id, kind, x: i * 190, y: 0 }));
const steps = [
  { from: "generalist", to: "idp", label: "Token exchange #1" }, { from: "idp", to: "generalist", label: "Delegated token" },
  { from: "specialist", to: "idp2", label: "Token exchange #2" }, { from: "idp2", to: "specialist", label: "Nested token" },
  { from: "specialist", to: "gateway", label: "message/send" }, { from: "gateway", to: "registry", label: "Agent Card check" },
  { from: "gateway", to: "specialist", label: "Refusal", dashed: true }, { from: "gateway", to: "tool", label: "Tool dispatch" },
  { from: "user", to: "portal", label: "Access" },
];
const graph = { nodes, steps };
const hop = (label, extra = {}) => ({ title: label, label, verdict: "ok", request: `request ${label}`, response: `response ${label}`, ...extra });

describe("existing Diagram evidence mapping", () => {
  it("keeps all reference routes without fabricating user/portal evidence", () => {
    const mapped = mapDiagram(graph, null, null);
    expect(mapped.steps.every((step) => !step.hop)).toBe(true);
    expect(mapped.steps.find((step) => step.from === "user").traffic).toBe("neutral");
    expect(hopCalls({ decision: "DENY" }, [])).toEqual([]);
  });

  it("keeps all four Mock gateway hops and their returned internal policy evidence via the shared adapter", () => {
    const returned = buildHops({ trace: { traceId: "a".repeat(32), span: () => "1".repeat(16) }, cast: { castHost: "airguard" }, stage: "policy-deny", code: "unregistered_specialist", reason: "Not registered.", tool: "summary", token: { sub: "demoUser", act: { sub: "rogue-specialist", act: { sub: "generalist-agent" } } }, registry: [] });
    const adapted = adaptHops(returned, { decision: "DENY", stage: "policy" }, "mock");
    const mapped = mapDiagram(graph, { decision: "DENY", stage: "policy" }, adapted);
    expect(mapped.steps.find((step) => step.label === "message/send").hop.title).toContain("Specialist calls");
    expect(mapped.steps.find((step) => step.label === "Agent Card check").hop.title).toContain("registry");
    expect(mapped.steps.find((step) => step.label === "Refusal").hop.response).toContain("HTTP/1.1 403");
    expect(mapped.steps.find((step) => step.label === "Tool dispatch").hop).toBeUndefined();
    expect(adapted).toHaveLength(4);
    expect(adapted.filter((call) => call.from !== call.to)).toHaveLength(3); // an internal registry check has no invented route
    expect(adapted[1].verdict).toBe("deny");
    expect(adapted[3].verdict).toBe("deny");
  });

  it("distinguishes actor tokens and exchanges, and uses the actual specialist for exchange two", () => {
    const returned = [
      hop("Generalist client_credentials actor token", { from: "agent", to: "idp" }),
      hop("RFC 8693 exchange #1", { from: "agent", to: "idp", response: "redacted #1" }),
      hop("Specialist client_credentials actor token", { from: "agent", to: "idp" }),
      hop("RFC 8693 exchange #2", { from: "agent", to: "idp", response: "redacted #2" }),
    ];
    const calls = hopCalls({}, returned);
    expect(calls.map((call) => [call.from, call.to])).toEqual([["generalist", "idp"], ["generalist", "idp"], ["specialist", "idp2"], ["specialist", "idp2"]]);
    const mapped = mapDiagram(graph, {}, returned);
    expect(mapped.steps.find((step) => step.to === "idp").hop.response).toBe("redacted #1");
    expect(mapped.steps.find((step) => step.to === "idp2").hop.response).toBe("redacted #2");
  });

  it("maps a returned Real refusal without marking the earlier gateway call denied or inventing tool success", () => {
    const mapped = mapDiagram(graph, { decision: "DENY", stage: "gateway" }, [
      hop("Specialist calls the A2A gateway", { from: "agent", to: "gateway" }),
      hop("DENY: the registry decides", { from: "gateway", to: "agent", verdict: "deny", response: "redacted refusal" }),
    ]);
    expect(mapped.steps.find((step) => step.label === "message/send").hop.verdict).toBe("ok");
    expect(mapped.steps.find((step) => step.label === "Refusal").hop.response).toBe("redacted refusal");
    expect(mapped.steps.find((step) => step.label === "Tool dispatch").hop).toBeUndefined();
  });

  it("maps the server's Real upstream hops and preserves a response-only refusal", () => {
    const mapped = mapDiagram(graph, { decision: "DENY", stage: "gateway" }, [
      hop("RFC 8693 exchange #1: user to generalist", { from: "agent", to: "upstream", response: "real redacted #1" }),
      hop("RFC 8693 exchange #2: generalist to specialist", { from: "agent", to: "upstream", response: "real redacted #2" }),
      hop("A2A gateway", { from: "specialist", to: "upstream", verdict: "deny", response: "HTTP/1.1 403\nreal redacted refusal" }),
    ]);
    expect(mapped.steps.find((step) => step.to === "idp").hop.response).toBe("real redacted #1");
    expect(mapped.steps.find((step) => step.to === "idp2").hop.response).toBe("real redacted #2");
    expect(mapped.steps.find((step) => step.label === "Refusal").hop.response).toContain("real redacted refusal");
    expect(mapped.steps.find((step) => step.label === "message/send").hop).toBeUndefined();
    expect(mapped.steps.find((step) => step.label === "Tool dispatch").hop).toBeUndefined();
  });

  it("uses the authenticated call when the protocol probe returned first", () => {
    const mapped = mapDiagram(graph, { decision: "PERMIT", stage: "policy" }, [
      hop("Specialist calls the A2A gateway", { from: "agent", to: "gateway", request: "no bearer request" }),
      hop("No bearer: a real 401 before anything else", { from: "gateway", to: "agent", verdict: "deny", response: "HTTP/1.1 401\ncode: missing_bearer" }),
      hop("Specialist calls the A2A gateway", { from: "agent", to: "gateway", request: "authenticated request" }),
    ]);
    expect(mapped.steps.find((step) => step.label === "message/send").hop.request).toBe("authenticated request");
    expect(mapped.steps.find((step) => step.label === "Refusal").hop.response).toContain("missing_bearer");
  });
});
