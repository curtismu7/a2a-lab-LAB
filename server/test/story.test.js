import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CAST, DEFAULT_VERTICAL, VERTICALS, cardFrom, fill, fillDeep, loadCast, unfilled, verticalFrom } from '../src/cast.js';
import { rawStory, buildStory } from '../src/story.js';
import { rawDiagram, buildDiagram } from '../src/diagramData.js';
import { AIRLINE, RETIRED_AIRLINE_NAMES, findRetiredNames } from '../src/brand/airlineBrand.js';
import { SCENARIOS } from '../src/policyData.js';
import { agentCard, actChainDepth, createRegistry, evaluateA2a, exchangeOne, exchangeTwo, A2AInputError, A2A_AUDIENCE } from '../src/a2a.js';
import { scanHosts } from '../src/safety.js';

const all = () => JSON.stringify([rawStory(), rawDiagram()]);

test('every {{token}} in the story and diagram data is defined by every vertical', () => {
  for (const [name, cast] of Object.entries(VERTICALS)) assert.deepEqual(unfilled(all(), cast), [], name);
  assert.deepEqual(Object.keys(VERTICALS), ['airlines', 'retail', 'health', 'finance']);
});

test('the check itself catches an undefined token and leaves it visible', () => {
  assert.deepEqual(unfilled('a {{castBrand}} {{nope}}', DEFAULT_CAST), ['nope']);
  assert.equal(fill('{{nope}}', DEFAULT_CAST), '{{nope}}');
  assert.equal(fill('{{__proto__}}', DEFAULT_CAST), '{{__proto__}}');
});

test('each scenario gives its expected decision in every vertical', () => {
  for (const cast of Object.values(VERTICALS)) {
    for (const sc of fillDeep(SCENARIOS, cast)) {
      const reg = createRegistry({ seeded: [cast.castSpecialist1, cast.castSpecialist2] });
      if (sc.registrySeeded === false) reg.set(cast.castSpecialist1, false);
      if (sc.generalist == null) { assert.equal(sc.expected, 'DENY', sc.id); continue; }
      const t1 = exchangeOne({ userSub: sc.user, generalistClientId: sc.generalist, scope: sc.scope });
      const t2 = sc.specialist == null ? t1 : exchangeTwo({ generalistToken: t1, specialistClientId: sc.specialist, scope: sc.scope });
      const d = evaluateA2a({ token: t2, registeredSpecialists: reg.all(), requiredScope: cast.castScope }).decision;
      assert.equal(d, sc.expected, sc.id);
    }
  }
});

test('only .example hosts, no key-looking values', () => {
  assert.deepEqual(scanHosts(JSON.stringify([buildStory(DEFAULT_CAST)])), []);
  assert.deepEqual(scanHosts(all()), []);
});

test('every fact carries a status label', () => {
  for (const f of rawStory().facts) assert.ok(['measured', 'inferred', 'UNVERIFIED'].includes(f.status), f.id);
  assert.equal(rawStory().facts.find((f) => f.id === 'who-acting').status, 'measured');
  assert.ok(!/\bdoors?\b/i.test(all()));
});

test('docs/talk-track.md is exactly what the talk-track data renders (no drift; run `npm run talk-track`)', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const md = readFileSync(path.resolve(import.meta.dirname, '../../docs/talk-track.md'), 'utf8');
  const { renderTalkTrackMarkdown } = await import('../src/story.js');
  assert.equal(md, renderTalkTrackMarkdown(DEFAULT_CAST));
});

test('the diagram is diagram-studio/1 data and every step walks a real edge', () => {
  const d = rawDiagram();
  assert.equal(d.schema, 'diagram-studio/1');
  assert.equal(d.steps.length, 5);
  for (const s of d.steps) for (const i of s.edges) assert.ok(d.edges[i], `${s.title} edge ${i}`);
});

test('agentCard: the mock well-known doc, deterministic shape', () => {
  const card = agentCard();
  assert.equal(card.name, 'Generalist Travel Agent');
  assert.equal(card.url, 'https://a2a.generalist.example/a2a');
  assert.equal(card.protocolVersion, '0.2.9');
  assert.ok(card.skills.length >= 2);
  assert.ok(JSON.stringify(card).length <= 4096);
  const custom = agentCard({ host: 'a2a.northwind.example' });
  assert.equal(custom.url, 'https://a2a.northwind.example/a2a');
});

test('exchangeOne: act={generalist} for the user; required fields enforced; hostile input bounded', () => {
  const t = exchangeOne({ userSub: 'demoUser', generalistClientId: 'generalist-agent' });
  assert.equal(t.sub, 'demoUser');
  assert.equal(t.act.sub, 'generalist-agent');
  assert.equal(t.aud, A2A_AUDIENCE);
  assert.ok(t.exp > t.iat);
  assert.throws(() => exchangeOne({ userSub: '', generalistClientId: 'x' }), A2AInputError);
  assert.throws(() => exchangeOne({ userSub: 'u', generalistClientId: '' }), A2AInputError);
  const dirty = exchangeOne({ userSub: '\u0007bell'.repeat(50), generalistClientId: 'a\nb' });
  assert.ok(!/[\u0000-\u001f]/.test(dirty.sub) && dirty.sub.length <= 64);
  assert.equal(dirty.act.sub, 'a b');
});

test('exchangeTwo: nested act, scope narrowed to at most the parent grant', () => {
  const t1 = exchangeOne({ userSub: 'u', generalistClientId: 'g', scope: 'a2a:read a2a:write' });
  const t2 = exchangeTwo({ generalistToken: t1, specialistClientId: 's', scope: 'a2a:read a2a:admin' });
  assert.deepEqual(t2.scope.split(' ').sort(), ['a2a:read'], 'a2a:admin narrowed away');
  assert.equal(t2.act.sub, 's');
  assert.equal(t2.act.act.sub, 'g');
  assert.equal(t2.sub, 'u', 'same resource owner');
  assert.throws(() => exchangeTwo({ generalistToken: null, specialistClientId: 's' }), A2AInputError);
  assert.throws(() => exchangeTwo({ generalistToken: { sub: 'u' }, specialistClientId: 's' }), A2AInputError, 'no act chain');
  assert.throws(() => exchangeTwo({ generalistToken: t1, specialistClientId: '' }), A2AInputError);
});

test('actChainDepth counts nested nodes', () => {
  assert.equal(actChainDepth(undefined), 0);
  assert.equal(actChainDepth({ sub: 'a' }), 1);
  assert.equal(actChainDepth({ sub: 'a', act: { sub: 'b' } }), 2);
  assert.equal(actChainDepth({ client_id: 'x' }), 1);
  assert.equal(actChainDepth({}), 0);
});

test('evaluateA2a: registry + chain + scope decide; hostile input inert', () => {
  const reg = createRegistry({ seeded: ['itinerary-specialist'] });
  const t1 = exchangeOne({ userSub: 'u', generalistClientId: 'g' });
  const t2 = exchangeTwo({ generalistToken: t1, specialistClientId: 'itinerary-specialist' });
  assert.equal(evaluateA2a({ token: t2, registeredSpecialists: reg.all() }).decision, 'PERMIT');
  // unregistered
  const t3 = exchangeTwo({ generalistToken: t1, specialistClientId: 'rogue' });
  const d = evaluateA2a({ token: t3, registeredSpecialists: reg.all() });
  assert.equal(d.code, 'unregistered_specialist');
  // depth 1
  assert.equal(evaluateA2a({ token: t1, registeredSpecialists: reg.all() }).code, 'chain_not_nested');
  // expired
  const exp = { ...t2, exp: Math.floor(Date.now() / 1000) - 10 };
  assert.equal(evaluateA2a({ token: exp, registeredSpecialists: reg.all() }).code, 'token_expired');
  // upstream audience
  const up = { ...t2, aud: ['mcp-portfolio.internal'] };
  assert.equal(evaluateA2a({ token: up, registeredSpecialists: reg.all(), upstreamAudiences: ['mcp-portfolio.internal'] }).code, 'upstream_audience');
  // junk
  for (const junk of [null, undefined, 'x', 5, []]) assert.equal(evaluateA2a({ token: junk, registeredSpecialists: reg.all() }).code, 'invalid_token');
  // prototype pollution inert
  assert.equal(({}).polluted, undefined);
});

test('createRegistry: seed, flip, bounded names', () => {
  const reg = createRegistry({});
  assert.ok(reg.isRegistered('itinerary-specialist'));
  reg.set('rogue', true);
  assert.ok(reg.isRegistered('rogue'));
  reg.set('rogue', false);
  assert.ok(!reg.isRegistered('rogue'));
  assert.throws(() => reg.set('', true), A2AInputError);
  reg.set('\u0007x'.repeat(100), true);
  assert.ok([...reg.all()].every((n) => n.length <= 64));
});

// The airlines pack is the default story; the three older packs stay.
const OTHER_BRANDS = ['northwind', 'fabrikam', 'contoso', 'harbor', 'vellum', 'meridian', 'skyline', 'orders-agent', 'claims-agent', 'payments-agent', 'banking', 'bank ', 'retail', 'shopper'];

test('the default vertical is airlines; an unknown id falls back to it and a saved finance or retail choice still works', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  assert.equal(DEFAULT_CAST.castBrand, AIRLINE.name);
  assert.equal(DEFAULT_CAST.castHost, AIRLINE.host);
  assert.equal(loadCast(undefined).castBrand, AIRLINE.name);
  for (const bad of [undefined, '', 'nope', '__proto__', 'constructor', 'airline']) assert.equal(verticalFrom(bad), 'airlines', String(bad));
  assert.equal(loadCast(undefined, 'finance').castBrand, 'Fabrikam Bank');
  assert.equal(loadCast(undefined, 'retail').castBrand, 'Northwind Retail');
  assert.equal(loadCast(undefined, 'health').castBrand, 'Contoso Health');
});

test("a colleague's own old-brand override still wins", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'a2a-cast-')), 'customer.config.json');
  const brand = RETIRED_AIRLINE_NAMES.find((name) => name === 'AirGuard Airlines');
  fs.writeFileSync(file, JSON.stringify({ cast: { brand } }));
  assert.equal(loadCast(file).castBrand, brand);
});

test('every pack defines every Agent Card word and the story example, and a tool the airlines pack does not define fails the undefined-token check', () => {
  for (const [name, cast] of Object.entries(VERTICALS)) {
    const card = cardFrom(cast);
    for (const v of [card.name, card.description, ...card.skills.flatMap((k) => [k.name, k.description]), cast.castHandoff]) assert.ok(typeof v === 'string' && v.length > 3, `${name}: ${v}`);
  }
  assert.deepEqual(unfilled('call {{castItineraryTool}} for {{castBrand}}', VERTICALS.airlines), ['castItineraryTool']);
});

test('the airline run names no other brand: story, Agent Card, diagram and every hop (retired-names sweep)', async () => {
  const { buildHops, newTrace } = await import('../src/trace.js');
  const cast = VERTICALS.airlines;
  const tok = { sub: 'demoUser', act: { sub: 'itinerary-specialist', act: { sub: 'generalist-agent' } }, aud: 'a2a-gateway', scope: 'a2a:get_itinerary_summary' };
  const hops = ['protocol', 'policy-deny', 'policy-permit'].map((stage) => buildHops({ trace: newTrace(), cast, stage, code: 'x', reason: 'r', tool: 'get_itinerary_summary', token: stage === 'protocol' ? null : tok, registry: ['itinerary-specialist'] }));
  const rendered = [buildStory(cast), agentCard({ host: `a2a.${cast.castHost}.example`, card: cardFrom(cast) }), buildDiagram(cast), hops];
  const text = JSON.stringify(rendered).toLowerCase();
  assert.ok(text.includes(AIRLINE.name.toLowerCase()) && text.includes(`a2a.${AIRLINE.host}.example`));
  for (const w of OTHER_BRANDS) assert.ok(!text.includes(w), w);
  assert.deepEqual(findRetiredNames(JSON.stringify(rendered)), []);
  assert.ok(!/\{\{/.test(text));
});
