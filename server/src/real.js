// Real A2A: configured client credentials, two RFC 8693 exchanges and a remote
// message/send call. Bearer values stay in the lab server; the browser gets handles.
import { newTrace, formatTraceparent } from './trace.js';
import { actChainDepth } from './a2a.js';
import { withRealRequest } from './netguard.js';

const TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';
const ACCESS_TOKEN = 'urn:ietf:params:oauth:token-type:access_token';
const MAX_JSON_DEPTH = 64;
const TOKEN_TTL_MS = 15 * 60_000;
const jsonDepthBounded = (root) => {
  const stack = [{ value: root, depth: 0 }];
  while (stack.length) {
    const { value, depth } = stack.pop();
    if (value === null || typeof value !== 'object') continue;
    if (depth >= MAX_JSON_DEPTH) return false;
    for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
  }
  return true;
};
export const REAL_ENV_NAMES = [
  'A2ALAB_REAL_URL', 'A2ALAB_REAL_CLIENT_ID', 'A2ALAB_REAL_CLIENT_SECRET',
  'A2ALAB_REAL_SPECIALIST_CLIENT_ID', 'A2ALAB_REAL_SPECIALIST_CLIENT_SECRET',
  'A2ALAB_REAL_SUBJECT_TOKEN', 'A2ALAB_REAL_GENERALIST_AUDIENCE',
  'A2ALAB_REAL_SPECIALIST_AUDIENCE', 'A2ALAB_REAL_GATEWAY_URL',
];

export class RealUpstreamError extends Error {
  constructor(message, { code = 'upstream_error', status = 502, hops = null } = {}) {
    super(String(message || 'The upstream request failed.').replace(/[\r\n]+/g, ' ').slice(0, 400));
    this.code = code; this.status = status; this.hops = hops;
  }
}

// Display/correlation only: signature verification is the issuer/gateway's job.
export function decodeTokenClaims(raw) {
  if (typeof raw !== 'string' || raw.length > 65536) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (claims && typeof claims === 'object' && !Array.isArray(claims) && jsonDepthBounded(claims)) {
      // Display only the identity fields the lab consumes. Unrelated nested extension
      // claims are neither needed nor safe to stringify recursively in correlation keys.
      return { sub: claims.sub, act: claims.act, scope: claims.scope, aud: claims.aud, exp: claims.exp, iat: claims.iat };
    }
    return null;
  } catch { return null; }
}
export const realTokenFacts = (token) => ({ sub: token?.sub, act: token?.act, scope: token?.scope, aud: token?.aud, chainDepth: actChainDepth(token?.act) });

const urlFor = (value, name) => {
  let url;
  try {
    url = new URL(value);
    // Do not include the unvalidated URL in a configuration error: query parameters can
    // themselves hold a credential. Endpoint paths/query are configuration, not evidence.
    const printable = url.href.slice(0, 2048);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '::1'].includes(url.hostname))) {
      throw new RealUpstreamError(`${name} must use https.`, { code: 'bad_real_configuration', status: 409 });
    }
    if (url.username || url.password || url.hash) throw new RealUpstreamError(`${name} must not contain credentials or a fragment.`, { code: 'bad_real_configuration', status: 409 });
    if (url.href !== printable) throw new RealUpstreamError(`${name} is too long.`, { code: 'bad_real_configuration', status: 409 });
    return url;
  } catch (e) {
    if (e instanceof RealUpstreamError) throw e;
    throw new RealUpstreamError(`${name} must be an https URL (loopback http is allowed for tests).`, { code: 'bad_real_configuration', status: 409 });
  }
};
export function realConfigFrom(env = process.env) {
  const missing = REAL_ENV_NAMES.filter((k) => !env[k]);
  if (missing.length) throw new RealUpstreamError(`Real mode is not configured: set ${missing.join(', ')}.`, { code: 'real_not_configured', status: 409 });
  return {
    tokenUrl: urlFor(env.A2ALAB_REAL_URL, 'A2ALAB_REAL_URL').href,
    gatewayUrl: urlFor(env.A2ALAB_REAL_GATEWAY_URL, 'A2ALAB_REAL_GATEWAY_URL').href,
    cardUrl: env.A2ALAB_REAL_AGENT_CARD_URL ? urlFor(env.A2ALAB_REAL_AGENT_CARD_URL, 'A2ALAB_REAL_AGENT_CARD_URL').href : null,
    generalistId: env.A2ALAB_REAL_CLIENT_ID, generalistSecret: env.A2ALAB_REAL_CLIENT_SECRET,
    specialistId: env.A2ALAB_REAL_SPECIALIST_CLIENT_ID, specialistSecret: env.A2ALAB_REAL_SPECIALIST_CLIENT_SECRET,
    subjectToken: env.A2ALAB_REAL_SUBJECT_TOKEN,
    generalistAudience: env.A2ALAB_REAL_GENERALIST_AUDIENCE,
    generalistScope: env.A2ALAB_REAL_GENERALIST_SCOPE || 'agent:invoke',
    specialistAudience: env.A2ALAB_REAL_SPECIALIST_AUDIENCE,
    specialistActorAudience: env.A2ALAB_REAL_SPECIALIST_ACTOR_AUDIENCE || env.A2ALAB_REAL_GENERALIST_AUDIENCE,
    specialistActorScope: env.A2ALAB_REAL_SPECIALIST_ACTOR_SCOPE || env.A2ALAB_REAL_GENERALIST_SCOPE || 'agent:invoke',
    intermediateSubjectType: env.A2ALAB_REAL_EXCHANGE_TWO_SUBJECT_TOKEN_TYPE || ACCESS_TOKEN,
    authMethod: env.A2ALAB_REAL_AUTH_METHOD === 'client_secret_post' ? 'client_secret_post' : 'client_secret_basic',
    timeoutMs: Math.max(100, Math.min(30000, Number(env.A2ALAB_REAL_TIMEOUT_MS) || 10000)),
  };
}
export const realOriginsFrom = (env = process.env) => {
  const cfg = realConfigFrom(env);
  return [...new Set([cfg.tokenUrl, cfg.gatewayUrl, cfg.cardUrl].filter(Boolean).map((u) => new URL(u).origin))];
};

const encodedCredential = (value) => {
  const raw = String(value);
  const forms = [
    { text: raw }, { text: JSON.stringify(raw).slice(1, -1) },
    { text: encodeURIComponent(raw) }, { text: new URLSearchParams({ credential: raw }).toString().slice('credential='.length) },
    { text: Buffer.from(raw).toString('base64url'), encoded: true },
    { text: Buffer.from(raw).toString('base64'), encoded: true },
  ];
  return forms.filter(({ text, encoded }) => text && (!encoded || Buffer.from(text, 'base64').toString('utf8') === raw));
};
const matchesCredentialPattern = (text, { text: part, encoded }) => {
  // Base encodings of very short credentials are ordinary words (q -> cQ). Match
  // complete base64 tokens rather than arbitrary substrings; raw/escaped forms retain
  // substring matching so a one-character configured secret is never exposed.
  if (!encoded) return text.includes(part);
  if (part.length < 8) return false;
  const trimmed = part.replace(/=+$/, '');
  const pattern = `${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
  return new RegExp(`(^|[^A-Za-z0-9_+\\/-])(?:${pattern})(?=$|[^A-Za-z0-9_+\\/-])`).test(text);
};
const matchesCredential = (text, values) => values.flatMap(encodedCredential).some((part) => matchesCredentialPattern(text, part));
const matchesCredentialValues = (text, values) => values.some((value) => matchesCredential(text, [value]));

function stampResponseEvidence(error, response, hop) {
  if (!(error instanceof RealUpstreamError)) throw error;
  // A status line is already evidence of an upstream response, even if its
  // headers/body are malformed, too large, or never finish arriving.
  if (!error.upstreamStatus) error.upstreamStatus = response.status;
  if (!error.hops?.length) error.hops = [hop];
  return error;
}

export function createRealClient({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const issuedBearerValues = new Map(); // bounded like the server's handle map; exact values never exposed
  const activeBearers = () => {
    for (const [value, at] of issuedBearerValues) if (Date.now() - at > TOKEN_TTL_MS) issuedBearerValues.delete(value);
    return issuedBearerValues.keys();
  };
  const rememberBearer = (raw) => {
    if (!issuedBearerValues.has(raw)) issuedBearerValues.set(raw, Date.now());
    if (issuedBearerValues.size > 500) for (const [value] of issuedBearerValues) if (Date.now() - issuedBearerValues.get(value) > TOKEN_TTL_MS || issuedBearerValues.size > 400) issuedBearerValues.delete(value);
  };
  const credentialValues = (additional = []) => {
    const c = realConfigFrom(env);
    return [...new Set([c.generalistSecret, c.specialistSecret, c.subjectToken,
      Buffer.from(`${c.generalistId}:${c.generalistSecret}`).toString('base64'),
      Buffer.from(`${c.specialistId}:${c.specialistSecret}`).toString('base64'),
      ...activeBearers(), ...additional].filter(Boolean))];
  };
  const containsKnownCredential = (value, additional = []) => matchesCredential(String(value), credentialValues(additional));
  const tokenPublicView = (raw) => {
    const claims = decodeTokenClaims(raw);
    if (!claims) return { opaque: true };
    // JWT claims are upstream-controlled free text too. If any display field repeats a
    // configured or issued credential, withhold the whole projection instead of presenting
    // partially redacted identity claims as authoritative.
    return containsKnownCredential(JSON.stringify(claims), [raw]) ? { opaque: true, claimsWithheld: true } : claims;
  };
  const secrets = credentialValues;
  // Only mask fields that are credential containers. Blindly replacing every occurrence
  // of a short synthetic token corrupts protocol words and can redact a placeholder itself.
  const redact = (text) => String(text)
    .replace(/(access_token|subject_token|actor_token|client_secret|refresh_token|id_token)("\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1$2"<redacted>"')
    .replace(/(access_token|subject_token|actor_token|client_secret|refresh_token|id_token)(=|%3D)([^&\s]+)/gi, '$1$2<redacted>')
    .replace(/(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]+/g, '$1 <redacted>')
    .slice(0, 1_048_576);
  const redactJson = (value, issued = [], hops = []) => {
    let leaked = false;
    if (!jsonDepthBounded(value)) throw new RealUpstreamError('The upstream JSON exceeded the supported nesting depth.', { code: 'bad_upstream_response', status: 502, hops });
    const known = secrets(issued);
    const walk = (v, key) => {
      if (/^(access_token|subject_token|actor_token|client_secret|refresh_token|id_token)$/i.test(key)) return '<redacted>';
      if (v === null || typeof v !== 'object') {
        // An opaque value with no surrounding security context is not labelled a secret.
        if (typeof v !== 'string' || !v.trim()) return v;
        if (matchesCredentialValues(v, known)) { leaked = true; return null; }
        return v.length > 1_048_576 ? v.slice(0, 1_048_576) : v;
      }
      if (Array.isArray(v)) return v.map((item) => walk(item, ''));
      return Object.fromEntries(Object.entries(v).slice(0, 1000).map(([k, item]) => [k, walk(item, k)]));
    };
    const clean = walk(value, '');
    if (leaked) return { responseWithheld: 'The upstream response included a credential in an unsupported field; that value was withheld.', result: clean };
    return clean;
  };
  const safeDetail = (value, issued = []) => {
    const text = redact(String(value)).slice(0, 400);
    const known = secrets(issued);
    return matchesCredentialValues(text, known) ? 'The upstream message was withheld because it repeated a credential outside a recognized token field.' : text;
  };
  const redactTextHop = (hop, additional = []) => {
    const known = secrets(additional);
    if (!matchesCredentialValues(hop.request, known) && !matchesCredentialValues(hop.response, known)) return hop;
    // A credential in a structured field is already masked. In free text there is no
    // safe boundary, so withhold the whole body rather than splice or partially expose it.
    const request = matchesCredentialValues(hop.request, known)
      ? `${hop.request.split('\n\n', 1)[0].replace(/^traceparent:.*$/m, 'traceparent: (withheld)')}\n\nThe upstream request body was withheld because it repeated a credential outside a recognized token field.`
      : hop.request;
    const response = matchesCredentialValues(hop.response, known)
      ? `${hop.response.split('\n\n', 1)[0].replace(/^traceparent:.*$/m, 'traceparent: (withheld)')}\n\nThe upstream response body was withheld because it repeated a credential outside a recognized token field.`
      : hop.response;
    return { ...hop, request, response };
  };
  async function call({ cfg, kind, requestBody, displayBody = requestBody, trace, auth, bearer, contentType = 'application/json', method = 'POST' }) {
    const url = kind === 'Agent Card' ? cfg.cardUrl : kind === 'A2A gateway' ? cfg.gatewayUrl : cfg.tokenUrl;
    const traceparent = formatTraceparent(trace.traceId, trace.span());
    const headers = { accept: 'application/json', traceparent, ...(method === 'POST' ? { 'content-type': contentType } : {}) };
    if (auth) headers.authorization = auth;
    const preview = `Authorization: ${auth ? (auth.startsWith('Basic ') ? 'Basic <redacted>' : 'Bearer <redacted>') : '(none)'}`;
    let response;
    const deadline = Date.now() + cfg.timeoutMs;
    const issued = bearer ? [bearer] : [];
    const hopFor = (body, additionalSecrets = []) => ({
      n: 0, from: kind === 'A2A gateway' ? 'specialist' : 'agent', to: 'upstream', label: kind, traceparent,
      request: `${method} ${new URL(url).origin}\ntraceparent: ${traceparent}\n${preview}${method === 'POST' ? `\ncontent-type: ${contentType}` : ''}\n\n${redact(typeof displayBody === 'string' ? displayBody : String(displayBody), [...issued, ...additionalSecrets])}`,
      response: `HTTP/1.1 ${response.status}\ntraceparent: ${redact(response.headers.get('traceparent') || '(not returned)')}\n\n${redact(body, [...issued, ...additionalSecrets])}`,
    });
    try {
      response = await withRealRequest(new URL(url).origin, () => fetchImpl(url, { method, headers, body: requestBody, redirect: 'error', signal: AbortSignal.timeout(cfg.timeoutMs) }));
    } catch (e) {
      const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      throw new RealUpstreamError(timeout ? `The ${kind} request timed out.` : `The ${kind} endpoint is unreachable: ${safeDetail(e?.message || 'connection failed', issued)}`, { code: timeout ? 'upstream_timeout' : 'upstream_unavailable', status: timeout ? 504 : 502 });
    }
    let text;
    let bodyTimedOut = false;
    let partialText = '';
    try {
      // Abort the body stream as soon as it exceeds the cap: response.text() would buffer it all first.
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > 1_048_576) {
        await response.body?.cancel();
        throw stampResponseEvidence(new RealUpstreamError(`The ${kind} response exceeded 1 MiB.`, { code: 'upstream_response_too_large', status: 413 }), response, []);
      }
      if (!response.body) text = '';
      else {
        const reader = response.body.getReader(); let size = 0;
        const decoder = new TextDecoder();
        const timer = setTimeout(() => {
          bodyTimedOut = true;
          reader.cancel().catch(() => {});
        }, Math.max(1, deadline - Date.now()));
        try {
          while (true) {
            const { done, value } = await reader.read();

            // reader.cancel() can resolve as done:true rather than throw. Check the
            // deadline before every parse so a truncated response is never accepted.
            if (bodyTimedOut || Date.now() >= deadline) {
              throw stampResponseEvidence(new RealUpstreamError(`The ${kind} response timed out.`, { code: 'upstream_timeout', status: 504 }), response, hopFor(partialText));
            }
            if (done) break;
            size += value.byteLength;
            partialText += decoder.decode(value, { stream: true });
            if (size > 1_048_576) {
              await reader.cancel();
              throw stampResponseEvidence(new RealUpstreamError(`The ${kind} response exceeded 1 MiB.`, { code: 'upstream_response_too_large', status: 413 }), response, hopFor(partialText));
            }
          }
        } finally { clearTimeout(timer); }
        partialText += decoder.decode();
        text = partialText;
      }
    } catch (e) {

      if (e instanceof RealUpstreamError) {
        stampResponseEvidence(e, response, hopFor(partialText));
        e.hops = e.hops.map((hop) => redactTextHop(hop, [...issued, ...secrets()]));
        throw e;
      }
      const timeout = bodyTimedOut || e?.name === 'TimeoutError' || e?.name === 'AbortError';
      throw stampResponseEvidence(new RealUpstreamError(timeout ? `The ${kind} response timed out.` : `The ${kind} response could not be read.`, { code: timeout ? 'upstream_timeout' : 'upstream_unavailable', status: timeout ? 504 : 502 }), response, redactTextHop(hopFor(partialText), [...issued, ...secrets()]));
    }
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* a bounded, redacted response is still evidence */ }
    if (parsed && typeof parsed.access_token === 'string' && (kind.startsWith('RFC 8693') || kind.includes('client_credentials'))) {
      issued.push(parsed.access_token); rememberBearer(parsed.access_token);
    }
    const responseHop = redactTextHop(hopFor(text), [...issued, ...secrets()]);
    if (!response.ok) {
      const detail = parsed?.error_description || parsed?.message || parsed?.error || text;
      const err = new RealUpstreamError(`${kind} returned HTTP ${response.status}: ${safeDetail(detail, issued)}`, { code: response.status === 429 || response.status >= 500 ? 'upstream_unavailable' : 'upstream_refused', status: response.status === 429 || response.status >= 500 ? 502 : response.status, hops: [responseHop] });
      err.upstreamStatus = response.status; err.upstreamBody = parsed;
      throw err;
    }
    return { parsed, text, response, hop: responseHop, raw: parsed?.access_token };
  }
  const actor = (cfg, role, trace) => {
    const generalist = role === 'generalist';
    const id = generalist ? cfg.generalistId : cfg.specialistId;
    const secret = generalist ? cfg.generalistSecret : cfg.specialistSecret;
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, ...(!(cfg.authMethod === 'client_secret_basic') ? { client_secret: secret } : {}), audience: generalist ? cfg.generalistAudience : cfg.specialistActorAudience, scope: generalist ? cfg.generalistScope : cfg.specialistActorScope });
    const redacted = new URLSearchParams(form); redacted.set('client_id', '<redacted>'); if (redacted.has('client_secret')) redacted.set('client_secret', '<redacted>');
    return call({ cfg, trace, kind: `${generalist ? 'Generalist' : 'Specialist'} client_credentials actor token`, requestBody: form, displayBody: redacted, auth: cfg.authMethod === 'client_secret_basic' ? `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` : null, contentType: 'application/x-www-form-urlencoded' }).then((r) => {
      if (typeof r.raw !== 'string' || !r.raw || r.raw.length > 65536) throw stampResponseEvidence(new RealUpstreamError('The actor-token response did not contain a bounded non-empty access_token.', { code: 'bad_upstream_response', hops: [r.hop] }), r.response, r.hop);
      return r;
    });
  };
  async function exchange(cfg, { role, subject, parent, scope, trace }) {
    const generalist = role === 'generalist'; const id = generalist ? cfg.generalistId : cfg.specialistId;
    const secret = generalist ? cfg.generalistSecret : cfg.specialistSecret;
    const form = new URLSearchParams({ grant_type: TOKEN_EXCHANGE, client_id: id, ...(!(cfg.authMethod === 'client_secret_basic') ? { client_secret: secret } : {}), subject_token: subject, subject_token_type: generalist ? ACCESS_TOKEN : cfg.intermediateSubjectType, actor_token: parent, actor_token_type: ACCESS_TOKEN, audience: generalist ? cfg.generalistAudience : cfg.specialistAudience, ...(scope ? { scope } : {}) });
    const redacted = new URLSearchParams(form); for (const key of ['client_id', 'client_secret', 'subject_token', 'actor_token']) if (redacted.has(key)) redacted.set(key, '<redacted>');
    return call({ cfg, trace, kind: `RFC 8693 exchange #${generalist ? '1: user to generalist' : '2: generalist to specialist'}`, requestBody: form, displayBody: redacted, auth: cfg.authMethod === 'client_secret_basic' ? `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` : null, contentType: 'application/x-www-form-urlencoded', bearer: parent }).then((r) => {
      if (typeof r.raw !== 'string' || !r.raw || r.raw.length > 65536) throw stampResponseEvidence(new RealUpstreamError('The token-exchange response did not contain a bounded non-empty access_token.', { code: 'bad_upstream_response', hops: [r.hop] }), r.response, r.hop);
      return r;
    });
  }
  async function exchangeOne({ trace }) {
    const cfg = realConfigFrom(env); const actorHop = await actor(cfg, 'generalist', trace);
    const issued = await exchange(cfg, { role: 'generalist', subject: cfg.subjectToken, parent: actorHop.raw, scope: cfg.generalistScope, trace });
    return { raw: issued.raw, hops: [actorHop.hop, issued.hop], traceId: trace.traceId, claims: tokenPublicView(issued.raw) };
  }
  async function exchangeTwo({ rawToken, scope, trace }) {
    const cfg = realConfigFrom(env); const actorHop = await actor(cfg, 'specialist', trace);
    const issued = await exchange(cfg, { role: 'specialist', subject: rawToken, parent: actorHop.raw, scope: scope || cfg.generalistScope, trace });
    return { raw: issued.raw, hops: [actorHop.hop, issued.hop], traceId: trace.traceId, claims: tokenPublicView(issued.raw) };
  }
  async function tool({ rawToken, tool, message, trace }) {
    const cfg = realConfigFrom(env);
    const params = { skill: String(tool).slice(0, 64) };
    if (message) params.message = { role: 'user', parts: [{ kind: 'text', text: String(message).slice(0, 2000) }] };
    try {
      const r = await call({ cfg, trace, kind: 'A2A gateway', requestBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'message/send', params }), auth: `Bearer ${rawToken}`, bearer: rawToken });
      if (r.parsed?.error) {
        let result;
        try { result = redactJson(r.parsed, [rawToken], [r.hop]); } catch (e) { throw stampResponseEvidence(e, r.response, r.hop); }
        return { decision: 'DENY', stage: 'gateway', code: 'gateway_refused', reason: `The A2A gateway returned a JSON-RPC error: ${safeDetail(r.parsed.error.message || r.parsed.error.code, [rawToken])}`, result, hops: [r.hop], traceId: trace.traceId };
      }
      if (!r.parsed || r.parsed.jsonrpc !== '2.0' || r.parsed.id !== 1 || r.parsed.result === undefined) throw stampResponseEvidence(new RealUpstreamError('The A2A gateway did not return the expected JSON-RPC result.', { code: 'bad_upstream_response', hops: [r.hop] }), r.response, r.hop);
      let result;
      try { result = redactJson(r.parsed, [rawToken], [r.hop]); } catch (e) { throw stampResponseEvidence(e, r.response, r.hop); }
      return { decision: 'PERMIT', stage: 'gateway', code: null, reason: 'The configured A2A gateway accepted message/send. This is the upstream response, not a local registry decision.', result, hops: [r.hop], traceId: trace.traceId };
    } catch (e) {
      if (e instanceof RealUpstreamError && [401, 403].includes(e.upstreamStatus)) {
        let result;
        try { result = redactJson(e.upstreamBody, [rawToken], e.hops); } catch (nested) { throw stampResponseEvidence(nested, { status: e.upstreamStatus }, e.hops[0]); }
        return { decision: 'DENY', stage: 'gateway', code: 'policy_denied', reason: e.message, result, hops: e.hops, traceId: trace.traceId };
      }
      throw e;
    }
  }
  async function agentCard({ trace }) {
    const cfg = realConfigFrom(env);
    if (!cfg.cardUrl) throw new RealUpstreamError('Real Agent Card discovery needs A2ALAB_REAL_AGENT_CARD_URL.', { code: 'agent_card_not_configured', status: 409 });
    const r = await call({ cfg, trace, kind: 'Agent Card', requestBody: undefined, method: 'GET' });
    if (!r.parsed || typeof r.parsed !== 'object' || Array.isArray(r.parsed)) throw stampResponseEvidence(new RealUpstreamError('The real Agent Card was not a JSON object.', { code: 'bad_upstream_response', hops: [r.hop] }), r.response, r.hop);
    return redactJson(r.parsed, [], [r.hop]);
  }
  return { exchangeOne, exchangeTwo, tool, agentCard, trace: newTrace };
}
