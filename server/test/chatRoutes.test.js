// The chat route (rule 31): POST /api/chat + GET /api/chat/meta, mounted inside the api router.
// Mock answers from the lab's own offline interpreter (chatMock.js), which runs the SAME exchanges
// and the SAME evaluateA2a the page's scenario buttons run, against the SAME workspace registry —
// so the chat and the button agree on the decision. Real is RESERVED here (no live data path): the
// route reports the mode honestly and never pretends a model ran. No key ever leaves the env.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer } from './helpers.js';
import { installNetguard } from '../src/netguard.js';

const post = (url, body, ws = 'w-chat') => fetch(`${url}/api/chat`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: url, 'x-workspace': ws },
  body: JSON.stringify(body),
});

test('the chat meta endpoint reports the mode, an unconfigured agent and the shared limits', async () => {
  await withServer(async (url) => {
    const r = await fetch(`${url}/api/chat/meta`);
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.mode, 'mock');
    assert.equal(j.agent.configured, false);
    assert.match(j.agent.reason, /A2ALAB_ANTHROPIC_API_KEY/); // the how-to names the variable, never a value
    assert.equal(j.agent.model, null); // an unconfigured agent returns no model name
    assert.ok(!('key' in j.agent) && !Object.values(j.agent).some((v) => typeof v === 'string' && /sk-/.test(v)));
    assert.equal(j.limits.messageChars, 2000);
  });
});

test('mock chat: the handoff ask runs both exchanges and the gated call, and PERMITs like the button', async () => {
  await withServer(async (url) => {
    const r = await post(url, { message: 'Hand my rebooking to the specialist' });
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.mode, 'mock');
    assert.match(j.reply, /PERMIT/);
    assert.equal(j.run.decision, 'PERMIT');
    assert.equal(j.run.tool, 'get_itinerary_summary');
    assert.equal(j.run.chainDepth, 2, 'the nested chain act={specialist, act:{generalist}}');
  });
});

test('mock chat: the same message through the gate endpoint and the chat agree on the decision', async () => {
  await withServer(async (url) => {
    // The chat's own two exchanges, then the gated call:
    const j = await (await post(url, { message: 'Hand my rebooking to the specialist' })).json();
    // The button path, from the page's scenario flow (exchange one, exchange two, /api/tool):
    const t1 = await (await fetch(`${url}/api/exchange/one`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': 'w-agree' }, body: JSON.stringify({ user: 'demoUser' }) })).json();
    const t2 = await (await fetch(`${url}/api/exchange/two`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': 'w-agree' }, body: JSON.stringify({ generalistToken: t1.token, specialist: 'rebooking-specialist' }) })).json();
    const tool = await (await fetch(`${url}/api/tool`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url, 'x-workspace': 'w-agree' }, body: JSON.stringify({ token: t2.token }) })).json();
    assert.equal(j.run.decision, tool.decision);
    assert.equal(j.run.code, tool.code);
    assert.equal(j.run.reason, tool.reason, 'the chat quotes the lab\'s own verdict, not a paraphrase');
  });
});

test('mock chat: an unregistered specialist is DENYed (UC2.6), same as the button', async () => {
  await withServer(async (url) => {
    const r = await post(url, { message: 'Send it to the rogue specialist' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.run.decision, 'DENY');
    assert.equal(j.run.code, 'unregistered_specialist');
    assert.match(j.reply, /DENY/);
  });
});

test('mock chat: a scope the handoff did not grant is narrowed away (SCOPE scenario)', async () => {
  await withServer(async (url) => {
    const j = await (await post(url, { message: 'Have the specialist change my seat too' })).json();
    assert.equal(j.run.decision, 'DENY');
    assert.match(j.reply, /DENY/);
  });
});

test('mock chat: the specialist card ask returns the Agent Card discovery (UC2.7)', async () => {
  await withServer(async (url) => {
    const j = await (await post(url, { message: 'Show me the specialist card' })).json();
    assert.equal(j.mode, 'mock');
    assert.ok(j.run.card);
    assert.equal(j.run.card.name, 'Generalist Travel Agent');
    assert.deepEqual(j.run.card.skills.map((s) => s.id), ['itinerary', 'rebooking']);
    assert.match(j.reply, /Agent Card/);
  });
});

test('mock chat: bad and empty messages are 400 bad_message; a long one is refused with the limit named', async () => {
  await withServer(async (url) => {
    assert.equal((await post(url, { message: '' })).status, 400);
    assert.equal((await post(url, {})).status, 400);
    assert.equal((await post(url, { message: 'x'.repeat(2001) })).status, 400);
    const long = await (await post(url, { message: 'x'.repeat(2001) })).json();
    assert.match(long.message, /2000/);
    assert.equal((await post(url, { message: 'ok' })).status, 200, 'the chat keeps working');
  });
});

test('mock chat: unmatched text still answers 200 with the lab help (never a 500)', async () => {
  await withServer(async (url) => {
    const r = await post(url, { message: 'what is the weather on mars' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.match(j.reply, /Hand|specialist|exchange/i);
    assert.ok(!j.run);
  });
});

test('the chat makes no outbound request: netguard attempts stay at zero across turns', async () => {
  const g = installNetguard();
  const before = g.attempts.length;
  await withServer(async (url) => {
    await post(url, { message: 'Hand my rebooking to the specialist' });
    await post(url, { message: 'Send it to the rogue specialist' });
    await post(url, { message: 'help' });
    await post(url, { message: 'nonsense gibberish' });
    assert.equal(g.attempts.length - before, 0, 'mock chat never leaves the machine');
  });
  g.restore();
});

test('a chat-only workspace forms a run the run-observability panel renders (no button run needed)', async () => {
  await withServer(async (url) => {
    await post(url, { message: 'Hand my rebooking to the specialist' }, 'chat-only');
    const r = await fetch(`${url}/api/run-observability`, { headers: { 'x-workspace': 'chat-only' } });
    assert.equal(r.status, 200, 'the chat\'s exchanges + gated call form a run; not "no run yet"');
    const j = await r.json();
    assert.ok(j.record, 'a record exists');
    assert.ok(JSON.stringify(j.record).includes('rebooking-specialist'), 'the chat\'s specialist appears in the record');
    // The stdout line and the event both exist: every row is one of the mock's own computed events.
    const runs = await (await fetch(`${url}/api/runs`, { headers: { 'x-workspace': 'chat-only' } })).json();
    assert.ok(runs.runs.some((x) => x.tool === 'exchange-1') && runs.runs.some((x) => x.tool === 'exchange-2'));
  });
});

test('real mode is reserved: the chat never calls a model in this lab and says so, and meta never carries a key', async () => {
  await withServer(async (url) => {
    // The lab's Real is reserved (config.js): no A2ALAB_REAL_* means the mode is mock no matter what
    // env vars exist, so the chat must answer from the interpreter — and even a key must not flip it.
    process.env.A2ALAB_ANTHROPIC_API_KEY = 'sk-test-not-a-real-key';
    try {
      const j = await (await post(url, { message: 'Hand my rebooking to the specialist' })).json();
      assert.equal(j.mode, 'mock', 'the lab has no live data path: the chat stays mock');
      const meta = await (await fetch(`${url}/api/chat/meta`)).json();
      assert.ok(!JSON.stringify(meta).includes('sk-test-not-a-real-key'), 'the key value never leaves the env');
    } finally { delete process.env.A2ALAB_ANTHROPIC_API_KEY; }
  });
});
