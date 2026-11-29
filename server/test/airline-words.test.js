// The default (airlines) run must carry airline words for the specialists, the tool and the scope everywhere they surface
// (story, Agent Card, registry, both tokens, the decision with its trace hops, the run observability record), with no finance word.
// The finance pack keeps its own names. Retail and health keep theirs too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VERTICALS } from '../src/cast.js';
import { withServer } from './helpers.js';

const FINANCE_WORDS = ['portfolio', 'wire', 'account', 'ledger', 'payment', 'bank'];
const hits = (value) => { const text = JSON.stringify(value).toLowerCase(); return FINANCE_WORDS.filter((w) => text.includes(w)); };

// Drive the lab the way the page does: names come from the story the server sent for that vertical, calls carry ?vertical=.
async function run(url, vertical, ws) {
  const q = vertical ? `?vertical=${vertical}` : '';
  const get = async (p) => (await fetch(`${url}${p}${q}`, { headers: { 'x-workspace': ws } })).json();
  const post = async (p, body) => (await fetch(`${url}${p}${q}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': ws }, body: JSON.stringify(body) })).json();
  const story = await get('/api/scenarios');
  const sc = story.scenarios.find((s) => s.id === 'a2a-handoff');
  const card = await get('/api/a2a/agent-card');
  const diagram = await get('/api/diagram');
  const registry = await get('/api/registry');
  const e1 = await post('/api/exchange/one', { user: sc.user, generalist: sc.generalist, scope: sc.scope });
  const e2 = await post('/api/exchange/two', { generalistToken: e1.token, specialist: sc.specialist, scope: sc.scope });
  const decision = await post('/api/tool', { token: e2.token, tool: story.tools[0].name });
  const obs = await get('/api/run-observability');
  return { story, sc, card, diagram, registry, e1, e2, decision, obs };
}

test('the sweep sees text: a finance sentence is caught, and so is the finance pack run (positive control)', async () => {
  assert.deepEqual(hits({ x: 'a wire transfer from the bank account' }), ['wire', 'account', 'bank']);
  assert.deepEqual(hits({ x: 'a delayed flight' }), []);
  await withServer(async (url) => {
    const r = await run(url, 'finance', 'ctl1');
    assert.equal(r.decision.decision, 'PERMIT');
    assert.ok(hits([r.registry, r.e2, r.decision]).includes('portfolio'), 'the sweep reads the run output');
  });
});

test('the default airlines run: result, trace, tokens, registry, card and observability name no finance word', async () => {
  await withServer(async (url) => {
    const r = await run(url, undefined, 'air1');
    assert.equal(r.decision.decision, 'PERMIT', 'the airline handoff still permits');
    assert.equal(r.decision.chainDepth, 2);
    for (const [name, part] of Object.entries({ result: r.decision, tokens: [r.e1, r.e2], registry: r.registry, card: r.card, story: r.story, diagram: r.diagram, obs: r.obs })) {
      assert.deepEqual(hits(part), [], name);
    }
    // the airline names are really there (not an empty sweep)
    assert.equal(r.e2.token.act.sub, VERTICALS.airlines.castSpecialist1);
    assert.equal(r.e2.token.scope, VERTICALS.airlines.castScope);
    assert.ok(r.decision.registered.includes(VERTICALS.airlines.castSpecialist2));
    assert.ok(r.decision.hops.some((h) => h.request.includes(VERTICALS.airlines.castTool)));
    assert.equal(r.obs.record.rows.some((row) => /itinerary/.test(JSON.stringify(row))), true);
  });
});

test('the airline run with no names sent still uses the airline defaults (exchange #2, scope, tool and registry)', async () => {
  await withServer(async (url) => {
    const post = async (p, body) => (await fetch(`${url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': 'air2' }, body: JSON.stringify(body) })).json();
    const e1 = await post('/api/exchange/one', { user: 'demoUser' });
    const e2 = await post('/api/exchange/two', { generalistToken: e1.token });
    const decision = await post('/api/tool', { token: e2.token });
    assert.equal(decision.decision, 'PERMIT');
    assert.deepEqual(hits([e1, e2, decision]), []);
  });
});

test('the finance pack keeps its own names, and retail and health too; each pack has its own registry in one workspace', async () => {
  await withServer(async (url) => {
    for (const v of ['finance', 'retail', 'health']) {
      const r = await run(url, v, 'pack-ws');
      assert.equal(r.decision.decision, 'PERMIT', v);
      assert.equal(r.e2.token.act.sub, 'portfolio-specialist', v);
      assert.equal(r.e2.token.scope, 'a2a:get_portfolio_summary', v);
      assert.deepEqual(r.registry.specialists, ['portfolio-specialist', 'wire-specialist'], v);
      assert.equal(r.story.tools[0].name, 'get_portfolio_summary', v);
    }
    // flipping a finance specialist leaves the airlines registry untouched
    await fetch(`${url}/api/registry/set?vertical=finance`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': 'pack-ws' }, body: JSON.stringify({ specialist: 'wire-specialist', registered: false }) });
    const air = await (await fetch(`${url}/api/registry`, { headers: { 'x-workspace': 'pack-ws' } })).json();
    assert.deepEqual(air.specialists, [VERTICALS.airlines.castSpecialist1, VERTICALS.airlines.castSpecialist2]);
  });
});
