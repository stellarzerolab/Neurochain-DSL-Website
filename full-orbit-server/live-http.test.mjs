import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createLiveHttp } from './live-http.mjs';

test('bodyless live runs have distinct identities and read-only receipt polling', async () => {
  const rows = new Map();
  const slots = [{ payer: 'first' }, { payer: 'second' }];
  const used = new Set();
  const store = {
    available: all => all.filter(slot => !used.has(slot.payer)),
    claim(all) {
      const slot = this.available(all)[0];
      if (!slot) return null;
      used.add(slot.payer);
      const runId = randomUUID();
      rows.set(runId, { runId, status: 'claimed', transactionHash: null });
      return { runId, slot };
    },
    receipt: id => rows.get(id) ?? null,
    pending: () => null,
  };
  let release;
  const server = createLiveHttp({
    commit: 'a'.repeat(40),
    maximumFee: 150000,
    store,
    slots: () => slots,
    ledger: async () => 42,
    cooldownMs: 0,
    async execute({ runId, slot }) {
      await new Promise(resolve => { release = resolve; });
      rows.set(runId, { runId, receipt: { hash: slot.payer, credits: 1 } });
    },
    reconcile: async () => { throw new Error('unexpected reconciliation'); },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}/api/full-orbit/live`;
  const headers = { origin: 'https://stellarzerolab.com' };
  const post = options => fetch(root + '/run', { method: 'POST', headers, ...options });
  try {
    assert.equal((await post({ headers: { origin: 'https://example.com' } })).status, 403);
    assert.equal((await post({ body: 'custom purchase' })).status, 400);
    assert.equal((await fetch(root + '/run')).status, 405);
    const first = await post();
    assert.equal(first.status, 202);
    const firstId = (await first.json()).runId;
    assert.equal((await post()).status, 429);
    assert.equal((await fetch(root + '/receipt/' + firstId)).status, 202);
    release();
    await server.waitForIdle();
    assert.equal((await fetch(root + '/receipt/' + firstId)).status, 200);
    const second = await post();
    const secondId = (await second.json()).runId;
    assert.notEqual(firstId, secondId);
    release();
    await server.waitForIdle();
    const a = await (await fetch(root + '/receipt/' + firstId)).json();
    const b = await (await fetch(root + '/receipt/' + secondId)).json();
    assert.notEqual(a.receipt.hash, b.receipt.hash);
    assert.equal(a.receipt.credits, 1);
    assert.equal(b.receipt.credits, 1);
    const exhausted = await post();
    assert.equal(exhausted.status, 503);
    assert.equal((await exhausted.json()).error, 'pool_empty');
    assert.equal((await fetch(root + '/receipt/invalid')).status, 404);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
