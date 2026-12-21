import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLiveHttp } from './live-http.mjs';

const release = process.env.NC_FULL_ORBIT_RELEASE_DIR;
const commit = process.env.NC_FULL_ORBIT_COMMIT;
const model = process.env.NC_FULL_ORBIT_MODEL;
const cli = process.env.NC_FULL_ORBIT_CLI;
const bazaar = process.env.NC_FULL_ORBIT_BAZAAR_BIN;
const pool = process.env.NC_FULL_ORBIT_POOL;
const journalPath = process.env.NC_FULL_ORBIT_LIVE_JOURNAL;
const socket = process.env.NC_FULL_ORBIT_LIVE_SOCKET;
const maximumFee = Number(process.env.NC_FULL_ORBIT_LIVE_FEE_CAP);
for (const path of [release, model, cli, bazaar, pool, journalPath, socket]) {
  assert.ok(path && isAbsolute(path), 'expected an explicit absolute service path');
}
assert.ok(/^[0-9a-f]{40}$/.test(commit));
assert.ok(socket.endsWith('.sock'));
assert.ok(Number.isInteger(maximumFee) && maximumFee > 0);
assert.equal(execFileSync('git', ['-C', release, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), commit);

function slots() {
  assert.ok(lstatSync(pool).isFile(), 'expected an operator-owned pool manifest');
  const manifest = JSON.parse(readFileSync(pool, 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.network, 'stellar:testnet');
  assert.equal(manifest.maximumFee, maximumFee);
  assert.ok(Array.isArray(manifest.slots));
  const seen = new Set();
  for (const slot of manifest.slots) {
    assert.match(slot.payer, /^C[A-Z2-7]{55}$/);
    assert.match(slot.payerSalt, /^[0-9a-f]{64}$/);
    assert.ok(Number.isInteger(slot.validUntil) && slot.validUntil > 0 && slot.validUntil <= 0xffff_ffff);
    assert.equal(slot.proof.schema_version, 1);
    assert.match(slot.proof.journal_digest_hex, /^[0-9a-f]{64}$/);
    assert.ok(!seen.has(slot.payer), 'duplicate payer in pool');
    seen.add(slot.payer);
  }
  return manifest.slots;
}

slots();
const load = path => import(pathToFileURL(resolve(release, path)).href);
const { FullOrbitLiveStore } = await load('services/x402-stellar-facilitator/scripts/full-orbit-live-store.mjs');
const { createTestnetFeeSponsor, runLiveCredit, reconcileLiveCredit, testnetLedger } =
  await load('services/x402-stellar-facilitator/scripts/full-orbit-live-run.mjs');
const store = new FullOrbitLiveStore(journalPath);
const sponsorKeypair = await createTestnetFeeSponsor();
console.info('Dedicated Testnet fee sponsor', sponsorKeypair.publicKey());
for (const runId of store.pendingRunIds()) {
  try { await reconcileLiveCredit(store, runId, commit); }
  catch { console.warn('Pending receipt requires reconciliation', runId); }
}
const server = createLiveHttp({
  commit, maximumFee, store, slots, ledger: testnetLedger,
  execute: ({ runId, slot }) => runLiveCredit({ runId, slot, maximumFee, sponsorKeypair, cli, model, commit, store }),
  reconcile: runId => reconcileLiveCredit(store, runId, commit),
});
server.keepAliveTimeout = 5000;
server.listen(socket, () => {
  chmodSync(socket, 0o660);
  console.info('Full Orbit live Testnet demo ready', commit);
});
process.once('SIGTERM', () => server.close(async () => {
  await server.waitForIdle();
  store.close();
  process.exit(0);
}));
