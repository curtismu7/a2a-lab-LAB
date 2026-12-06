// The Mock chat agent (rule 31): a fully OFFLINE interpreter over this lab's own A2A flow. It reads
// the visitor's message, runs the SAME two RFC 8693 exchanges and the SAME evaluateA2a the page's
// scenario buttons run, against the SAME per-workspace registry, and answers with what the GATEWAY
// decided — the same verdict, code and reason the button shows. No model is called; netguard stays
// at zero attempts (rule 1). This lab's Real mode is RESERVED (no live data path), so there is no
// Real chat turn here: the chat is mock in every mode, and the reply says what ran.
import { A2AInputError, agentCard, evaluateA2a, exchangeOne, exchangeTwo, actChainDepth } from './a2a.js';
import { AGENT_LIMITS } from './chatAgent.js';
import { tokenKey } from './runObs.js';

const CHAT_LIMITS = AGENT_LIMITS; // the shared kit's one limits table (vendored, rule 31)

const HELP = [
  'I am this lab\'s mock agent: I run the A2A handoff flow for you — the same two RFC 8693 exchanges and the same gateway policy the scenario buttons run.',
  'Say: "Hand my rebooking to the specialist" (UC2 permit), "Send it to the rogue specialist" (UC2.6 unregistered deny), "Have the specialist change my seat too" (scope narrowed away), "Show me the specialist card" (UC2.7 discovery), "what if there is no bearer token?" (the real 401), or "let the generalist call it itself" (not a handoff).',
].join(' ');

// One alias class per scenario family, in the visitor's words. First match wins, so the specific
// families sit before the broad handoff class; the handoff-verb outrank lives in interpret().
const ALIASES = [
  { kind: 'scope', re: /change my seat|seat too|unrelated scope|scope it (was )?not granted|expand (the )?scope|more scope|broader scope/i },
  { kind: 'card', re: /specialist card|agent card|discovery|well[- ]?known|\bcard\b/i },
  { kind: 'no-bearer', re: /no bearer|without (a )?bearer|missing (bearer|token)|\b401\b/i },
  { kind: 'plain-act', re: /generalist (call|do) it (itself|alone)|no handoff|plain act|by itself|without (a )?specialist/i },
  { kind: 'handoff-rogue', re: /rogue|unregistered|not registered|unknown specialist|revoked/i },
  { kind: 'handoff', re: /\bhand\b|handoff|hand off|specialist|rebook|delegate|transfer to|exchange/i },
];

// Which seeded specialist the handoff names; the itinerary/rebooking pair is the airlines pack's
// seed (castSpecialist1/2). "Rebooking" names specialist 2; any other handoff defaults to 1.
export const specialistFor = (message, cast) => (/rebook/i.test(String(message)) ? cast.castSpecialist2 : cast.castSpecialist1);

export function interpret(message) {
  const m = String(message ?? '');
  const hit = ALIASES.find((a) => a.re.test(m));
  if (!hit) return { kind: 'help' };
  // A handoff verb outranks the card read: "hand my card to the specialist" is a handoff of the
  // card, not a discovery ask. Bare card phrasings ("show me the specialist card") name no verb.
  if (hit.kind === 'card' && /\bhands?\b|handoff|hand off|delegate|transfer/i.test(m)) return { kind: 'handoff', specialist: null };
  if (hit.kind === 'handoff-rogue') return { kind: 'handoff', specialist: 'rogue-specialist' };
  if (hit.kind === 'handoff') return { kind: 'handoff', specialist: null }; // resolved against the cast by the turn
  return { kind: hit.kind };
}

/**
 * One mock chat turn. deps are the lab's own stores and cast, exactly what the page routes use, so
 * the chat and the buttons can never disagree:
 *   { cast, registry, record(ws, run), observe(ws, event), buildHops, newTrace, ws }
 * Returns { reply, run? } or { error: { status, code, message } }.
 */
export function mockTurn({ message }, deps = {}) {
  if (typeof message !== 'string') return { error: { status: 400, code: 'bad_message', message: 'message must be text.' } };
  if (message.length > CHAT_LIMITS.messageChars) return { error: { status: 400, code: 'bad_message', message: `A message longer than ${CHAT_LIMITS.messageChars} characters is refused.` } };
  const trimmed = message.trim();
  if (!trimmed) return { error: { status: 400, code: 'bad_message', message: 'The message is empty.' } };
  const plan = interpret(trimmed);
  if (plan.kind === 'help') return { reply: HELP };

  const { cast, registry, record, observe, buildHops, newTrace, ws } = deps;
  if (!cast || !registry || !record || !observe || !buildHops || !newTrace || !ws) {
    return { error: { status: 500, code: 'internal_error', message: 'The chat is not wired to the lab\'s stores.' } };
  }

  // UC2.7 discovery: the well-known Agent Card, no token needed.
  if (plan.kind === 'card') {
    const card = agentCard({ host: `a2a.${cast.castHost}.example`, card: {
      name: cast.castCardName, description: cast.castCardDesc,
      skills: [{ id: cast.castSkill1Id, name: cast.castSkill1, description: cast.castSkill1Desc }, { id: cast.castSkill2Id, name: cast.castSkill2, description: cast.castSkill2Desc }],
    } });
    const reply = `The generalist's Agent Card (UC2.7, the protocol side of A2A): "${card.name}" at ${card.url} serves skills ${card.skills.map((s) => s.id).join(', ')}. The card is the discovery document — public; the TOOL call is what requires the bearer.`;
    record(ws, { tool: 'chat-card', decision: 'READ', reason: 'the Agent Card discovery document', token: null });
    observe(ws, { kind: 'card', layer: 'agent', outcome: 'info', actor: 'generalist-agent', code: null, message: 'The chat fetched the Agent Card (UC2.7 discovery).' });
    return { reply, run: { decision: 'READ', code: null, tool: 'agent-card', reason: reply, card, chainDepth: 0 } };
  }

  // The protocol beat: a real 401 when the bearer is missing, before anything else.
  if (plan.kind === 'no-bearer') {
    const trace = newTrace(undefined);
    observe(ws, { kind: 'tool', layer: 'gateway', outcome: 'refused', actor: null, code: 'missing_bearer', traceId: trace.traceId, message: 'HTTP 401 missing_bearer: no bearer token, so the A2A gateway refused before any policy ran' });
    const hops = buildHops({ trace, cast, stage: 'protocol', code: 'missing_bearer', reason: 'no bearer', tool: cast.castTool, token: null, registry: registry.all() });
    return {
      reply: 'HTTP 401 missing_bearer: with no bearer token at all, the A2A gateway refuses before any policy runs (UC2.7). That is the protocol beat — identity first, policy second.',
      run: { decision: 'DENY', code: 'missing_bearer', tool: cast.castTool, reason: 'No bearer token: the A2A gateway answers 401 before anything else.', status: 401, hops, chainDepth: 0 },
    };
  }

  try {
    // Not a handoff: exchange #1 only — a plain act={agent} token (UC2's refusal lesson).
    // The chat emits the same exchange events the /api/exchange routes emit, so a chat-only
    // workspace forms runs the run-observability panel renders (rule 27: a mock row must come
    // from an event the mock computed — these are).
    const t1 = exchangeOne({ userSub: 'demoUser', generalistClientId: 'generalist-agent', scope: plan.kind === 'scope' ? 'a2a:unrelated_scope' : cast.castScope });
    record(ws, { tool: 'exchange-1', decision: 'MINTED', reason: `act={${t1.act.sub}} for ${t1.sub}`, token: null });
    observe(ws, { kind: 'exchange-1', layer: 'agent', outcome: 'allowed', actor: t1.act.sub, sub: t1.sub, code: null, tokenKey: tokenKey(t1), message: `RFC 8693 exchange #1 minted a token for ${t1.sub} with act={${t1.act.sub}} (by chat)`, detail: { sub: t1.sub, act: t1.act, aud: t1.aud, scope: t1.scope } });
    if (plan.kind === 'plain-act') {
      const verdict = evaluateA2a({ token: t1, registeredSpecialists: registry.all(), requiredScope: cast.castScope });
      const trace = newTrace(undefined);
      record(ws, { tool: cast.castTool, decision: verdict.decision, reason: verdict.reason, token: t1, blocked: verdict.code });
      observe(ws, { kind: 'tool', layer: 'gateway', outcome: 'refused', actor: t1.act.sub, sub: t1.sub, code: verdict.code, traceId: trace.traceId, message: `${verdict.decision} ${verdict.code}: ${verdict.reason}` });
      const hops = buildHops({ trace, cast, stage: 'policy-deny', code: verdict.code, reason: verdict.reason, tool: cast.castTool, token: t1, registry: registry.all() });
      return {
        reply: `${verdict.decision}: ${verdict.reason}`,
        run: { decision: verdict.decision, code: verdict.code, tool: cast.castTool, reason: verdict.reason, status: 403, hops, chainDepth: actChainDepth(t1.act) },
      };
    }

    // The handoff: exchange #2 mints the nested chain (or, for the scope ask, an ungranted scope
    // that exchange #2 narrows away). The specialist is whatever the visitor named.
    const specialist = plan.specialist ?? specialistFor(trimmed, cast);
    const t2 = exchangeTwo({ generalistToken: t1, specialistClientId: specialist, scope: plan.kind === 'scope' ? 'a2a:unrelated_scope' : cast.castScope });
    record(ws, { tool: 'exchange-2', decision: 'MINTED', reason: `nested act {${t2.act.sub} -> ${t2.act.act.sub}} for ${t2.sub}, scope [ ${t2.scope} ]`, token: null });
    observe(ws, { kind: 'exchange-2', layer: 'agent', outcome: 'allowed', actor: t2.act.sub, sub: t2.sub, code: null, tokenKey: tokenKey(t2), parentKey: tokenKey(t1), message: `RFC 8693 exchange #2 minted the nested chain act={${t2.act.sub} -> ${t2.act.act.sub}} for ${t2.sub}; scope narrowed to [ ${t2.scope} ] (by chat)`, detail: { sub: t2.sub, act: t2.act, aud: t2.aud, scope: t2.scope } });
    const verdict = evaluateA2a({ token: t2, registeredSpecialists: registry.all(), requiredScope: cast.castScope });
    const trace = newTrace(undefined);
    record(ws, { tool: cast.castTool, decision: verdict.decision, reason: verdict.reason, token: t2, blocked: verdict.code });
    observe(ws, { kind: 'tool', layer: 'gateway', outcome: verdict.decision === 'PERMIT' ? 'allowed' : 'refused', actor: specialist, sub: t2.sub, code: verdict.code, traceId: trace.traceId, tokenKey: tokenKey(t2), message: `${verdict.decision}${verdict.code ? ` ${verdict.code}` : ''}: ${verdict.reason}` });
    const hops = buildHops({ trace, cast, stage: verdict.decision === 'PERMIT' ? 'policy-permit' : 'policy-deny', code: verdict.code, reason: verdict.reason, tool: cast.castTool, token: t2, registry: registry.all() });
    const named = specialist === cast.castSpecialist2 ? ` (${cast.castSpecialist2})` : '';
    const reply = verdict.decision === 'PERMIT'
      ? `${verdict.decision}: the gateway routed the call${named} — ${verdict.reason}`
      : `${verdict.decision}: ${verdict.reason}`;
    return {
      reply,
      run: { decision: verdict.decision, code: verdict.code, tool: cast.castTool, reason: verdict.reason, specialist, status: verdict.decision === 'PERMIT' ? 200 : 403, hops, chainDepth: actChainDepth(t2.act) },
    };
  } catch (e) {
    if (e instanceof A2AInputError) return { error: { status: 400, code: e.code, message: e.message } };
    throw e;
  }
}
