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
const api = '/api/full-orbit/live';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;

function setState(kind, text) {
  state.hidden = false;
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
  byId('current-receipt').hidden = true;
  for (const id of ['live-explorer', 'live-credit', 'pending-receipt']) byId(id).removeAttribute('href');
  byId('pending-receipt').hidden = true;
  byId('live-payment-details').textContent = '';
  byId('live-credit-details').textContent = '';
  byId('checks-status').hidden = false;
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
  const r = result?.receipt;
  const p = result?.proof;
  const plan = result?.model?.plan;
  const checks = result?.checks;
  if (result?.mode !== 'live-testnet' || !r || !p || !plan || !uuid.test(result.runId) ||
      !Array.isArray(result.discovery?.resources) || !result.discovery.resources.includes(result.discovery.selected) ||
      result.discovery.code !== 'search_completed' ||
      !hash.test(p.actionPlanHash) || !hash.test(p.policyCommitment) || !hash.test(p.journalDigest) ||
      !hash.test(r.hash) || !hash.test(r.requestDigest) || !hash.test(r.credit?.callDigest) ||
      !/^[0-9a-f]{40}$/.test(result.commit) ||
      result.model.label !== 'ContractInvoke' || !Number.isFinite(result.model.confidence) ||
      result.policyDecision !== 'approved' || result.approvalUsed !== true || result.exactVerify !== 'accepted' ||
      r.network !== 'stellar:testnet' || r.amount !== '50000000' ||
      !Number.isSafeInteger(r.ledger) || r.ledger <= 0 ||
      !Number.isSafeInteger(r.maxFee) || r.maxFee <= 0 ||
      !/^\d+$/.test(r.fee) || !/^\d+$/.test(r.feeBid) ||
      BigInt(r.fee) > BigInt(r.feeBid) || BigInt(r.feeBid) > BigInt(r.maxFee) ||
      r.credits !== 1 || r.credit?.credits !== 1 ||
      r.orderId !== 'full-orbit-run-' + result.runId || r.credit.requestId !== r.orderId ||
      plan.kind !== 'soroban_contract_invoke' || plan.function !== 'purchase_credits' ||
      plan.contract_id !== r.payer || plan.args?.amount !== r.amount || plan.args?.asset !== 'NCPT' ||
      plan.args?.recipient !== r.payTo ||
      !checks || checks.correct !== 'delivered' ||
      ['price', 'recipient', 'pending', 'resource', 'replay'].some(key => checks[key] !== 'blocked') ||
      !Number.isFinite(result.elapsedMs) || result.elapsedMs < 0) {
    throw new Error('Verification returned incomplete evidence.');
  }
  return r;
}

function renderResult(result) {
  const r = requireResult(result);
  const confidence = (result.model.confidence * 100).toFixed(2);
  passedStep('model', `ContractInvoke · ${confidence}% confidence · purchase matched`);
  passedStep('discovery', `Services found · ${result.discovery.resources.length} · order matched`);
  passedStep('policy', `Approved · policy version ${result.proof.policyVersion}`);
  passedStep('proof', 'Groth16 verified on Testnet · authorization used once');
  passedStep('payment', 'x402 exact settled · 5 NCPT on Testnet');
  passedStep('delivery', 'Confirmed settlement · one local credit delivered');
  outcome('price', 'Authorization blocked');
  outcome('recipient', 'Authorization blocked');
  outcome('pending', 'Access blocked');
  outcome('resource', 'Payment required');
  outcome('correct', '1 credit delivered', true);
  outcome('replay', '0 extra credits');
  byId('checks-status').textContent = 'All 6 checks verified';
  byId('pipeline-state').textContent = 'Verified';
  byId('agent-answer').hidden = false;
  byId('answer-text').textContent = 'One service credit received.';
  byId('order-id').textContent = r.orderId;
  byId('current-receipt').hidden = false;
  byId('live-explorer').href = `https://stellar.expert/explorer/testnet/tx/${r.hash}`;
  byId('live-credit').href = `${api}/receipt/${result.runId}`;
  byId('live-payment-details').textContent = `Alice received 5 NCPT · Ledger ${r.ledger.toLocaleString('en-US')} · Fee ${Number(r.fee).toLocaleString('en-US')} stroops`;
  byId('live-credit-details').textContent = `One credit · Order ${r.orderId}`;
  byId('pending-receipt').hidden = true;
  addEvidence('Run ID', result.runId);
  addEvidence('Source commit', result.commit);
  addEvidence('Elapsed time', `${result.elapsedMs} ms`);
  addEvidence('Model confidence', `${confidence}%`);
  addEvidence('Model plan', JSON.stringify(result.model.plan));
  addEvidence('Proof plan hash', result.proof.actionPlanHash);
  addEvidence('Proof journal digest', result.proof.journalDigest);
  addEvidence('Policy commitment', result.proof.policyCommitment);
  addEvidence('Exact paid call digest', r.credit.callDigest);
  addEvidence('Settlement request digest', r.requestDigest);
  addEvidence('Contract payer', r.payer);
  addEvidence('Fee sponsor', r.sponsor);
  addEvidence('Local service credit', JSON.stringify(r.credit));
  addEvidence('Transaction hash', r.hash);
  byId('evidence').hidden = false;
  setState('passed', 'Testnet payment confirmed');
  byId('elapsed').textContent = `${(result.elapsedMs / 1000).toFixed(1)} s`;
}

async function checkStatus() {
  try {
    const response = await fetch(api + '/status', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok || result.mode !== 'live-testnet' || !/^[0-9a-f]{40}$/.test(result.commit) || result.ready !== true) throw new Error();
  } catch {
    if (state.hidden) byId('runner-warning').hidden = false;
  }
}

button.addEventListener('click', async () => {
  byId('runner-warning').hidden = true;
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
    const response = await fetch(api + '/run', {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (response.status === 429) throw new Error('Another purchase is running. Please retry shortly.');
    const initial = await response.json();
    if (initial.error === 'pool_empty') throw new Error('Prepared Testnet authorizations are temporarily unavailable.');
    if (!response.ok || response.status !== 202 || !uuid.test(initial.runId)) throw new Error('The Testnet run could not start.');
    const receiptUrl = `${api}/receipt/${initial.runId}`;
    byId('pending-receipt').href = receiptUrl;
    byId('pending-receipt').hidden = false;
    setState('running', 'Waiting for Testnet confirmation');
    let result;
    while (!result) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      const status = await fetch(receiptUrl, { cache: 'no-store', signal: controller.signal });
      const data = await status.json();
      if (status.status === 200) result = data;
      else if (status.status !== 202) throw new Error('This run did not produce a verified receipt.');
    }
    clearInterval(clock);
    renderResult(result);
  } catch (error) {
    byId('pipeline-state').textContent = 'Unavailable';
    byId('checks-status').textContent = 'No verified result for this run';
    setState('failed', error.name === 'AbortError' ? 'Confirmation is taking longer. Inspect this run’s payment status.' : error.message);
    byId('elapsed').textContent = '';
  } finally {
    clearInterval(clock);
    clearTimeout(timeout);
    button.disabled = false;
    button.classList.remove('running');
    byId('run-label').textContent = 'Run Testnet demo';
  }
});

checkStatus();
