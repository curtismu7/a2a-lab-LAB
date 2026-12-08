import { fileURLToPath } from 'node:url';
import { installNetguard } from './netguard.js';
import { startHttpServer, createApp } from './app.js';
import { allPassed, runChecks } from './doctor.js';
import { assertBindAllowed, bindHost, resolvePort } from './safety.js';
import { hostedFrom, modeFrom, realAvailableFrom } from './config.js';
import { realOriginsFrom } from './real.js';

installNetguard(); // before anything else can open a socket

try { process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url))); } catch { /* no .env */ }

const checks = await runChecks();
if (!allPassed(checks)) {
  for (const c of checks.filter((x) => x.level === 'fail')) console.error(`[a2a-lab] refusing to start: ${c.id}: ${c.detail}`);
  process.exit(1);
}
console.log(`[a2a-lab] starting in ${modeFrom()} mode`);
// Validate configured HTTPS endpoints before the runtime toggle offers Real. This never opens them.
if (realAvailableFrom() && !hostedFrom()) realOriginsFrom();
const host = assertBindAllowed(bindHost(), process.env);
const { url } = await startHttpServer({ port: resolvePort(), host, app: createApp({ hosted: hostedFrom(process.env) }) });
console.log(`[a2a-lab] lab at ${url} (loopback${realAvailableFrom() ? ', Mock/Real toggle: Real accesses configured origins only for each request' : ', Mock only — no outbound network'})`);
console.log(`[a2a-lab] health: ${url}api/health`);
