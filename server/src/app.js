// One Express app. /api = health, the Agent Card (UC2.7 protocol beat), the two RFC 8693
// exchanges, the gated specialist call, the registry board (UC2.6 flips), diagram, info and
// reset. Registry state is per workspace id (X-Workspace) so one visitor's Reset never touches
// another's. Loopback Host check and same-origin writes on everything. Serves web/dist when it
// exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { hostCheck, sameOriginWrites } from './safety.js';
import { createHealth } from './health.js';
import { cardFrom, loadCast, verticalFrom, VERTICALS } from './cast.js';
import { hostedFrom, modeFrom, realAvailableFrom } from './config.js';
import { buildStory } from './story.js';
import { DIAGRAM_NAMES, buildDiagram } from './diagramData.js';
import { A2A_AUDIENCE, A2AInputError, LIMITS, agentCard, actChainDepth, createRegistry, evaluateA2a, exchangeOne, exchangeTwo } from './a2a.js';
import { buildHops, newTrace } from './trace.js';
import { addEvent, buildRunRecord, currentRun, decisionLine, runIdFor, tokenKey } from './runObs.js';
import { mountShelfRoute } from './shelfLink.js';
import { createWorkspaces, workspaceFrom } from './workspaces.js';
import { createRealClient, RealUpstreamError, realTokenFacts, realOriginsFrom } from './real.js';
import { withRealNetwork } from './netguard.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.WEB_DIST || path.resolve(HERE, '../../web/dist');
const CONFIG = process.env.CUSTOMER_CONFIG || path.resolve(HERE, '../../customer.config.json');

const GENERALIST = 'generalist-agent';
const UPSTREAM_AUDIENCES = ['mcp-portfolio.internal'];

export function createApp({
  health = createHealth(), configFile = CONFIG, hosted = false,
  workspaces = createWorkspaces(), env = process.env, realFetch = globalThis.fetch,
  now = Date.now, log = (line) => process.stdout.write(`${line}\n`),
} = {}) {
  const isHosted = hosted || hostedFrom(env);
  let mode = isHosted ? 'mock' : modeFrom(env);
  const realAvailable = realAvailableFrom(env) && !isHosted;
  const realClient = realAvailable ? createRealClient({ env, fetchImpl: realFetch }) : null;
  const networkForReal = async (fn) => {
    if (mode !== 'real') throw new RealUpstreamError('Real is not selected; no upstream request was sent.', { code: 'mode_changed', status: 409 });
    realOriginsFrom(env); // validate before any request; each fetch enables only its own origin
    return withRealNetwork([], () => {
      if (mode !== 'real') throw new RealUpstreamError('The mode changed to Mock; this Real request was not sent.', { code: 'mode_changed', status: 409 });
      return fn();
    });
  };
  const real = realClient ? {
    // A failure still belongs to the ordered transaction: it is observed before Reset
    // or a mode switch can clear it. Completion is the only path allowed to mint a handle.
    exchangeOne: (p, complete) => networkForReal(async () => { try { return await complete(await realClient.exchangeOne(p)); } catch (e) { p.onError?.(e); throw e; } }),
    exchangeTwo: (p, complete) => networkForReal(async () => { try { return await complete(await realClient.exchangeTwo(p)); } catch (e) { p.onError?.(e); throw e; } }),
    tool: (p, complete) => networkForReal(async () => { try { return await complete(await realClient.tool(p)); } catch (e) { p.onError?.(e); throw e; } }),
    agentCard: (p) => networkForReal(() => realClient.agentCard(p)),
  } : null;
  const issuedTokens = new Map();
  const traces = new Map();
  const sweepTokens = () => {
    for (const [id, token] of issuedTokens) if (now() - token.at > 15 * 60_000) issuedTokens.delete(id);
  };
  const epoch = (ws) => {
    const state = workspaces.state(ws);
    if (!state.epoch) state.epoch = 1;
    return state.epoch;
  };
  const resetRun = (ws) => {
    const generation = epoch(ws) + 1;
    const runEpoch = (workspaces.state(ws).runEpoch || 0) + 1;
    workspaces.resetWorkspace(ws);
    const next = workspaces.state(ws); next.epoch = generation; next.runEpoch = runEpoch;
    traces.delete(ws);
    for (const [id, t] of issuedTokens) if (t.ws === ws) issuedTokens.delete(id);
  };
  const putToken = (ws, raw, claims) => {
    sweepTokens();
    const token = { ...claims, id: `rt_v1_${randomBytes(24).toString('base64url')}` };
    issuedTokens.set(token.id, { ws, epoch: epoch(ws), workspaceSerial: workspaces.state(ws).serial, raw, public: token, at: now(), traceId: traces.get(ws) });
    if (issuedTokens.size > 500) for (const [id, t] of issuedTokens) if (now() - t.at > 15 * 60_000 || issuedTokens.size > 400) issuedTokens.delete(id);
    return token;
  };
  const realTrace = (req, ws, parent, fresh = false) => {
    if (fresh || !traces.has(ws)) traces.set(ws, newTrace(req.headers.traceparent).traceId);
    if (traces.size > 500) traces.delete(traces.keys().next().value);
    const id = parent?.traceId || traces.get(ws);
    return /^[0-9a-f]{32}$/.test(id) ? newTrace(`00-${id}-${id.slice(0, 16)}-01`) : newTrace(req.headers.traceparent);
  };
  const getToken = (ws, input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.id !== 'string') throw new RealUpstreamError('Use the token handle returned by the previous Real exchange.', { code: 'token_required', status: 400 });
    const found = issuedTokens.get(input.id);
    if (!found || now() - found.at > 15 * 60_000 || found.ws !== ws || found.epoch !== epoch(ws) || found.workspaceSerial !== workspaces.state(ws).serial) throw new RealUpstreamError('That Real token handle is unknown or belongs to another workspace. Run exchange #1 again.', { code: 'unknown_token', status: 400 });
    return found;
  };
  const workspaceIds = () => new Set([...workspaces.ids(), ...issuedTokens.values()].map((v) => typeof v === 'string' ? v : v.ws));
  const realAgentCard = async (req, res) => {
    try { res.set('Cache-Control', 'no-store').json(mode === 'real' && real ? await real.agentCard({ trace: newTrace(req.headers.traceparent) }) : cardFor(req)); }
    catch (e) { throw e; }
  };
  const app = express();
  app.disable('x-powered-by');
  app.use(hostCheck);
  app.use(sameOriginWrites);
  app.use((_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });

  const api = express.Router();
  api.use(express.json({ limit: '8kb' }));
  api.use('/health', health.router);
  const castFor = (req) => loadCast(configFile, verticalFrom(req.query.vertical));
  // The registry is per workspace AND per vertical pack: each pack seeds its own specialists, and a flip in one never moves another.
  const registryFor = (ws, req) => {
    const v = workspaces.state(ws);
    const id = verticalFrom(req.query.vertical);
    v.registries = v.registries || {};
    const cast = castFor(req);
    v.registries[id] = v.registries[id] || createRegistry({ seeded: [cast.castSpecialist1, cast.castSpecialist2] });
    return v.registries[id];
  };
  const cardFor = (req) => { const cast = castFor(req); return agentCard({ host: `a2a.${cast.castHost}.example`, card: cardFrom(cast) }); };
  // customer.config.json is read on every request so editing it shows up on reload.
  api.get('/scenarios', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ...buildStory(castFor(req), { hosted }), verticals: Object.keys(VERTICALS), vertical: verticalFrom(req.query.vertical), hosted }); });
  api.get('/diagram', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(buildDiagram(castFor(req), DIAGRAM_NAMES.includes(req.query.name) ? req.query.name : DIAGRAM_NAMES[0])); });
  // What this build is, for the Real-or-mock modal and for verifying a deploy by content (not by a 200).
  api.get('/info', (_req, res) => { res.set('Cache-Control', 'no-store'); res.json({ mode, source: mode, simulated: mode === 'mock', hosted: isHosted, realAvailable }); });
  // Rule 19: the Mock/Real toggle. Exactly { source: "mock"|"real" }; 409 when Real is not configured.
  api.post('/mode', (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !['mock', 'real'].includes(body.source)) {
      return res.status(400).json({ error: 'bad_source', detail: 'body must be exactly { source: "mock" | "real" }' });
    }
    if (isHosted) return res.status(403).json({ error: 'hosted_mock', detail: 'Hosted builds keep Mock selected.' });
    if (body.source === 'real' && !realAvailable) {
      return res.status(409).json({ error: 'real_not_configured', detail: 'Real mode needs the documented A2ALAB_REAL_* configuration. Mock keeps working.' });
    }
    return withRealNetwork([], () => {
      if (body.source === 'real') {
        try { realOriginsFrom(env); } catch (e) { return res.status(409).json({ error: e.code || 'bad_real_configuration', detail: e.message }); }
      }
      if (body.source !== mode || (mode === 'mock' && issuedTokens.size)) {
        // A Real operation and its workspace response are one guarded transaction: the
        // toggle applies only after all earlier operations have finished recording.
        for (const id of workspaceIds()) resetRun(id);
        traces.clear(); mode = body.source;
      }
      return res.json({ source: mode, detail: `Running in ${mode} mode. Reloading data.` });
    });
  });

  // Rule 27: every locally computed protocol / decision event leaves a stdout line.
  // Mock-only scenarios also emit locally manufactured probes; those are not an upstream refusal.
  const observe = (ws, e) => {
    log(decisionLine(addEvent(workspaces.state(ws).events, { at: new Date().toISOString(), source: mode, ...e })));
  };
  const assertEpoch = (ws, expected) => {
    if (epoch(ws) !== expected) throw new RealUpstreamError('Reset or a mode switch invalidated this pending Real operation. Start again.', { code: 'workspace_reset', status: 409 });
  };
  const observeUpstreamRefusal = (ws, e, kind, traceId, parentToken = null, observed = false) => {
    if (observed || e.observed) return;
    if (!(e instanceof RealUpstreamError) || !e.hops?.length || e.upstreamStatus === undefined) return;
    const hop = e.hops[e.hops.length - 1];
    if (e.upstreamStatus === undefined) {
      const status = /^HTTP\/\d(?:\.\d)? (\d{3})$/m.exec(hop.response);
      if (status) e.upstreamStatus = Number(status[1]); // measured from the received response, not inferred from our error
    }
    if (e.upstreamStatus === undefined) return;
    observe(ws, {
      kind, layer: kind === 'tool' ? 'gateway' : 'agent', outcome: 'refused', code: e.code,
      traceId: hop.traceparent.split('-')[1] || traceId,
      sub: parentToken?.sub, parentKey: tokenKey(parentToken),
      message: e.message,
      detail: { upstreamStatus: e.upstreamStatus, error: e.code },
    });
    e.observed = true;
  };
  const recordSource = (events) => currentRun(events)[0]?.source || mode;

  const withWorkspace = (handler) => (req, res, next) => {
    const ws = workspaceFrom(req);
    if (!ws) return res.status(400).json({ error: 'bad_workspace' });
    res.set('Cache-Control', 'no-store');
    return Promise.resolve(handler(ws, req, res)).catch(next);
  };

  // UC2.7 protocol beat: the well-known Agent Card (mock). Public, no bearer - the card is the
  // discovery document; the TOOL call is what requires the bearer.
  api.get('/a2a/agent-card', (req, res, next) => { realAgentCard(req, res).catch(next); });

  // The registry board (UC2.6): per-workspace flips move the very next decision.
  api.get('/registry', withWorkspace((ws, req, res) => {
    res.json(mode === 'real'
      ? { specialists: [], generalist: GENERALIST, workspace: ws, upstreamManaged: true, message: 'The remote policy service owns registrations in Real mode; this local registry is not used.' }
      : { specialists: registryFor(ws, req).all(), generalist: GENERALIST, workspace: ws });
  }));
  api.post('/registry/set', withWorkspace((ws, req, res) => {
    if (mode === 'real') return res.status(409).json({ error: 'upstream_managed', detail: 'The remote policy service owns registrations in Real mode; the local registry is not used or changed.' });
    const body = req.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'bad_request' });
    if (typeof body.specialist !== 'string' || !body.specialist.trim()) return res.status(400).json({ error: 'name_required', detail: 'body.specialist must be non-empty text' });
    if (typeof body.registered !== 'boolean') return res.status(400).json({ error: 'bad_request', detail: 'body.registered must be a boolean' });
    const all = registryFor(ws, req).set(body.specialist.trim().slice(0, LIMITS.name), body.registered);
    workspaces.record(ws, { tool: 'registry-set', decision: 'FLIPPED', reason: `${body.specialist.trim()} -> ${body.registered ? 'registered' : 'revoked'}`, token: null });
    observe(ws, { kind: 'registry', layer: 'gateway', outcome: 'info', actor: body.specialist.trim(), code: body.registered ? 'registered' : 'revoked', message: `Agent Card registry: "${body.specialist.trim().slice(0, LIMITS.name)}" was ${body.registered ? 'registered' : 'revoked'}` });
    return res.json({ specialist: body.specialist.trim(), registered: body.registered, specialists: all, workspace: ws });
  }));

  // RFC 8693 exchange #1: user consents; the generalist acts for them.
  api.post('/exchange/one', withWorkspace(async (ws, req, res) => {
    const body = req.body || {};
    const user = typeof body.user === 'string' && body.user.trim() ? body.user.trim().slice(0, LIMITS.clientId) : 'demoUser';
    if (typeof body.user === 'string' && !body.user.trim()) return res.status(400).json({ error: 'user_required', detail: 'body.user must be non-empty text' });
    const generalist = typeof body.generalist === 'string' && body.generalist.trim() ? body.generalist.trim().slice(0, LIMITS.clientId) : GENERALIST;
    const scope = typeof body.scope === 'string' && body.scope.trim() ? body.scope.trim().slice(0, LIMITS.scope) : castFor(req).castScope;
    try {
      if (mode === 'real' && real) {
        const expectedEpoch = epoch(ws);
        const trace = realTrace(req, ws, null, true);
        return real.exchangeOne({ trace, onError: (e) => observeUpstreamRefusal(ws, e, 'exchange-1', trace.traceId) }, async (result) => {
          assertEpoch(ws, expectedEpoch);
          const token = putToken(ws, result.raw, result.claims); const facts = realTokenFacts(token);
          workspaces.record(ws, { tool: 'exchange-1', decision: 'MINTED', reason: 'The configured issuer completed exchange #1; the delegated bearer is held by the server.', token });
          observe(ws, { kind: 'exchange-1', layer: 'agent', outcome: 'allowed', actor: facts.act?.sub, sub: facts.sub, tokenKey: tokenKey(token), traceId: result.traceId, message: 'The configured token endpoint accepted RFC 8693 exchange #1 and returned a delegated bearer.', detail: facts });
          return res.json({ token, hops: result.hops, traceId: result.traceId, workspace: ws });
        });
      }
      const token = exchangeOne({ userSub: user, generalistClientId: generalist, scope, now: () => Date.now() });
      workspaces.record(ws, { tool: 'exchange-1', decision: 'MINTED', reason: `act={${token.act.sub}} for ${token.sub}`, token: null });
      observe(ws, { kind: 'exchange-1', layer: 'agent', outcome: 'allowed', actor: token.act.sub, sub: token.sub, code: null, tokenKey: tokenKey(token), message: `RFC 8693 exchange #1 minted a token for ${token.sub} with act={${token.act.sub}}`, detail: { sub: token.sub, act: token.act, aud: token.aud, scope: token.scope } });
      return res.json({ token, workspace: ws });
    } catch (e) {
      observeUpstreamRefusal(ws, e, 'exchange-1', traces.get(ws));
      if (e instanceof A2AInputError) {
        observe(ws, { kind: 'exchange-1', layer: 'agent', outcome: 'refused', actor: generalist, sub: user, code: e.code, message: `RFC 8693 exchange #1 refused: ${e.code}` });
        return res.status(400).json({ error: e.code, detail: e.message });
      }
      throw e;
    }
  }));

  // RFC 8693 exchange #2: the specialist acts via the generalist. Scope narrows to at most
  // what the generalist holds; the nested act chain is built here.
  api.post('/exchange/two', withWorkspace(async (ws, req, res) => {
    const body = req.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'bad_request' });
    if (body.generalistToken == null) return res.status(400).json({ error: 'token_required', detail: 'body.generalistToken (the exchange-#1 token) is required' });
    if (mode === 'mock' && typeof body.generalistToken?.id === 'string' && body.generalistToken.id.startsWith('rt_v1_')) return res.status(400).json({ error: 'real_token_handle', detail: 'A Real token handle cannot be used as a Mock token. Begin exchange #1 again in Mock.' });
    const specialist = typeof body.specialist === 'string' && body.specialist.trim() ? body.specialist.trim().slice(0, LIMITS.clientId) : castFor(req).castSpecialist1;
    const scope = typeof body.scope === 'string' && body.scope.trim() ? body.scope.trim().slice(0, LIMITS.scope) : castFor(req).castScope;
    try {
      if (mode === 'real' && real) {
        const expectedEpoch = epoch(ws);
        const parent = getToken(ws, body.generalistToken);
        const trace = realTrace(req, ws, parent);
        try {
          return await real.exchangeTwo({ rawToken: parent.raw, scope, trace, onError: (e) => observeUpstreamRefusal(ws, e, 'exchange-2', trace.traceId, body.generalistToken) }, async (result) => {
            assertEpoch(ws, expectedEpoch);
            const token = putToken(ws, result.raw, result.claims); const facts = realTokenFacts(token);
          workspaces.record(ws, { tool: 'exchange-2', decision: 'MINTED', reason: 'The configured issuer completed exchange #2; the nested bearer is held by the server.', token });
            observe(ws, { kind: 'exchange-2', layer: 'agent', outcome: 'allowed', actor: facts.act?.sub, sub: facts.sub, tokenKey: tokenKey(token), parentKey: tokenKey(body.generalistToken), traceId: result.traceId, message: 'The configured token endpoint accepted RFC 8693 exchange #2 and returned the specialist delegated bearer.', detail: facts });
            return res.json({ token, hops: result.hops, traceId: result.traceId, workspace: ws });
          });
        } catch (e) {
          observeUpstreamRefusal(ws, e, 'exchange-2', trace.traceId, body.generalistToken);
          throw e;
        }
      }
      const token = exchangeTwo({ generalistToken: body.generalistToken, specialistClientId: specialist, scope, now: () => Date.now() });
      workspaces.record(ws, { tool: 'exchange-2', decision: 'MINTED', reason: `nested act {${token.act.sub} -> ${token.act.act.sub}} for ${token.sub}, scope [ ${token.scope} ]`, token: null });
      observe(ws, { kind: 'exchange-2', layer: 'agent', outcome: 'allowed', actor: token.act.sub, sub: token.sub, code: null, tokenKey: tokenKey(token), parentKey: tokenKey(body.generalistToken), message: `RFC 8693 exchange #2 minted the nested chain act={${token.act.sub} -> ${token.act.act.sub}} for ${token.sub}; scope narrowed to [ ${token.scope} ]`, detail: { sub: token.sub, act: token.act, aud: token.aud, scope: token.scope } });
      return res.json({ token, workspace: ws });
    } catch (e) {
      if (e instanceof A2AInputError) {
        observe(ws, { kind: 'exchange-2', layer: 'agent', outcome: 'refused', actor: specialist, sub: body.generalistToken?.sub, parentKey: tokenKey(body.generalistToken), code: e.code, message: `RFC 8693 exchange #2 refused: ${e.code}` });
        return res.status(400).json({ error: e.code, detail: e.message });
      }
      throw e;
    }
  }));

  // The gated specialist call: the nested-act token in, decision out. Without a bearer at all:
  // a real 401 before anything else (UC2.7). With one: the registry + chain decide (UC2/2.6).
  api.post('/tool', withWorkspace(async (ws, req, res) => {
    const body = req.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'bad_request' });
    if (mode === 'mock' && typeof body.token?.id === 'string' && body.token.id.startsWith('rt_v1_')) return res.status(400).json({ error: 'real_token_handle', detail: 'A Real token handle cannot be used as a Mock token. Run the Mock exchanges first.' });
    // Only Mock manufactures the UC2.7 no-bearer gateway probe. Without a Real handle
    // no upstream call happened, so it must not become Real response evidence.
    if (mode === 'real' && body.token == null) return res.status(400).json({ error: 'token_required', detail: 'Complete the two Real exchanges before calling the configured A2A gateway.' });
    if (body.token == null) {
      // UC2.7: no bearer -> 401 with the WWW-Authenticate shape, the real protocol behavior.
      const trace401 = newTrace(req.headers.traceparent);
      observe(ws, { kind: 'tool', layer: 'gateway', outcome: 'refused', actor: null, code: 'missing_bearer', traceId: trace401.traceId, message: 'HTTP 401 missing_bearer: no bearer token, so the A2A gateway refused before any policy ran', detail: { status: 401, code: 'missing_bearer', traceId: trace401.traceId } });
      return res.status(401)
        .set('WWW-Authenticate', `Bearer realm="${A2A_AUDIENCE}", error="invalid_request", error_description="Missing bearer token"`)
        .json({ decision: 'DENY', stage: 'protocol', code: 'missing_bearer', reason: 'No bearer token: the A2A gateway answers 401 before anything else.', hops: buildHops({ trace: trace401, cast: castFor(req), stage: 'protocol', code: 'missing_bearer', reason: 'no bearer', tool: typeof body.tool === 'string' && body.tool ? body.tool.slice(0, LIMITS.name) : castFor(req).castTool, token: null, registry: [] }) });
    }
    const tool = typeof body.tool === 'string' && body.tool ? body.tool.slice(0, LIMITS.name) : castFor(req).castTool;
    if (mode === 'real' && real) {
      const expectedEpoch = epoch(ws);
      const received = getToken(ws, body.token); const facts = realTokenFacts(received.public);
      const trace = realTrace(req, ws, received);
      try {
        return await real.tool({ rawToken: received.raw, tool, message: typeof body.message === 'string' ? body.message : undefined, trace, onError: (e) => observeUpstreamRefusal(ws, e, 'tool', trace.traceId, body.token) }, async (result) => {
          assertEpoch(ws, expectedEpoch);
          const who = { actor: facts.act?.sub, sub: facts.sub, tokenKey: tokenKey(body.token), traceId: result.traceId };
        observe(ws, { kind: 'tool', layer: 'gateway', outcome: result.decision === 'PERMIT' ? 'allowed' : 'refused', ...who, code: result.code, message: result.reason, detail: { ...facts, decision: result.decision, code: result.code, tool, traceId: result.traceId } });
        workspaces.record(ws, { tool, decision: result.decision, reason: result.reason, token: received.public, blocked: result.code });
        result.hops.forEach((h, i) => { h.n = i + 1; });
        res.set('traceparent', result.hops[0].traceparent);
          return res.status(result.decision === 'PERMIT' ? 200 : 403).json({ ...result, tool, user: facts.sub, act: facts.act, scope: facts.scope, chainDepth: facts.chainDepth, workspace: ws });
        });
      } catch (e) {
        observeUpstreamRefusal(ws, e, 'tool', trace.traceId, body.token);
        throw e;
      }
    }
    const reg = registryFor(ws, req);

    const verdict = evaluateA2a({ token: body.token, registeredSpecialists: reg.all(), requiredScope: castFor(req).castScope, now: () => Date.now(), upstreamAudiences: UPSTREAM_AUDIENCES });
    workspaces.record(ws, { tool, decision: verdict.decision, reason: verdict.reason, token: body.token, blocked: verdict.code });
    const trace = newTrace(req.headers.traceparent);
    const permit = verdict.decision === 'PERMIT';
    const specialist = String(body.token.act?.sub ?? '').slice(0, LIMITS.clientId);
    const who = { actor: specialist, sub: body.token.sub, traceId: trace.traceId, tokenKey: tokenKey(body.token) };
    who.runId = runIdFor(workspaces.state(ws).events, { kind: 'tool', ...who }); // the run this call belongs to, for every event it leaves
    // The registry is consulted only when the chain checks before it passed (see evaluateA2a).
    if (!['invalid_token', 'missing_sub', 'token_expired', 'chain_not_nested'].includes(verdict.code)) {
      const found = verdict.code !== 'unregistered_specialist';
      observe(ws, { kind: 'registry', layer: 'gateway', outcome: 'info', ...who, code: found ? 'registered' : 'not_registered', message: `Agent Card registry lookup: "${specialist}" is ${found ? 'registered' : 'not registered'}` });
    }
    observe(ws, { kind: 'tool', layer: 'gateway', outcome: permit ? 'allowed' : 'refused', ...who, code: verdict.code, message: `${verdict.decision}${verdict.code ? ` ${verdict.code}` : ''}: ${verdict.reason}`, detail: { decision: verdict.decision, code: verdict.code, tool, chainDepth: actChainDepth(body.token.act), traceId: trace.traceId } });
    const hops = buildHops({ trace, cast: castFor(req), stage: verdict.decision === 'PERMIT' ? 'policy-permit' : 'policy-deny', code: verdict.code, reason: verdict.reason, tool, token: body.token, registry: reg.all() });
    res.set('traceparent', hops[0].traceparent);
    return res.status(verdict.decision === 'PERMIT' ? 200 : 403).json({
      decision: verdict.decision, stage: 'policy', code: verdict.code, reason: verdict.reason,
      tool, user: body.token.sub, act: body.token.act, scope: body.token.scope,
      chainDepth: actChainDepth(body.token.act), registered: reg.all(),
      workspace: ws, traceId: trace.traceId, hops,
    });
  }));

  // Rule 27: Mock rows are computed here; Real rows are received upstream responses, never claimed as log reads.
  api.get('/run-observability', withWorkspace(async (ws, _req, res) => {
    try {
      const v = workspaces.state(ws);
      const record = await buildRunRecord({ events: v.events, source: recordSource(v.events) });
      return res.json(record ? { record } : { record: null, message: 'No run yet in this workspace: run the demo.' });
    } catch (e) {
      console.error(`[a2a-lab] run-observability failed: ${String(e?.code || e?.name || 'Error').slice(0, 40)}: ${String(e?.message).replace(/[\r\n]+/g, ' ').slice(0, 200)}`);
      return res.status(500).json({ error: 'internal_error', message: 'The run observability record could not be built.' });
    }
  }));
  api.get('/runs', withWorkspace((ws, _req, res) => res.json(workspaces.runs(ws))));
  // Reset clears this workspace's registry flips and runs.
  api.post('/reset', withWorkspace((ws, _req, res) => withRealNetwork([], () => {
    resetRun(ws);
    return res.json({ reset: 'ok', workspace: ws });
  })));
  // Shelf button: the launcher URL from env SHELF_URL. Registered BEFORE the 404 catch-all and outside any web-build check.
  mountShelfRoute(api);
  api.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  app.use('/api', api);
  // Errors become short JSON. Express's default handler would send an HTML stack trace with absolute file paths.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = Number(err?.status || err?.statusCode);
    if (status === 413) return res.status(413).json({ error: err instanceof RealUpstreamError ? err.code : 'payload_too_large', detail: err instanceof RealUpstreamError ? err.message : undefined });
    if (err instanceof RealUpstreamError) return res.status(err.status).json({ error: err.code, detail: err.message, ...(err.hops ? { hops: err.hops } : {}) });
    if (status >= 400 && status < 500) return res.status(status).json({ error: 'bad_request' });
    console.error(`[a2a-lab] request failed: ${String(err?.name || 'Error')} ${String(err?.message).replace(/[\r\n]+/g, ' ').slice(0, 200)}`);
    return res.status(500).json({ error: 'internal_error' });
  });

  // The protocol-faithful well-known path (UC2.7): also mounted outside /api.
  app.get('/a2a/agent-card', (req, res, next) => { realAgentCard(req, res).catch(next); });

  if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
    app.use(express.static(WEB_DIST));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
  }
  return app;
}

export function startHttpServer({ port, host, app = createApp() } = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => resolve({ server, url: `http://${host}:${server.address().port}/` }));
    server.once('error', reject);
  });
}
