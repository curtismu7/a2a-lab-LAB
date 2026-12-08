// Rule 19: Real when completely configured, otherwise Mock. The live toggle switches
// immediately; configured origins are temporarily allowed only around individual Real calls.
import { REAL_ENV_NAMES } from './real.js';

// Presence only. Validation happens before the server opens Real networking, never in a response containing values.
export function realAvailableFrom(env = process.env) {
  return REAL_ENV_NAMES.every((name) => Boolean(env[name]));
}

// The initial runtime mode. Hosted stays Mock; MODE selects the first source.
export function modeFrom(env = process.env) {
  if (env.MODE === undefined || env.MODE === '') return realAvailableFrom(env) ? 'real' : 'mock';
  const m = env.MODE;
  if (m !== 'mock' && m !== 'real') throw new Error(`MODE=${String(m).slice(0, 20)} is not available: this app has mock and real modes`);
  if (m === 'real' && !realAvailableFrom(env)) throw new Error('MODE=real requested but the Real configuration (A2ALAB_REAL_* env) is not present');
  return m;
}

// A2ALAB_HOSTED=1 marks the SE build: the Mock line of the modal says hosted simulation. It changes wording only, never behaviour.
export const hostedFrom = (env = process.env) => env.A2ALAB_HOSTED === '1';
