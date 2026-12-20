'use strict';

const byId = id => document.getElementById(id);
const button = byId('run-demo');
const state = byId('run-state');
const steps = [...document.querySelectorAll('.pipeline li')];
const outcomes = [...document.querySelectorAll('[data-outcome]')];
const descriptions = Object.fromEntries(steps.map(step => {
  const key = step.dataset.step;
  return [key, byId('step-' + key).textContent];
}));
const expectedReceipt = 'ea89bf7901e456ba77a064e966d8d81369cc15ef7d8fe15e5f4c772f7a219792';

function setState(kind, text) {
  state.className = 'run-state' + (kind ? ' ' + kind : '');
  byId('state-text').textContent = text;
}

function resetResults() {
  for (const step of steps) {
    step.classList.remove('passed');
    byId('step-' + step.dataset.step).textContent = descriptions[step.dataset.step];
  }
  for (const outcome of outcomes) {
    outcome.className = 'outcome-result';
    outcome.textContent = 'Awaiting run';
  }
  byId('agent-answer').hidden = true;
  byId('answer-text').textContent = '';
  byId('order-id').textContent = '';
  byId('evidence').hidden = true;
  byId('evidence').open = false;
  byId('evidence-record').replaceChildren();
  byId('checks-status').textContent = 'Verification in progress';
}

function passedStep(key, message) {
  const step = steps.find(item => item.dataset.step === key);
  step.classList.add('passed');
  byId('step-' + key).textContent = message;
}

function outcome(key, text, delivered = false) {
  const element = outcomes.find(item => item.dataset.outcome === key);
  element.textContent = text;
  element.classList.add(delivered ? 'delivered' : 'blocked');
}

function addEvidence(label, value) {
  const pair = document.createElement('div');
  const term = document.createElement('dt');
  const description = document.createElement('dd');
  term.textContent = label;
  description.textContent = value;
  pair.append(term, description);
  byId('evidence-record').append(pair);
}

function requireResult(result) {
  const c = result?.chain;
  if (!c || !result.model?.plan || !result.receipt || !result.runId ||
      !Array.isArray(c.agent?.discoveredResources) || !c.agent.discoveredResources.length ||
      !c.localCredit?.requestId ||
      !c.actionPlanHash || !c.proofPlanHash || !c.policyCommitment || !c.callDigest || !c.paymentRequestDigest ||
      !/^[0-9a-f]{40}$/.test(result.commit) ||
      result.model.label !== 'ContractInvoke' || !Number.isFinite(result.model.confidence) ||
      c.agent?.searchCode !== 'search_completed' || c.agent?.unpaidCode !== 'payment_required' ||
      c.policyDecision !== 'approved' || c.proofVerification !== 'soroban_sdk_verified' ||
      c.approvalUsed !== true || c.exactVerify !== 'accepted' || c.settlement !== 'simulated_success' ||
      c.grants !== 1 || c.deliveries !== 1 || c.networkCalls !== 0 ||
      c.agent?.result?.credit?.credits !== 1 || c.localCredit?.credits !== 1 ||
      c.agent.result.credit.requestId !== c.localCredit.requestId ||
      c.changedPrice !== 'proof_binding_rejected' || c.changedRecipient !== 'policy_blocked' ||
      c.pending !== 'settlement_pending' || c.wrongResource !== 'payment_required' ||
      c.replay !== 'access_replay_blocked' || c.agent.concurrentReplay?.code !== 'access_replay_blocked' ||
      result.receipt.hash !== expectedReceipt || result.receipt.credits !== 1 ||
      !Number.isFinite(result.elapsedMs) || result.elapsedMs < 0) {
    throw new Error('Verification returned incomplete evidence.');
  }
  return c;
}

function renderResult(result) {
  const c = requireResult(result);
  const confidence = (result.model.confidence * 100).toFixed(2);
  passedStep('model', `ContractInvoke · ${confidence}% confidence · purchase matched`);
  passedStep('discovery', `Services found · ${c.agent.discoveredResources.length} · order matched`);
  passedStep('policy', `Approved · policy version ${c.policyVersion}`);
  passedStep('proof', 'Groth16 verified by Soroban SDK · authorization used once');
  passedStep('payment', 'Exact verifier accepted the authorized transfer');
  passedStep('delivery', 'Simulated settlement confirmed · one local credit delivered');
  outcome('price', 'Proof binding rejected');
  outcome('recipient', 'Policy blocked');
  outcome('pending', 'Access blocked');
  outcome('resource', 'Payment required');
  outcome('correct', '1 credit delivered', true);
  outcome('replay', '0 extra credits');
  byId('checks-status').textContent = 'All 6 checks verified';
  byId('pipeline-state').textContent = 'Verified';
  byId('agent-answer').hidden = false;
  byId('answer-text').textContent = 'One service credit received.';
  byId('order-id').textContent = c.localCredit.requestId;
  byId('release-label').textContent = `Offline runner · ${result.commit.slice(0, 7)}`;
  addEvidence('Run ID', result.runId);
  addEvidence('Source commit', result.commit);
  addEvidence('Elapsed time', `${result.elapsedMs} ms`);
  addEvidence('Model confidence', `${confidence}%`);
  addEvidence('Model plan', JSON.stringify(result.model.plan));
  addEvidence('ActionPlan hash', c.actionPlanHash);
  addEvidence('Proof plan hash', c.proofPlanHash);
  addEvidence('Policy commitment', c.policyCommitment);
  addEvidence('Exact paid call digest', c.callDigest);
  addEvidence('Payment request digest', c.paymentRequestDigest);
  addEvidence('Local service credit', JSON.stringify(c.localCredit));
  addEvidence('Access grants / deliveries', `${c.grants} / ${c.deliveries}`);
  addEvidence('Network calls in the offline workflow', String(c.networkCalls));
  addEvidence('Verified historical Testnet receipt', result.receipt.hash);
  byId('evidence').hidden = false;
  setState('passed', `Verified · ${c.networkCalls} external calls by the agent`);
  byId('elapsed').textContent = `${(result.elapsedMs / 1000).toFixed(1)} s`;
}

async function checkStatus() {
  try {
    const response = await fetch('/api/full-orbit/status', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok || result.mode !== 'isolated-offline' || !/^[0-9a-f]{40}$/.test(result.commit)) throw new Error();
    byId('release-label').textContent = `Offline runner · ${result.commit.slice(0, 7)}`;
  } catch {
    byId('release-label').textContent = 'Offline runner unavailable. You can retry.';
  }
}

button.addEventListener('click', async () => {
  button.disabled = true;
  button.classList.add('running');
  byId('run-label').textContent = 'Verifying purchase…';
  byId('pipeline-state').textContent = 'Running';
  resetResults();
  setState('running', 'Executing on server');
  const started = performance.now();
  byId('elapsed').textContent = '0.0 s';
  const clock = setInterval(() => {
    byId('elapsed').textContent = `${((performance.now() - started) / 1000).toFixed(1)} s`;
  }, 250);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 100000);
  try {
    const response = await fetch('/api/full-orbit/run', {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (response.status === 429) throw new Error('Another verification is running. Please retry shortly.');
    if (!response.ok) throw new Error('The offline run failed. Please retry.');
    const result = await response.json();
    clearInterval(clock);
    renderResult(result);
  } catch (error) {
    byId('pipeline-state').textContent = 'Unavailable';
    byId('checks-status').textContent = 'No verified result for this run';
    setState('failed', error.name === 'AbortError' ? 'The run timed out. Please retry.' : error.message);
    byId('elapsed').textContent = '';
  } finally {
    clearInterval(clock);
    clearTimeout(timeout);
    button.disabled = false;
    button.classList.remove('running');
    byId('run-label').textContent = 'Run offline demo';
  }
});

checkStatus();
