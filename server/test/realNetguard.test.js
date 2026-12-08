import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import { installNetguard, withRealNetwork, withRealRequest } from '../src/netguard.js';

test('Real requests permit only their exact origin, close every allowance on completion, and never redirect', async (t) => {
  const other = http.createServer((_req, res) => res.end('other')); await new Promise((r) => other.listen(0, '127.0.0.1', r));
  const redirect = http.createServer((_req, res) => { res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}/other` }); res.end(); });
  await new Promise((r) => redirect.listen(0, '127.0.0.1', r));
  const guard = installNetguard();
  t.after(async () => { guard.restore(); await new Promise((r) => redirect.close(r)); await new Promise((r) => other.close(r)); });
  await assert.rejects(fetch('https://other.invalid/path'), /network blocked/);
  await assert.rejects(dns.promises.lookup('other.invalid'), /network blocked/);
  const origin = `http://127.0.0.1:${redirect.address().port}`;
  const answer = await withRealNetwork([], () => withRealRequest(origin, async () => {
    assert.equal(await (await fetch(`${origin}/ok`, { redirect: 'manual' })).status, 302);
    await assert.rejects(fetch(`${origin}/`, { redirect: 'error' }), (e) => /network blocked|Redirect|unexpected redirect/i.test(e.message) || /network blocked|Redirect|unexpected redirect/i.test(e.cause?.message || ''));
    await assert.rejects(fetch(`http://127.0.0.1:${other.address().port}/other`), /network blocked/);
    assert.throws(() => net.connect({ host: '127.0.0.1', port: other.address().port }), /network blocked/, 'a raw socket cannot change ports on the configured host');
    return 'complete';
  }));
  assert.equal(answer, 'complete');
  // Inbound loopback stays reachable between operations, but a Real allowance does not
  // extend to a different local port.
  await withRealRequest('https://issuer.example', () => assert.rejects(fetch(`${origin}/ok`), /network blocked/));
  assert.equal((await installNetguard().attempts.filter((x) => x.startsWith('dns:'))).length, 1, 'no upstream call triggers an extra DNS lookup');
});

test('switching to Mock waits for in-flight operations then removes all allowances even after failure', async (t) => {
  const guard = installNetguard(); t.after(() => guard.restore());
  let release; const wait = new Promise((r) => { release = r; });
  let finished = false;
  const real = withRealNetwork(['https://issuer.example'], async () => { await wait; finished = true; throw new Error('upstream failed'); });
  const stop = withRealNetwork([], async () => true);
  await new Promise((r) => setImmediate(r));
  assert.equal(finished, false);
  release();
  await assert.rejects(real, /upstream failed/);
  await stop;
  await assert.rejects(fetch('https://issuer.example/as/token'), /network blocked/);
  await assert.rejects(dns.promises.lookup('issuer.example'), /network blocked/);
});
