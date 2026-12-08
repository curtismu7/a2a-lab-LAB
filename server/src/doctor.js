// Preflight checks shared by `npm run doctor` and GET /api/health. Never prints a secret, needs no network.
// Each check: { id, level: 'pass' | 'info' | 'fail', detail }.
import { assertBindAllowed, bindHost, portProblem, scanHosts, scanKeys, DEFAULT_PORT, PORT_MIN, PORT_MAX } from './safety.js';
import { netguardSelfTest } from './netguard.js';
import { DEFAULT_CAST, VERTICALS, fillDeep, unfilled } from './cast.js';
import { buildStory, rawStory } from './story.js';
import { evaluateA2a, exchangeOne, exchangeTwo, createRegistry } from './a2a.js';
import { modeFrom, realAvailableFrom } from './config.js';
import { DIAGRAM_NAMES, buildDiagram } from './diagramData.js';

export async function runChecks({ env = process.env, cast = DEFAULT_CAST } = {}) {
  const checks = [];
  const add = (id, level, detail) => checks.push({ id, level, detail });

  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 26 ? 'pass' : 'fail', `v${process.versions.node} (need >= 26)`);

  try { add('mode', 'pass', `mode=${modeFrom(env)}${realAvailableFrom(env) ? ' (Real configured)' : ' (Mock only)'}${env.A2ALAB_HOSTED === '1' ? '; hosted build' : ''}`); }
  catch (e) { add('mode', 'fail', e.message); }

  try { add('bind', 'pass', `${assertBindAllowed(bindHost(env), env)}${env.A2ALAB_BIND ? ' (A2ALAB_BIND opt-in)' : ' (loopback)'}`); }
  catch (e) { add('bind', 'fail', e.message); }

  const port = env.PORT === undefined || env.PORT === '' ? DEFAULT_PORT : Number(env.PORT);
  const problem = portProblem(port);
  add('port-range', problem ? 'fail' : 'pass', problem || `${port} is inside ${PORT_MIN}-${PORT_MAX} and not reserved`);

  const raw = rawStory();
  const wrong = fillDeep(raw.scenarios, cast).filter((sc) => {
    const reg = createRegistry({});
    if (sc.registrySeeded === false) reg.set(cast.castSpecialist1, false);
    if (sc.generalist == null) return 'DENY' !== sc.expected; // no exchange possible
    const t1 = exchangeOne({ userSub: sc.user, generalistClientId: sc.generalist, scope: sc.scope });
    const t2 = sc.specialist == null ? t1 : exchangeTwo({ generalistToken: t1, specialistClientId: sc.specialist, scope: sc.scope });
    return evaluateA2a({ token: t2, registeredSpecialists: reg.all(), requiredScope: cast.castScope }).decision !== sc.expected;
  }).map((sc) => sc.id);
  add('scenarios', raw.scenarios.length >= 5 && !wrong.length ? 'pass' : 'fail', wrong.length ? `scenarios that do not give their expected decision: ${wrong.join(', ')}` : `${raw.scenarios.length} scenarios each give their expected decision`);
  const facts = raw.facts.filter((f) => !['measured', 'inferred', 'UNVERIFIED'].includes(f.status));
  add('facts-labelled', facts.length ? 'fail' : 'pass', facts.length ? 'a fact has no status label' : 'every fact is labelled measured, inferred or UNVERIFIED');
  let selectedMode = 'mock';
  try { selectedMode = env.A2ALAB_HOSTED === '1' ? 'mock' : modeFrom(env); } catch { /* the mode check above carries the actionable error */ }
  if (realAvailableFrom(env)) {
    try { (await import('./real.js')).realOriginsFrom(env); } catch (e) { add('real-endpoints', 'fail', e.message); }
  }

  const text = JSON.stringify([raw]);
  const holes = unfilled(text, DEFAULT_CAST);
  add('story-tokens', holes.length ? 'fail' : 'pass', holes.length ? `unfilled {{tokens}}: ${[...new Set(holes)].join(', ')}` : 'every {{cast}} token is filled');
  const badVert = Object.entries(VERTICALS).filter(([, v]) => unfilled(text, v).length).map(([k]) => k);
  add('verticals', badVert.length ? 'fail' : 'pass', badVert.length ? `verticals missing a token: ${badVert.join(', ')}` : `${Object.keys(VERTICALS).length} vertical packs fill every token`);

  const filled = JSON.stringify([buildStory(cast)]);
  const hosts = scanHosts(filled);
  add('story-hosts', hosts.length ? 'fail' : 'pass', hosts.length ? `non-reserved hosts: ${hosts.join(', ')}` : 'every host in the story and posture data is .invalid or .example');
  const keys = scanKeys(filled);
  add('story-keys', keys.length ? 'fail' : 'pass', keys.length ? 'key-looking values that are not sk-MOCK-' : 'no key-looking values in the story');
  // The diagram is diagram-studio/1 data; diagramData validated it on import, so reaching here means it is valid.
  add('diagrams', DIAGRAM_NAMES.every((n) => buildDiagram(cast, n).steps.length > 0) ? 'pass' : 'fail', `${DIAGRAM_NAMES.length} diagram-studio/1 diagram loads and validates`);

  const ng = await netguardSelfTest();
  add('netguard', ng.ok ? 'pass' : 'fail', ng.ok ? `blocked fetch, socket, socket-by-IP, dns lookup, dns resolve and udp to a non-loopback host (${ng.blocked}/6)` : ng.detail);

  add('tenant', 'pass', realAvailableFrom(env) ? `starts in ${selectedMode}: per-request configured token/card/gateway origins only; response evidence, no product-log reader` : 'mock: no tenant, no credentials, no outbound network');
  return checks;
}

export const allPassed = (checks) => checks.every((c) => c.level !== 'fail');
