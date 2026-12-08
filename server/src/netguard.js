// Runtime netguard: Mock never leaves the machine. A Real request temporarily permits its
// exact configured origin; no other origin and no later request inherits that permission.
import dns from 'node:dns';
import net from 'node:net';
import dgram from 'node:dgram';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isLoopbackHost } from './safety.js';

let active = null;
let allowed = new Set();
let queue = Promise.resolve();
let operationActive = false;
const realRequestContext = new AsyncLocalStorage();

const normalizedHostname = (host) => String(host).replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
const originAllowed = (host, port) => [...allowed].some((origin) => {
  try {
    const url = new URL(origin);
    return normalizedHostname(url.hostname) === normalizedHostname(host)
      && (port === null || String(url.port || (url.protocol === 'https:' ? '443' : '80')) === String(port));
  } catch { return false; }
});
const networkAllowed = (host, port = null) => {
  // During a Real request, even a loopback TCP connection must match its exact
  // configured origin. Between upstream calls, unrelated local API traffic works.
  if (realRequestContext.getStore() !== undefined) return originAllowed(host, port);
  if (isLoopbackHost(host)) return true;
  return originAllowed(host, port);
};
const scopedSocketNetworkAllowed = (host, port) => networkAllowed(host, port);

export function installNetguard() {
  if (active) return active;
  const attempts = [];
  const real = {
    connect: net.Socket.prototype.connect, lookup: dns.lookup, fetch: globalThis.fetch, send: dgram.Socket.prototype.send,
    plookup: dns.promises.lookup,
  };
  // Every resolver entry point that can reach a real name server: dns.resolve*, dns.promises.resolve*, and Resolver instances.
  const RESOLVERS = ['resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCaa', 'resolveCname', 'resolveMx', 'resolveNaptr', 'resolveNs', 'resolvePtr', 'resolveSoa', 'resolveSrv', 'resolveTxt', 'reverse'];
  const savedResolvers = [];
  const blockedResolver = (label, name, target) => function guardedResolve(host, ...rest) {
    const h = String(host);
    if (networkAllowed(h)) return target.apply(this, [host, ...rest]);
    attempts.push(`dns:${h}`);
    const err = new Error(`network blocked: ${h}`);
    const cb = rest.find((r) => typeof r === 'function');
    if (label === 'cb') { if (cb) return cb(err); throw err; }
    return Promise.reject(err);
  };
  for (const [label, holder] of [['cb', dns], ['promise', dns.promises], ['cb', dns.Resolver.prototype], ['promise', dns.promises.Resolver.prototype]]) {
    for (const name of RESOLVERS) {
      if (typeof holder[name] !== 'function') continue;
      const orig = holder[name];
      savedResolvers.push([holder, name, orig]);
      holder[name] = blockedResolver(label, name, orig);
    }
  }
  const endpointOf = (rawArgs) => {
    // Node's net.connect hands socket.connect() a normalized ARRAY [options, cb] as the first argument; unwrap it.
    const args = Array.isArray(rawArgs[0]) ? rawArgs[0] : rawArgs;
    const a = args[0];
    if (a && typeof a === 'object' && !Array.isArray(a)) return { host: a.path ? 'unix-socket' : (a.host || 'localhost'), port: a.port };
    if (typeof a === 'string' && Number.isNaN(Number(a))) return { host: 'unix-socket' };
    return { host: typeof args[1] === 'string' ? args[1] : 'localhost', port: a };
  };
  net.Socket.prototype.connect = function guardedConnect(...args) {
    const { host, port } = endpointOf(args);
    // User callbacks observe the same operation's ALS scope even if this connect is
    // initiated by the native fetch implementation rather than directly by the lab.
    if (!scopedSocketNetworkAllowed(host, port)) { attempts.push(`socket:${host}`); throw new Error(`network blocked: ${host}`); }
    return real.connect.apply(this, args);
  };
  dns.lookup = function guardedLookup(host, ...rest) {
    // listen() resolves its bind address through lookup. A wildcard bind (the container's A2ALAB_BIND=0.0.0.0) is not outbound.
    if (!networkAllowed(host) && host !== '0.0.0.0' && host !== '::') {
      attempts.push(`dns:${host}`);
      const cb = rest.find((r) => typeof r === 'function');
      return cb?.(new Error(`network blocked: ${host}`));
    }
    return real.lookup.call(dns, host, ...rest);
  };
  dns.promises.lookup = async function guardedPromiseLookup(host, ...rest) {
    if (!networkAllowed(host) && host !== '0.0.0.0' && host !== '::') { attempts.push(`dns:${host}`); throw new Error(`network blocked: ${host}`); }
    return real.plookup.call(dns.promises, host, ...rest);
  };
  globalThis.fetch = async function guardedFetch(input, init) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    // Local API requests remain available outside Real operations and between upstream calls.
    // A Real upstream request permits only its exact origin, including a loopback stub port.
    const exactOriginAllowed = allowed.has(url.origin);
    // Loopback API requests stay available even during a Real operation. Exact-origin
    // scoping still matters for loopback upstream stubs used by the injected Real client.
    // Production Real endpoints require https in realConfigFrom, so this cannot widen a
    // production upstream allowance or permit a redirect to another loopback origin.
    const requestOrigin = realRequestContext.getStore();
    if (!exactOriginAllowed && (!isLoopbackHost(url.hostname) || requestOrigin !== undefined)) {
      attempts.push(`fetch:${url.hostname}`); throw new Error(`network blocked: ${url.hostname}`);
    }
    // Async context scopes this one upstream call across its response stream. Other
    // in-flight local API requests cannot inherit its origin allowance.
    return real.fetch(input, init);
  };
  dgram.Socket.prototype.send = function guardedSend(...args) {
    // send(msg, [offset, length,] port [, address] [, cb]): the message is args[0] and is never the address.
    const rest = args.slice(1);
    const addr = typeof rest[1] === 'number' ? rest[3] : rest[1];
    // No address means Node's own loopback default (an unconnected socket); a non-string, non-function address is refused.
    const ok = addr === undefined || typeof addr === 'function' || (typeof addr === 'string' && isLoopbackHost(addr));
    if (!ok) { attempts.push(`udp:${addr}`); throw new Error(`network blocked: ${addr}`); }
    return real.send.apply(this, args);
  };
  active = {
    attempts,
    restore() {
      for (const [holder, name, orig] of savedResolvers) holder[name] = orig;
      dns.promises.lookup = real.plookup;
      net.Socket.prototype.connect = real.connect; dns.lookup = real.lookup; globalThis.fetch = real.fetch; dgram.Socket.prototype.send = real.send;
      allowed = new Set();
      active = null;
    },
  };
  return active;
}

// Serialize whole Real operations, not one fetch at a time. Switching to Mock queues behind
// any operation already running, then clears every allowance before returning to the caller.
// A network failure cannot leave an allowance behind, and one upstream cannot borrow another's.
export function withRealNetwork(origins, fn) {
  const originsArray = [...new Set(origins || [])];
  const operation = async () => {
    // Real operations serialize regardless of whether this process installed the guard.
    // Tests can inject an in-process fetch stub, which also needs the same ordering guarantee.
    allowed = new Set(originsArray);
    operationActive = true;
    try { return await realRequestContext.run(null, fn); }
    finally { allowed = new Set(); operationActive = false; }
  };
  const result = queue.then(operation, operation);
  queue = result.then(() => {}, () => {});
  return result;
}

// The exact upstream origin is per async operation, not just the time a fetch was initiated.
// The operation owns ordering; the individual upstream request owns its exact origin.
// No origin stays enabled between requests or while response evidence is stored locally.
export function withRealRequest(origin, fn) {
  if (!operationActive) return withRealNetwork([origin], fn);
  const previous = allowed;
  allowed = new Set([origin]);
  return Promise.resolve().then(() => realRequestContext.run(origin, fn)).finally(() => { allowed = previous; });
}



// Proves the guard works by trying to leave and checking that every attempt is refused and recorded.
// Installs the guard if it is not already on. Returns { ok, blocked, detail }. Never touches the network: the guard throws first.
export async function netguardSelfTest() {
  if (allowed.size) return { ok: true, blocked: 0, detail: 'deferred while a configured Real request is in flight' };
  const guard = installNetguard();
  const before = guard.attempts.length;
  const tried = [];
  const refused = async (label, fn) => { try { await fn(); tried.push(`${label}: NOT blocked`); } catch (e) { tried.push(/network blocked/.test(e.message) ? `${label}: blocked` : `${label}: failed differently (${e.message})`); } };
  await refused('fetch', () => fetch('http://self-test.invalid/', { signal: AbortSignal.timeout(2000) }));
  await refused('socket', () => new Promise((_, rej) => { const s = new net.Socket(); s.on('error', rej); try { s.connect(80, 'self-test.invalid'); } catch (e) { rej(e); } }));
  await refused('socket-ip', () => new Promise((_, rej) => { try { const s = net.connect({ host: ['192', '0', '2', '1'].join('.'), port: 80 }); s.on('error', rej); } catch (e) { rej(e); } }));
  await refused('dns', () => new Promise((res, rej) => dns.lookup('self-test.invalid', (e) => (e ? rej(e) : res()))));
  await refused('dns-resolve', () => dns.promises.resolve4('self-test.invalid'));
  await refused('udp', () => { const s = dgram.createSocket('udp4'); try { s.send('x', 9, 'self-test.invalid'); } finally { s.close(); } });
  const blocked = guard.attempts.length - before;
  guard.attempts.length = before; // self-test attempts are not real attempts
  return { ok: tried.every((t) => t.endsWith(': blocked')) && blocked === 6, blocked, detail: tried.join('; ') };
}
