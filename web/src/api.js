import { workspaceFetch } from "./workspace";

// The pack (vertical) the page is showing: the specialists, the tool, the scope and the registry follow it on the server.
const withVertical = (url, vertical) => (vertical ? `${url}?vertical=${encodeURIComponent(vertical)}` : url);

export async function getJson(url) {
  const r = await workspaceFetch(url, { method: "GET" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// POST /api/mode: the rule 19 Mock/Real toggle. 409 when Real is not configured.
export async function setMode(source) {
  const r = await workspaceFetch("/api/mode", { method: "POST", body: JSON.stringify({ source }) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

// GET /api/a2a/agent-card: the Agent Card (UC2.7 protocol beat).
export const getAgentCard = (vertical) => getJson(withVertical("/api/a2a/agent-card", vertical));

// RFC 8693 exchange #1: the user consents; the generalist acts for them.
export async function exchangeOne(payload, vertical) {
  const r = await workspaceFetch(withVertical("/api/exchange/one", vertical), { method: "POST", body: JSON.stringify(payload) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

// RFC 8693 exchange #2: the specialist acts via the generalist (nested act, scope narrowed).
export async function exchangeTwo(payload, vertical) {
  const r = await workspaceFetch(withVertical("/api/exchange/two", vertical), { method: "POST", body: JSON.stringify(payload) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

// POST /api/tool: the gated specialist call. 401 (protocol) and 403 (policy) are DATA here.
export async function runTool(payload, vertical) {
  const r = await workspaceFetch(withVertical("/api/tool", vertical), { method: "POST", body: JSON.stringify(payload) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

// The live Agent Card registry (UC2.6).
export const getRegistry = (vertical) => getJson(withVertical("/api/registry", vertical));
export async function setRegistration(payload, vertical) {
  const r = await workspaceFetch(withVertical("/api/registry/set", vertical), { method: "POST", body: JSON.stringify(payload) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

export const resetWorkspace = () => workspaceFetch("/api/reset", { method: "POST", body: "{}" }).then((r) => r.ok);

// POST /api/chat (rule 31): the lab's conversational front door. 400 is DATA here, not an error —
// the caller renders it as a chat error line.
export async function sendChat(payload) {
  const r = await workspaceFetch("/api/chat", { method: "POST", body: JSON.stringify(payload) });
  let body = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

// Rule 27: what each layer logged for this workspace's current run. The body is { record } or { record: null, message }, or
// { error, message } (Rule 23), which the panel shows as it is.
export async function getRunObservability() {
  const r = await workspaceFetch("/api/run-observability", { method: "GET" });
  try { return await r.json(); } catch { return { error: "bad_response", message: `The server answered HTTP ${r.status} without JSON.` }; }
}
