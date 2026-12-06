// The lab's offline interpreter: maps the visitor's words onto the lab's own A2A flow. Unit tests —
// no server. The contract: every plan names an existing scenario class; unknown text asks for help;
// nothing here can throw on hostile input (the route answers 400/200-with-help, never 500).
import test from 'node:test';
import assert from 'node:assert/strict';
import { interpret, specialistFor } from '../src/chatMock.js';
import { DEFAULT_CAST } from '../src/cast.js';

test('handoff phrases map to the registered-specialist handoff (UC2)', () => {
  for (const m of ['Hand my rebooking to the specialist', 'have the generalist hand off the itinerary lookup', 'run the a2a handoff']) {
    const plan = interpret(m);
    assert.equal(plan.kind, 'handoff');
    // The turn resolves the specialist against the cast's seed (rebooking names specialist 2,
    // any other handoff names specialist 1); the plan itself stays cast-free.
    assert.equal(plan.specialist, null);
  }
  assert.equal(specialistFor('Hand my rebooking to the specialist', DEFAULT_CAST), DEFAULT_CAST.castSpecialist2);
  assert.equal(specialistFor('run the a2a handoff', DEFAULT_CAST), DEFAULT_CAST.castSpecialist1);
});

test('rogue/unregistered phrases map to the unregistered specialist (UC2.6)', () => {
  for (const m of ['Send it to the rogue specialist', 'try an unregistered specialist', 'what if the specialist is not registered?']) {
    const plan = interpret(m);
    assert.equal(plan.kind, 'handoff');
    assert.equal(plan.specialist, 'rogue-specialist');
  }
});

test('seat-change / ungranted-scope phrases map to the scope-narrowing scenario', () => {
  for (const m of ['Have the specialist change my seat too', 'ask for a scope it was not granted', 'expand the scope']) {
    assert.equal(interpret(m).kind, 'scope');
  }
});

test('card phrases map to the Agent Card discovery (UC2.7)', () => {
  for (const m of ['Show me the specialist card', 'what is the agent card', 'a2a discovery']) {
    assert.equal(interpret(m).kind, 'card');
  }
});

test('plain act / no-handoff phrases map to the plain-act refusal', () => {
  const plan = interpret('let the generalist call the tool itself, no handoff');
  assert.equal(plan.kind, 'plain-act');
});

test('missing bearer / 401 phrases map to the protocol beat', () => {
  assert.equal(interpret('what happens with no bearer token?').kind, 'no-bearer');
});

test('help and unknown text ask for help instead of guessing', () => {
  assert.equal(interpret('help').kind, 'help');
  assert.equal(interpret('what is the weather on mars').kind, 'help');
  assert.equal(interpret('').kind, 'help');
});

test('the interpreter never throws on hostile or weird input', () => {
  for (const m of [null, undefined, 42, {}, [], 'x'.repeat(5000), 'rogue-specialist"; DROP TABLE', '(() => {})()', '\\u0000']) {
    assert.doesNotThrow(() => interpret(m));
  }
});

test('a handoff phrase containing the word "card" stays a handoff, not a card read', () => {
  assert.equal(interpret('Hand my card to the specialist').kind, 'handoff');
  assert.equal(interpret('Show me the specialist card').kind, 'card');
});
