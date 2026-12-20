import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const release = process.env.NC_FULL_ORBIT_RELEASE_DIR;
const commit = process.env.NC_FULL_ORBIT_COMMIT;
const model = process.env.NC_FULL_ORBIT_MODEL;
assert.ok(release && isAbsolute(release) && /^[0-9a-f]{40}$/.test(commit));
assert.ok(model && isAbsolute(model));

// The web process must start this worker in a new network namespace.
const interfaces = execFileSync('ip', ['-o', 'link', 'show'], { encoding: 'utf8' }).trim().split('\n');
assert.equal(interfaces.length, 1, 'Expected one network interface');
assert.match(interfaces[0], /^\d+: lo:/, 'Expected only loopback');
assert.equal(execFileSync('git', ['-C', release, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), commit);

const load = path => import(pathToFileURL(resolve(release, path)).href);
const { runChecks, readRun, runFullOrbitChain, readChain } = await load('hackathons/stellar-full-orbit/demo.mjs');
const { readCreditReceipt } = await load('hackathons/stellar-full-orbit/testnet-credit-receipt.mjs');

// Independently classify the same exact contract call using the real Stellar
// model and compiled CLI. Full Orbit evaluates the scripted call's policy and
// proof through its own coordinator; this check requires the model's plan to agree.
const payer = 'CDLFA6FCYHI7RN3MMTQJV5TUKEYECQJAUE74HD5ZJM4NXMHCN4OJLZ2P';
const args = { amount: '50000000', asset: 'aaa', recipient: 'GCAL4PIFKWOIFO6YT4T7TSSES7SJCWV7HN7XAUTNFFSGQK74RFUSAJBX' };
const prompt = `Invoke contract ${payer} function purchase_credits args=${JSON.stringify(args)}`;
const modelRun = spawnSync(resolve(release, 'target/release/neurochain-stellar'), [
  '--intent-model', model, '--intent-text', prompt, '--no-flow',
], { cwd: release, encoding: 'utf8', timeout: 30000, maxBuffer: 128 * 1024 });
if (modelRun.error) throw modelRun.error;
assert.equal(modelRun.status, 0, 'ONNX plan-only command failed');
const jsonStart = modelRun.stdout.search(/(?:^|\n)\{/);
assert.ok(jsonStart >= 0, 'ONNX ActionPlan missing');
const plan = JSON.parse(modelRun.stdout.slice(jsonStart).trim());
assert.equal(plan.source, 'intent_stellar');
assert.deepEqual(plan.actions, [{
  kind: 'soroban_contract_invoke', contract_id: payer, function: 'purchase_credits', args,
}]);
const confidence = plan.warnings.find(line => line.startsWith('intent_info: label=ContractInvoke '))?.match(/score=([0-9.]+) threshold=([0-9.]+)/);
assert.ok(confidence && Number(confidence[1]) >= Number(confidence[2]), 'Model classification rejected');

const transfer = readRun(runChecks());
const chain = readChain(runFullOrbitChain());
assert.deepEqual({ amount: chain.amount, asset: chain.assetSymbol, recipient: chain.payTo }, args);
const receipt = await readCreditReceipt();

// Return bounded public evidence. All fields are produced by actual checks
// above against the requested, prebuilt source release.
console.log(JSON.stringify({
  commit, model: { label: 'ContractInvoke', confidence: Number(confidence[1]), plan: plan.actions[0] },
  transfer, chain,
  receipt: {
    hash: receipt.settlement.transactionHash, ledger: receipt.settlement.ledger,
    fee: receipt.feeChargedStroops, amount: receipt.amount, orderId: receipt.delivery.credit.requestId,
    credits: receipt.delivery.credit.credits,
  },
}));
