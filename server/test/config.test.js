import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedFrom, modeFrom, realAvailableFrom } from '../src/config.js';

test('MODE defaults to Real when configured, else Mock; only mock/real accepted', () => {
  assert.equal(modeFrom({}), 'mock');
  assert.equal(modeFrom({ MODE: 'mock' }), 'mock');
  assert.throws(() => modeFrom({ MODE: 'real' }), /not present/, 'Real requested without configuration is refused, never a silent fallback');
  const realEnv = { A2ALAB_REAL_URL: 'e', A2ALAB_REAL_CLIENT_ID: 'i', A2ALAB_REAL_CLIENT_SECRET: 's' };
  assert.equal(modeFrom(realEnv), 'mock', 'partial Real settings never enable Real');
  assert.equal(modeFrom({ ...realEnv, MODE: 'mock' }), 'mock');
  assert.throws(() => modeFrom({ ...realEnv, MODE: 'real' }), /not present/);
  assert.equal(modeFrom({ A2ALAB_REAL_URL: 'https://i.example/token', A2ALAB_REAL_CLIENT_ID: 'i', A2ALAB_REAL_CLIENT_SECRET: 's', A2ALAB_REAL_SPECIALIST_CLIENT_ID: 's', A2ALAB_REAL_SPECIALIST_CLIENT_SECRET: 's', A2ALAB_REAL_SUBJECT_TOKEN: 't', A2ALAB_REAL_GENERALIST_AUDIENCE: 'a', A2ALAB_REAL_SPECIALIST_AUDIENCE: 'g', A2ALAB_REAL_GATEWAY_URL: 'https://g.example/a2a' }), 'real');
  for (const MODE of ['live', 'prod', 'Mock', 'x']) assert.throws(() => modeFrom({ ...realEnv, MODE }), /not available/, MODE);
});

test('realAvailableFrom checks presence of every required Real setting, never returns their values', () => {
  assert.equal(realAvailableFrom({}), false);
  assert.equal(realAvailableFrom({ A2ALAB_REAL_URL: 'e' }), false);
  assert.equal(realAvailableFrom({ A2ALAB_REAL_URL: 'e', A2ALAB_REAL_CLIENT_ID: 'i' }), false);
  assert.equal(realAvailableFrom({ A2ALAB_REAL_URL: 'e', A2ALAB_REAL_CLIENT_ID: 'i', A2ALAB_REAL_CLIENT_SECRET: 's' }), false);
  const complete = { A2ALAB_REAL_SPECIALIST_CLIENT_ID: 's', A2ALAB_REAL_SPECIALIST_CLIENT_SECRET: 's', A2ALAB_REAL_SUBJECT_TOKEN: 't', A2ALAB_REAL_GENERALIST_AUDIENCE: 'a', A2ALAB_REAL_SPECIALIST_AUDIENCE: 'g', A2ALAB_REAL_GATEWAY_URL: 'https://gateway.example/a2a' };
  assert.equal(realAvailableFrom({ ...complete, A2ALAB_REAL_URL: 'https://issuer.example/token', A2ALAB_REAL_CLIENT_ID: 'i', A2ALAB_REAL_CLIENT_SECRET: 's' }), true);
  assert.equal(modeFrom({ MODE: 'real', ...complete, A2ALAB_REAL_URL: 'https://issuer.example/token', A2ALAB_REAL_CLIENT_ID: 'i', A2ALAB_REAL_CLIENT_SECRET: 's' }), 'real');
});

test('hosted is only the exact string 1', () => {
  assert.equal(hostedFrom({}), false);
  assert.equal(hostedFrom({ A2ALAB_HOSTED: '1' }), true);
  for (const v of ['true', '0', 'yes', '']) assert.equal(hostedFrom({ A2ALAB_HOSTED: v }), false, v);
});
