import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, startHttpServer } from '../src/app.js';
import { createHealth } from '../src/health.js';
import { createWorkspaces } from '../src/workspaces.js';
import { assertRunObservability } from '../src/runObservability.js';
import { RealUpstreamError, createRealClient, decodeTokenClaims } from '../src/real.js';

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'none' })}.${b64(claims)}.signature`;
const t1 = jwt({ sub: 'person-1', act: { sub: 'generalist-real' }, aud: 'intermediate', scope: 'agent:invoke', exp: 4102444800 });
const t2 = jwt({ sub: 'person-1', act: { sub: 'specialist-real', act: { sub: 'generalist-real' } }, aud: 'a2a', scope: 'itinerary:read', exp: 4102444800 });
const ENV = {
  MODE: 'real',
  A2ALAB_REAL_URL: 'https://issuer.example/as/token',
  A2ALAB_REAL_CLIENT_ID: 'generalist-real', A2ALAB_REAL_CLIENT_SECRET: 'generalist-secret',
  A2ALAB_REAL_SPECIALIST_CLIENT_ID: 'specialist-real', A2ALAB_REAL_SPECIALIST_CLIENT_SECRET: 'specialist-secret',
  A2ALAB_REAL_SUBJECT_TOKEN: 'subject-secret-token',
  A2ALAB_REAL_GENERALIST_AUDIENCE: 'intermediate', A2ALAB_REAL_GENERALIST_SCOPE: 'agent:invoke',
  A2ALAB_REAL_SPECIALIST_AUDIENCE: 'a2a',
  A2ALAB_REAL_GATEWAY_URL: 'https://gateway.example/a2a',
  A2ALAB_REAL_AGENT_CARD_URL: 'https://agent.example/.well-known/agent-card.json',
};
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function upstream({ gatewayStatus = 200, gatewayBody = { jsonrpc: '2.0', id: 1, result: { answer: 'Itinerary ready' } }, cardBody = { name: 'Real agent', protocolVersion: '0.3.0' }, cardStatus = 200, failToken = false, failTokenAfterDelay = null, tokenBody = null, hangToken = false, slowExchange = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init: { ...init, body: init.body?.toString() } });
    if (String(url) === new URL(ENV.A2ALAB_REAL_AGENT_CARD_URL).href) return json(cardBody, cardStatus);
    if (String(url) === new URL(ENV.A2ALAB_REAL_GATEWAY_URL).href) return json(gatewayBody, gatewayStatus);
    if (failToken) return json({ error: 'temporarily_unavailable', error_description: 'issuer unavailable' }, 503);
    if (failTokenAfterDelay && new URLSearchParams(typeof init.body === 'string' ? init.body : init.body?.toString() || '').get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange') {
      failTokenAfterDelay.started?.(); await failTokenAfterDelay.release;
      return json({ error: 'access_denied', error_description: 'issuer refused after reset' }, 401);
    }
    if (tokenBody) return json(tokenBody);
    if (hangToken) return new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'TimeoutError'; reject(e); }, { once: true });
    });
    const p = new URLSearchParams(typeof init.body === 'string' ? init.body : init.body.toString());
    if (slowExchange && p.get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange') {
      slowExchange.started?.();
      await slowExchange.release;
    }
    if (p.get('grant_type') === 'client_credentials') return json({ access_token: p.get('client_id') === 'generalist-real' ? 'generalist-actor-secret' : 'specialist-actor-secret' });
    if (p.get('subject_token') === ENV.A2ALAB_REAL_SUBJECT_TOKEN) return json({ access_token: t1 });
    return json({ access_token: t2 });
  };
  return { calls, fetchImpl };
}

async function withReal(fn, options = {}, appOptions = {}) {
  const health = createHealth({ intervalMs: 3_600_000 }); await health.ready;
  const lines = [];
  const up = upstream(options);
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app: createApp({ health, configFile: '/none.json', env: ENV, realFetch: up.fetchImpl, log: (l) => lines.push(l), ...appOptions }) });
  const base = url.replace(/\/$/, '');
  const call = async (method, path, body, ws = 'real-test') => {
    const r = await fetch(base + path, { method, headers: { origin: base, 'content-type': 'application/json', 'x-workspace': ws }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  try { await fn({ call, calls: up.calls, lines, base }); } finally { health.stop(); await new Promise((r) => server.close(r)); }
}

test('Real: two RFC 8693 exchanges and a real A2A call carry tokens and trace context, never secrets in evidence', async () => {
  await withReal(async ({ call, calls, lines }) => {
    assert.equal((await call('GET', '/api/info')).body.source, 'real');
    const noBearer = await call('POST', '/api/tool', {});
    assert.equal(noBearer.status, 400); assert.equal(noBearer.body.error, 'token_required');
    assert.equal((await call('GET', '/api/run-observability')).body.record, null, 'no remote response is invented for a missing handle');
    const first = await call('POST', '/api/exchange/one', { user: 'must-not-be-used', generalist: 'must-not-be-used' });
    assert.equal(first.status, 200);
    assert.equal(first.body.token.sub, 'person-1');
    const second = await call('POST', '/api/exchange/two', { generalistToken: first.body.token, specialist: 'must-not-be-used' });
    assert.equal(second.status, 200);
    assert.equal(second.body.token.act.act.sub, 'generalist-real');
    const tool = await call('POST', '/api/tool', { token: second.body.token, tool: 'get_itinerary_summary' });
    assert.equal(tool.status, 200);
    assert.equal(tool.body.decision, 'PERMIT');
    assert.equal(tool.body.stage, 'gateway');
    assert.equal(tool.body.result.result.answer, 'Itinerary ready');
    const forms = calls.filter((c) => c.url === new URL(ENV.A2ALAB_REAL_URL).href).map((c) => new URLSearchParams(typeof c.init.body === 'string' ? c.init.body : c.init.body.toString()));
    assert.equal(forms.filter((p) => p.get('grant_type') === 'client_credentials').length, 2);
    assert.equal(forms.filter((p) => p.get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange').length, 2);
    const exchanges = forms.filter((p) => p.get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange');
    assert.equal(exchanges[0].get('subject_token'), ENV.A2ALAB_REAL_SUBJECT_TOKEN, JSON.stringify(calls.map((c) => ({ url: c.url, body: c.init.body }))));
    assert.equal(exchanges[0].get('actor_token'), 'generalist-actor-secret');
    assert.equal(exchanges[1].get('subject_token'), t1);
    assert.equal(exchanges[1].get('actor_token'), 'specialist-actor-secret');
    assert.equal(exchanges[1].get('audience'), 'a2a');
    const a2a = calls.find((c) => c.url === new URL(ENV.A2ALAB_REAL_GATEWAY_URL).href);
    assert.equal(a2a.init.headers.authorization, `Bearer ${t2}`);
    assert.match(a2a.init.headers.traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    assert.equal(JSON.parse(a2a.init.body).params.skill, 'get_itinerary_summary');
    const evidence = JSON.stringify(tool.body.hops) + lines.join('');
    assert.ok(!evidence.includes('generalist-secret'));
    assert.ok(!evidence.includes('subject-secret-token'));
    assert.ok(!evidence.includes(t1) && !evidence.includes(t2));
    const record = (await call('GET', '/api/run-observability')).body.record;
    assert.equal(record.source, 'real');
    assert.deepEqual(assertRunObservability(record), []);
    assert.ok(record.rows.filter((r) => !['not-logged'].includes(r.origin)).every((r) => r.origin === 'response'));
  });
});

test('Real: the gateway refusal is preserved, the card is fetched, and registry mutation is not simulated', async () => {
  await withReal(async ({ call, calls }) => {
    const card = await call('GET', '/api/a2a/agent-card');
    assert.equal(card.body.name, 'Real agent');
    assert.ok(calls.some((c) => c.url === new URL(ENV.A2ALAB_REAL_AGENT_CARD_URL).href));
    assert.equal((await call('POST', '/api/registry/set', { specialist: 'x', registered: true })).status, 409);
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const refused = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.decision, 'DENY');
    assert.equal(refused.body.code, 'policy_denied');
    assert.match(refused.body.hops[0].response, /403/);
  }, { gatewayStatus: 403, gatewayBody: { error: 'policy_denied', message: 'The remote agent is not granted.' } });
});

test('Real: an opaque issued token reaches the next hop without fabricated claims', async () => {
  const up = upstream();
  const opaque = up.fetchImpl;
  up.fetchImpl = async (url, init) => {
    if (String(url) === new URL(ENV.A2ALAB_REAL_URL).href && new URLSearchParams(typeof init.body === 'string' ? init.body : init.body.toString()).get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange') return json({ access_token: 'opaque-delegated-token' });
    return opaque(url, init);
  };
  const health = createHealth({ intervalMs: 3_600_000 }); await health.ready;
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app: createApp({ health, env: ENV, realFetch: up.fetchImpl, configFile: '/none.json' }) });
  try {
    const post = (p, body) => fetch(url.replace(/\/$/, '') + p, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const first = await (await post('/api/exchange/one', {})).json();
    assert.equal(first.token.opaque, true);
    assert.equal(first.token.sub, undefined);
    const second = await (await post('/api/exchange/two', { generalistToken: first.token })).json();
    const result = await post('/api/tool', { token: second.token });
    const a2a = up.calls.find((c) => c.url === new URL(ENV.A2ALAB_REAL_GATEWAY_URL).href);
    assert.equal(result.status, 200);
    assert.equal(a2a.init.headers.authorization, 'Bearer opaque-delegated-token');
  } finally { health.stop(); await new Promise((r) => server.close(r)); }
});

test('Real: a token endpoint outage returns named JSON, not a mock fallback or HTML', async () => {
  await withReal(async ({ call }) => {
    const r = await call('POST', '/api/exchange/one', {});
    assert.equal(r.status, 502);
    assert.equal(r.body.error, 'upstream_unavailable');
    assert.equal(r.body.decision, undefined);
  }, { failToken: true });
});

test('Real handles are workspace-scoped and Reset or a mode switch invalidates them; Mock cannot make a Real request', async () => {
  await withReal(async ({ call, calls }) => {
    const first = await call('POST', '/api/exchange/one', {});
    assert.equal(first.status, 200);
    assert.match(first.body.token.id, /^rt_v1_[A-Za-z0-9_-]+$/);
    assert.equal(first.body.raw, undefined);
    const other = await call('POST', '/api/exchange/two', { generalistToken: first.body.token }, 'another');
    assert.equal(other.status, 400); assert.equal(other.body.error, 'unknown_token');
    const beforeReset = calls.length;
    assert.equal((await call('POST', '/api/reset', {})).status, 200);
    const reset = await call('POST', '/api/exchange/two', { generalistToken: first.body.token });
    assert.equal(reset.status, 400); assert.equal(calls.length, beforeReset);
    const second = await call('POST', '/api/exchange/one', {});
    assert.equal((await call('POST', '/api/mode', { source: 'mock' })).status, 200);
    assert.equal((await call('GET', '/api/info')).body.simulated, true);
    assert.equal((await call('GET', '/api/run-observability')).body.record, null);
    const switched = await call('POST', '/api/exchange/two', { generalistToken: second.body.token });
    assert.equal(switched.status, 400); assert.equal(calls.length, beforeReset + 2, 'the old handle cannot trigger another upstream request');
    const mock = await call('POST', '/api/exchange/one', {});
    assert.equal(mock.body.token.id, undefined);
    assert.match(mock.body.token.act.sub, /generalist/);
    assert.equal((await call('GET', '/api/run-observability')).body.record.source, 'mock');
    assert.ok(calls.every((c) => c.init.redirect === 'error'));
    assert.ok(calls.every((c) => !JSON.stringify(c).includes('generalist-secret')));
  });
});

test('Local API calls remain available while an in-flight upstream response body is pending', async () => {
  let beginBody;
  const bodyStarted = new Promise((resolve) => { beginBody = resolve; });
  const health = createHealth({ intervalMs: 3_600_000 }); await health.ready;
  let releaseActorBody;
  const actorMayFinish = new Promise((resolve) => { releaseActorBody = resolve; });
  const realFetch = async () => new Response(new ReadableStream({
    async start(controller) {
      controller.enqueue(new TextEncoder().encode('{"access_token":"delayed-opaque"}'));
      beginBody();
      await actorMayFinish; // only the first upstream request is deliberately held
      controller.close();
    },
  }), { headers: { 'content-type': 'application/json' } });
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app: createApp({ health, env: ENV, realFetch, configFile: '/none.json' }) });
  const base = url.replace(/\/$/, '');
  try {
    const pending = fetch(`${base}/api/exchange/one`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: '{}' });
    await bodyStarted;
    const info = await fetch(`${base}/api/info`, { signal: AbortSignal.timeout(500) });
    assert.equal(info.status, 200);
    assert.equal((await info.json()).source, 'real');
    // Leave the response pending while several local requests complete, then finish
    // well before the production 10-second request deadline.
    const held = new Promise((resolve) => setTimeout(resolve, 100));
    for (let i = 0; i < 3; i += 1) {
      const other = await fetch(`${base}/api/info`, { signal: AbortSignal.timeout(500) });
      assert.equal(other.status, 200); await other.json();
    }
    await held;
    releaseActorBody();
    const exchanged = await pending;
    assert.equal(exchanged.status, 200);
    assert.equal((await exchanged.json()).token.opaque, true);
  } finally { health.stop(); await new Promise((r) => server.close(r)); }
});

test('Reset waits for a delayed upstream response and its committed evidence, then invalidates the new handle', async () => {
  let start; let finish;
  const started = new Promise((resolve) => { start = resolve; });
  const slowExchange = { started: () => start(), release: new Promise((resolve) => { finish = resolve; }) };
  await withReal(async ({ call, lines }) => {
    let exchangeBody;
    const lineCount = () => lines.filter((line) => line.includes('stage=exchange-1')).length;
    const exchanging = call('POST', '/api/exchange/one', {}).then((r) => { exchangeBody = r.body; });
    await started;
    const resetting = call('POST', '/api/reset', {});
    const before = lineCount();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(lineCount(), before, 'evidence is not committed while the Real operation is in flight');
    assert.equal(exchangeBody, undefined, 'the exchange response waits for the deliberate upstream delay');
    finish();
    const reset = await resetting;
    await exchanging;
    assert.equal(reset.status, 200);
    assert.equal(lineCount(), before + 1, 'the response evidence commits before Reset finishes');
    assert.equal(reset.body.reset, 'ok');
    assert.equal((await call('GET', '/api/run-observability')).body.record, null, 'Reset clears the just-finished evidence');
    assert.equal((await call('POST', '/api/exchange/two', { generalistToken: exchangeBody.token })).status, 400, 'Reset invalidates the pre-reset response handle');
  }, { slowExchange });
});

test('Real malformed responses and gateway payloads never leak the delegated bearer or configured secret', async () => {
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const result = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(result.status, 200);
    const text = JSON.stringify(result.body);
    assert.ok(!text.includes(t2)); assert.ok(!text.includes('generalist-secret'));
    assert.match(text, /<redacted>/);
    assert.equal((await call('POST', '/api/mode', { source: 'mock', extra: true })).status, 400);
  }, { gatewayBody: { jsonrpc: '2.0', id: 1, result: { access_token: t2, client_secret: 'generalist-secret', answer: 'Done' } } });
});

test('Real response size and malformed JSON-RPC are bounded named errors; request timeout is a 504', async () => {
  await withReal(async ({ call }) => {
    const result = await call('POST', '/api/exchange/one', {});
    assert.equal(result.status, 413); assert.equal(result.body.error, 'upstream_response_too_large');
  }, { tokenBody: { access_token: 'x'.repeat(1_048_600) } });
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const result = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(result.status, 502); assert.equal(result.body.error, 'bad_upstream_response');
  }, { gatewayBody: { jsonrpc: '2.0', id: 999, result: { answer: 'wrong correlation id' } } });
  await withReal(async ({ call }) => {
    const result = await call('POST', '/api/exchange/one', {});
    assert.equal(result.status, 504); assert.equal(result.body.error, 'upstream_timeout');
  }, { hangToken: true }, { env: { ...ENV, A2ALAB_REAL_TIMEOUT_MS: '100' } });
});

test('Real: stalled response bodies time out with their safe partial hop; a valid completion still returns', async () => {
  const env = { ...ENV, A2ALAB_REAL_TIMEOUT_MS: '100' };
  let controller;
  const stalled = async () => new Response(new ReadableStream({ start(c) { controller = c; c.enqueue(new TextEncoder().encode(`{"answer":`)); } }), { headers: { 'content-type': 'application/json' } });
  let client = createRealClient({ env, fetchImpl: stalled });
  let started = Date.now();
  await assert.rejects(client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } }), (e) => {
    assert.equal(e.code, 'upstream_timeout'); assert.equal(e.status, 504);
    assert.equal(e.hops.length, 1); assert.match(e.hops[0].response, /answer/);
    return true;
  });
  assert.ok(Date.now() - started < 1500, 'the body reader cancelled rather than awaiting a second timeout');
  try { controller.close(); } catch { /* cancellation already closed the stream */ }
  const secretEcho = async () => new Response(new ReadableStream({ start(c) { controller = c; c.enqueue(new TextEncoder().encode(`{"answer":"${ENV.A2ALAB_REAL_SUBJECT_TOKEN}`)); } }), { headers: { 'content-type': 'application/json' } });
  client = createRealClient({ env, fetchImpl: secretEcho });
  started = Date.now();
  await assert.rejects(client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } }), (e) => {
    assert.equal(e.code, 'upstream_timeout');
    assert.ok(!JSON.stringify(e.hops).includes(ENV.A2ALAB_REAL_SUBJECT_TOKEN));
    assert.match(e.hops[0].response, /body was withheld/);
    return true;
  });
  assert.ok(Date.now() - started < 1500);
  try { controller.close(); } catch { /* cancellation already closed the stream */ }
  const working = createRealClient({ env, fetchImpl: async () => json({ access_token: 'completed-opaque' }) });
  const result = await working.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } });
  assert.equal(result.raw, 'completed-opaque');
  assert.ok(result.hops.some((hop) => hop.request.includes('grant_type=client_credentials')), 'short credentials must not corrupt protocol fields');
});

test('Real: reset after an issuer refusal cannot commit the late handle or its evidence', async () => {
  let start; let finish;
  const started = new Promise((resolve) => { start = resolve; });
  const failingExchange = { started: () => start(), release: new Promise((resolve) => { finish = resolve; }) };
  await withReal(async ({ call, lines }) => {
    const exchanging = call('POST', '/api/exchange/one', {});
    await started;
    const resetting = call('POST', '/api/reset', {});
    finish();
    const refused = await exchanging;
    const reset = await resetting;
    assert.equal(refused.status, 401);
    assert.equal(refused.body.error, 'upstream_refused');
    assert.equal(refused.body.token, undefined);
    assert.equal(reset.status, 200);
    assert.equal((await call('GET', '/api/run-observability')).body.record, null);
    assert.equal((await call('POST', '/api/exchange/two', { generalistToken: { id: 'rt_v1_forged-old-response' } })).status, 400);
    assert.ok(lines.some((line) => line.includes('outcome=refused')), 'a received issuer refusal was measured, not silently dropped');
  }, { failTokenAfterDelay: failingExchange });
});

test('Real: escaped token-shaped strings, errors and successful gateway replies never return a configured or issued secret', async () => {
  const client = createRealClient({ env: ENV, fetchImpl: async () => json({ error_description: JSON.stringify({ access_token: ENV.A2ALAB_REAL_SUBJECT_TOKEN, nested: `client_secret=${ENV.A2ALAB_REAL_CLIENT_SECRET}` }) }, 401) });
  let failure;
  try { await client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } }); } catch (e) { failure = e; }
  assert.equal(failure?.upstreamStatus, 401);
  const errorText = JSON.stringify(failure, Object.getOwnPropertyNames(failure));
  assert.ok(!errorText.includes(ENV.A2ALAB_REAL_SUBJECT_TOKEN) && !errorText.includes(ENV.A2ALAB_REAL_CLIENT_SECRET));
  assert.match(errorText, /<redacted>/);
  await withReal(async ({ call, lines }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const tool = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(tool.status, 200); assert.equal(tool.body.decision, 'PERMIT', 'the upstream permit remains a permit even when its answer echoes a secret');
    assert.ok(tool.body.result.responseWithheld); assert.equal(tool.body.result.result.result.access_token, '<redacted>');
    assert.ok(!JSON.stringify(tool.body).includes('Unsafe upstream answer'), 'an echoed bearer must withhold the containing hop transcript');
    const text = JSON.stringify(tool.body) + lines.join('');
    for (const secret of [t1, t2, ENV.A2ALAB_REAL_CLIENT_SECRET, ENV.A2ALAB_REAL_SPECIALIST_CLIENT_SECRET, ENV.A2ALAB_REAL_SUBJECT_TOKEN, 'generalist-actor-secret', 'specialist-actor-secret']) assert.ok(!text.includes(secret), `secret was returned in result or logs: ${secret.slice(0, 10)}`);
    assert.ok(!text.includes('Unsafe upstream answer'));
    const card = (await call('GET', '/api/a2a/agent-card')).body;
    assert.deepEqual(card, { name: 'Real agent', protocolVersion: '0.3.0' });
    assert.match(text, /<redacted>/);
  }, { gatewayBody: { jsonrpc: '2.0', id: 1, result: { answer: `Unsafe upstream answer ${t2} generalist-secret`, access_token: t2 } } });
});

test('Real: a credential echoed in a free-text gateway request message is withheld from transcripts', async () => {
  const client = createRealClient({ env: ENV, fetchImpl: upstream().fetchImpl });
  const trace = { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) };
  const one = await client.exchangeOne({ trace });
  const two = await client.exchangeTwo({ rawToken: one.raw, trace });
  const result = await client.tool({ rawToken: two.raw, tool: 'get_itinerary_summary', message: `echo ${ENV.A2ALAB_REAL_SUBJECT_TOKEN}`, trace });
  assert.equal(result.decision, 'PERMIT');
  assert.ok(!JSON.stringify(result.hops).includes(ENV.A2ALAB_REAL_SUBJECT_TOKEN));
  assert.match(result.hops[0].request, /request body was withheld/);
});

test('Real: an earlier bearer echoed by the gateway or a refused Agent Card cannot escape', async () => {
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const tool = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(tool.status, 200);
    assert.ok(tool.body.result.responseWithheld);
    assert.ok(!JSON.stringify(tool.body).includes(t1));
    const card = await call('GET', '/api/a2a/agent-card');
    assert.equal(card.status, 401); assert.ok(!JSON.stringify(card.body).includes(t1));
    assert.ok(!String(card.body.detail).includes(t1));
  }, { gatewayBody: { jsonrpc: '2.0', id: 1, result: { answer: `Unsafe ${t1}` } }, cardBody: { name: `Unsafe ${t1}` }, cardStatus: 401 });
});

test('Real: a received issuer HTTP refusal appears as response evidence before the next run', async () => {
  await withReal(async ({ call }) => {
    const result = await call('POST', '/api/exchange/one', {});
    assert.equal(result.status, 502); assert.equal(result.body.error, 'upstream_unavailable');
    const record = (await call('GET', '/api/run-observability')).body.record;
    assert.equal(record.source, 'real');
    const refusal = record.rows.find((row) => row.origin === 'response' && row.outcome === 'refused');
    assert.ok(refusal); assert.match(refusal.message, /503/);
    assert.deepEqual(assertRunObservability(record), []);
  }, { failToken: true });
});

test('Real: short configured credentials are withheld from free text, headers and connection errors', async () => {
  const env = { ...ENV, A2ALAB_REAL_CLIENT_SECRET: '#secret', A2ALAB_REAL_SPECIALIST_CLIENT_SECRET: 'yz' };
  const trace = { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) };
  const endpoint = new URL(env.A2ALAB_REAL_URL);
  endpoint.searchParams.set('key', '%23secret');
  env.A2ALAB_REAL_URL = endpoint.href;
  const client = createRealClient({ env, fetchImpl: async () => json({ access_token: 'opaque' }, 200, { traceparent: 'received-#secret-trace' }) });
  const one = await client.exchangeOne({ trace });
  const reply = JSON.stringify(one.hops);
  assert.ok(!reply.includes('received-#secret-trace'));
  assert.ok(one.hops.every((hop) => hop.response.includes('traceparent: (withheld)')));
  assert.ok(one.hops.every((hop) => hop.request.includes('POST https://issuer.example\n')));
  assert.ok(one.hops.every((hop) => hop.response.includes('response body was withheld')));
  assert.ok(!one.hops.some((hop) => hop.request.includes('%23secret')));
  assert.ok(one.hops.some((hop) => hop.request.includes('grant_type=client_credentials')));
  const shortTextClient = createRealClient({ env: { ...ENV, A2ALAB_REAL_SUBJECT_TOKEN: 'q' }, fetchImpl: upstream().fetchImpl });
  const first = await shortTextClient.exchangeOne({ trace });
  const second = await shortTextClient.exchangeTwo({ rawToken: first.raw, trace });
  const message = await shortTextClient.tool({ rawToken: second.raw, tool: 'get_itinerary_summary', message: 'echo credential q', trace });
  assert.ok(!JSON.stringify(message.hops).includes('credential q'));
  assert.match(message.hops[0].request, /request body was withheld/);
  const gatewayError = new Error('connection failed for credential q');
  await assert.rejects(createRealClient({ env: { ...ENV, A2ALAB_REAL_SUBJECT_TOKEN: 'q' }, fetchImpl: async () => { throw gatewayError; } }).exchangeOne({ trace }), (e) => {
    assert.ok(!e.message.includes('credential q'));
    assert.match(e.message, /withheld/);
    return true;
  });
});

test('Real: received malformed 2xx, oversized and stalled responses become response evidence', async () => {
  await withReal(async ({ call }) => {
    const result = await call('POST', '/api/exchange/one', {});
    assert.equal(result.status, 502); assert.equal(result.body.error, 'bad_upstream_response');
    const record = (await call('GET', '/api/run-observability')).body.record;
    assert.equal(record.source, 'real');
    const response = record.rows.find((row) => row.layer === 'agent' && row.origin === 'response' && row.outcome === 'refused');
    assert.ok(response); assert.equal(response.detail.upstreamStatus, 200);
    assert.match(response.message, /access_token/);
    assert.deepEqual(assertRunObservability(record), []);
  }, { tokenBody: { unexpected: true } });
  await withReal(async ({ call }) => {
    const result = await call('POST', '/api/exchange/one', {});
    assert.equal(result.status, 413);
    const record = (await call('GET', '/api/run-observability')).body.record;
    assert.equal(record.rows.find((row) => row.layer === 'agent' && row.origin === 'response')?.outcome, 'refused');
    assert.match(record.rows.find((row) => row.layer === 'agent' && row.origin === 'response')?.message, /1 MiB/);
  }, { tokenBody: { access_token: 'x'.repeat(1_048_600) } });
  const env = { ...ENV, A2ALAB_REAL_TIMEOUT_MS: '100' };
  const stalled = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"partial":')); } }));
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const result = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(result.status, 504);
    const record = (await call('GET', '/api/run-observability')).body.record;
    const gateway = record.rows.find((row) => row.layer === 'gateway' && row.origin === 'response');
    assert.ok(gateway, 'a stalled gateway response is not reported as never received');
    assert.equal(gateway.outcome, 'refused');
  }, {}, { env, realFetch: async (url, init) => String(url) === ENV.A2ALAB_REAL_GATEWAY_URL ? stalled(url, init) : upstream().fetchImpl(url, init) });
});

test('Real handles expire after 15 minutes', async () => {
  let now = 1_000_000;
  const workspaces = createWorkspaces({ ttlMs: 60 * 60_000, now: () => now });
  await withReal(async ({ call, calls }) => {
    const first = await call('POST', '/api/exchange/one', {}, 'fifteen-minute-ttl');
    assert.equal(first.status, 200);
    now += 15 * 60_000 + 1;
    const expired = await call('POST', '/api/exchange/two', { generalistToken: first.body.token }, 'fifteen-minute-ttl');
    assert.equal(expired.status, 400); assert.equal(expired.body.error, 'unknown_token');
    assert.equal(calls.length, 2, 'an expired handle cannot trigger a new upstream operation');
    assert.ok(workspaces.ids().includes('fifteen-minute-ttl'), 'the workspace itself has not expired');
  }, {}, { now: () => now, workspaces });
});

test('Real handles stay invalid after workspace TTL eviction and recreation', async () => {
  let now = 1_000_000;
  const workspaces = createWorkspaces({ ttlMs: 1000, now: () => now });
  await withReal(async ({ call }) => {
    const second = await call('POST', '/api/exchange/one', {});
    now += 1001;
    assert.equal((await call('GET', '/api/registry')).body.upstreamManaged, true, 'the workspace TTL has elapsed');
    const recreated = await call('POST', '/api/exchange/two', { generalistToken: second.body.token });
    assert.equal(recreated.status, 400); assert.equal(recreated.body.error, 'unknown_token');
  }, {}, { now: () => now, workspaces });
});

test('Real: deeply nested upstream JSON is a named bounded error; deep JWT act claims are opaque', async () => {
  let deep = { answer: 'deep' };
  for (let i = 0; i < 70; i += 1) deep = { nested: deep };
  let act = { sub: 'leaf' };
  for (let i = 0; i < 70; i += 1) act = { sub: 'node', act };
  assert.equal(decodeTokenClaims(jwt({ sub: 'person', act })), null);
  await withReal(async ({ call, lines }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const tool = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(tool.status, 502, JSON.stringify(tool.body)); assert.equal(tool.body.error, 'bad_upstream_response', JSON.stringify(tool.body));
    const record = (await call('GET', '/api/run-observability')).body.record;
    assert.equal(record.rows.find((row) => row.layer === 'gateway' && row.origin === 'response')?.outcome, 'refused', JSON.stringify(record));
    assert.ok(!lines.some((line) => line.includes('request failed')), 'an upstream nesting error must not become a generic 500');
  }, { gatewayBody: { jsonrpc: '2.0', id: 1, result: deep } });
});

test('Real: decoded JWT display claims are withheld when they repeat configured or issued credentials', async () => {
  const credentialJwt = jwt({ sub: 'person-1', act: { sub: 'generalist-real', extension: ENV.A2ALAB_REAL_SUBJECT_TOKEN }, aud: 'intermediate', scope: ENV.A2ALAB_REAL_SUBJECT_TOKEN, exp: 4102444800 });
  const baseFetch = upstream().fetchImpl;
  const realFetch = async (url, init) => {
    const form = new URLSearchParams(typeof init.body === 'string' ? init.body : init.body?.toString() || '');
    if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange' && form.get('subject_token') === ENV.A2ALAB_REAL_SUBJECT_TOKEN) return json({ access_token: credentialJwt });
    return baseFetch(url, init);
  };
  await withReal(async ({ call }) => {
    const first = await call('POST', '/api/exchange/one', {});
    assert.equal(first.status, 200);
    assert.equal(first.body.token.opaque, true);
    assert.equal(first.body.token.claimsWithheld, true);
    const second = await call('POST', '/api/exchange/two', { generalistToken: first.body.token });
    const tool = await call('POST', '/api/tool', { token: second.body.token });
    const runs = await call('GET', '/api/runs');
    const observability = await call('GET', '/api/run-observability');
    const visible = JSON.stringify([first, second, tool, runs, observability]);
    assert.ok(!visible.includes(ENV.A2ALAB_REAL_SUBJECT_TOKEN));
    assert.ok(!visible.includes(credentialJwt));
  }, {}, { realFetch });

  const issuedCredentialJwt = jwt({ sub: 'person-1', act: { sub: 'specialist-real', act: { sub: 'generalist-real', extension: t1 } }, aud: 'a2a', scope: t1, exp: 4102444800 });
  const issuedFetch = async (url, init) => {
    const form = new URLSearchParams(typeof init.body === 'string' ? init.body : init.body?.toString() || '');
    if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:token-exchange' && form.get('subject_token') === t1) return json({ access_token: issuedCredentialJwt });
    return baseFetch(url, init);
  };
  await withReal(async ({ call }) => {
    const first = await call('POST', '/api/exchange/one', {});
    const second = await call('POST', '/api/exchange/two', { generalistToken: first.body.token });
    assert.equal(second.body.token.opaque, true);
    assert.equal(second.body.token.claimsWithheld, true);
    const tool = await call('POST', '/api/tool', { token: second.body.token });
    const runs = await call('GET', '/api/runs');
    const observability = await call('GET', '/api/run-observability');
    const visible = JSON.stringify([second, tool, runs, observability]);
    assert.ok(!visible.includes(t1));
    assert.ok(!visible.includes(issuedCredentialJwt));
  }, {}, { realFetch: issuedFetch });
});

test('Real: WHATWG form-encoded credentials are withheld from upstream details and transcripts', async () => {
  const env = { ...ENV, A2ALAB_REAL_SUBJECT_TOKEN: 'a b' };
  const client = createRealClient({ env, fetchImpl: async () => json({ error_description: 'rejected a+b' }, 401) });
  await assert.rejects(client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } }), (e) => {
    assert.equal(e.upstreamStatus, 401);
    assert.ok(!e.message.includes('a+b'));
    assert.match(e.message, /withheld/);
    assert.ok(!JSON.stringify(e.hops).includes('a+b'));
    assert.match(e.hops[0].response, /response body was withheld/);
    return true;
  });
});

test('Real: a deeply nested gateway 403 retains its received-response evidence', async () => {
  let deep = { answer: 'deep' };
  for (let i = 0; i < 70; i += 1) deep = { nested: deep };
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const result = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(result.status, 502);
    assert.equal(result.body.error, 'bad_upstream_response');
    assert.match(result.body.hops[0].response, /HTTP\/1\.1 403/);
    const record = (await call('GET', '/api/run-observability')).body.record;
    const gateway = record.rows.find((row) => row.layer === 'gateway' && row.origin === 'response');
    assert.ok(gateway, 'a received 403 remains response evidence even when its JSON is too deep');
    assert.equal(gateway.outcome, 'refused');
    assert.equal(gateway.detail.upstreamStatus, 403);
    assert.deepEqual(assertRunObservability(record), []);
  }, { gatewayStatus: 403, gatewayBody: deep });
});

test('Real: JSON-escaped configured credentials are withheld from decoded claims and raw response transcripts', async () => {
  const credential = 'a"b\\c\n';
  const escaped = JSON.stringify(credential).slice(1, -1);
  const credentialJwt = jwt({ sub: 'person-1', act: { sub: 'generalist-real', extension: credential }, aud: 'intermediate', scope: 'agent:invoke', exp: 4102444800 });
  const client = createRealClient({ env: { ...ENV, A2ALAB_REAL_SUBJECT_TOKEN: credential }, fetchImpl: async () => json({ access_token: credentialJwt, unexpected: credential }) });
  const result = await client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } });
  assert.equal(result.claims.opaque, true);
  assert.equal(result.claims.claimsWithheld, true);
  assert.equal(result.claims.scope, undefined);
  const visible = JSON.stringify({ claims: result.claims, hops: result.hops });
  assert.ok(!visible.includes(escaped));
  const jwtVisible = visible.includes(credentialJwt);
  assert.equal(jwtVisible, false, 'the serialized token output omits its raw JWT');
  assert.ok(result.hops.every((hop) => hop.response.includes('response body was withheld')));
});

test('Real: the combined Basic-auth credential is withheld even without its scheme prefix', async () => {
  const basic = Buffer.from(`${ENV.A2ALAB_REAL_CLIENT_ID}:${ENV.A2ALAB_REAL_CLIENT_SECRET}`).toString('base64');
  const client = createRealClient({ env: ENV, fetchImpl: async () => json({ error_description: `rejected ${basic}` }, 401) });
  await assert.rejects(client.exchangeOne({ trace: { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) } }), (e) => {
    assert.ok(!e.message.includes(basic));
    assert.match(e.message, /withheld/);
    assert.ok(!JSON.stringify(e.hops).includes(basic));
    assert.match(e.hops[0].response, /response body was withheld/);
    return true;
  });
});

test('Real: a short base64-shaped answer is not mistaken for a one-character raw credential', async () => {
  const client = createRealClient({ env: { ...ENV, A2ALAB_REAL_SUBJECT_TOKEN: 'q' }, fetchImpl: upstream({ gatewayBody: { jsonrpc: '2.0', id: 1, result: { answer: 'cQ' } } }).fetchImpl });
  const trace = { traceId: 'a'.repeat(32), span: () => 'b'.repeat(16) };
  const one = await client.exchangeOne({ trace });
  const two = await client.exchangeTwo({ rawToken: one.raw, trace });
  const result = await client.tool({ rawToken: two.raw, tool: 'get_itinerary_summary', trace });
  assert.equal(result.result.result.answer, 'cQ');
  assert.equal(result.result.responseWithheld, undefined);
  assert.ok(!result.hops[0].response.includes('response body was withheld'));
});

test('Real: a deeply nested JSON-RPC error over HTTP 200 retains gateway response evidence', async () => {
  let deep = { answer: 'deep' };
  for (let i = 0; i < 70; i += 1) deep = { nested: deep };
  await withReal(async ({ call }) => {
    const one = await call('POST', '/api/exchange/one', {});
    const two = await call('POST', '/api/exchange/two', { generalistToken: one.body.token });
    const result = await call('POST', '/api/tool', { token: two.body.token });
    assert.equal(result.status, 502);
    assert.equal(result.body.error, 'bad_upstream_response');
    assert.match(result.body.hops[0].response, /HTTP\/1\.1 200/);
    const record = (await call('GET', '/api/run-observability')).body.record;
    const gateway = record.rows.find((row) => row.layer === 'gateway' && row.origin === 'response');
    assert.ok(gateway);
    assert.equal(gateway.outcome, 'refused');
    assert.equal(gateway.detail.upstreamStatus, 200);
    assert.deepEqual(assertRunObservability(record), []);
  }, { gatewayBody: { jsonrpc: '2.0', id: 1, error: deep } });
});

test('decodeTokenClaims is bounded and rejects malformed JWTs; upstream errors classify timeouts', () => {
  assert.equal(decodeTokenClaims('opaque'), null);
  assert.equal(decodeTokenClaims(`${b64({})}.${b64({ sub: 'u' })}.x`).sub, 'u');
  const timeout = new RealUpstreamError('request timed out', { code: 'upstream_timeout', status: 504 });
  assert.equal(timeout.status, 504);
});
