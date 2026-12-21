import http from 'node:http';

const origins = new Set(['https://stellarzerolab.com', 'https://www.stellarzerolab.com']);
const base = '/api/full-orbit/live';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function reply(response, code, body, extraHeaders = {}) {
  response.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

export function createLiveHttp({ commit, maximumFee, store, slots, ledger, execute, reconcile, cooldownMs = 5000 }) {
  let busy = false;
  let nextRun = 0;
  let lastLedger = 0;
  let ledgerAt = 0;
  async function currentLedger(fresh = false) {
    if (fresh || !lastLedger || Date.now() - ledgerAt >= 15000) {
      lastLedger = await ledger();
      ledgerAt = Date.now();
    }
    return lastLedger;
  }

  const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 8000, requestTimeout: 10000 }, async (request, response) => {
    if (request.headers.origin && !origins.has(request.headers.origin)) {
      reply(response, 403, { error: 'origin_not_allowed' });
      return;
    }
    if (request.method === 'GET' && request.url === base + '/status') {
      try {
        const remaining = store.available(slots(), await currentLedger()).length;
        reply(response, 200, { mode: 'live-testnet', commit, maximumFee, remaining, busy, ready: remaining > 0 });
      } catch {
        reply(response, 503, { mode: 'live-testnet', error: 'testnet_unavailable' });
      }
      return;
    }
    if (request.method === 'GET' && request.url?.startsWith(base + '/receipt/')) {
      const runId = request.url.slice((base + '/receipt/').length);
      if (!uuid.test(runId)) {
        reply(response, 404, { error: 'not_found' });
        return;
      }
      let receipt = store.receipt(runId);
      if (!receipt) {
        reply(response, 404, { error: 'not_found' });
        return;
      }
      if (!receipt.receipt && receipt.transactionHash && !busy && store.pending(runId)) {
        busy = true;
        try {
          receipt = await reconcile(runId);
        } catch {
          // A recorded transaction can be reconciled later. The read-only
          // path cannot sign, resubmit or allocate a second payer.
        } finally {
          busy = false;
        }
      }
      const code = receipt.receipt ? 200 : receipt.transactionHash || (receipt.status === 'claimed' && busy) ? 202 : 503;
      reply(response, code, receipt);
      return;
    }
    if (request.url !== base + '/run') {
      reply(response, 404, { error: 'not_found' });
      return;
    }
    if (request.method !== 'POST') {
      reply(response, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
      return;
    }
    if (!origins.has(request.headers.origin)) {
      reply(response, 403, { error: 'origin_not_allowed' });
      return;
    }
    if (request.headers['transfer-encoding'] ||
        (request.headers['content-length'] && request.headers['content-length'] !== '0')) {
      reply(response, 400, { error: 'fixed_demo_accepts_no_input' }, { Connection: 'close' });
      return;
    }
    if (busy || Date.now() < nextRun) {
      reply(response, 429, { error: 'demo_busy' }, { 'Retry-After': '5' });
      return;
    }
    busy = true;
    let claimed;
    try {
      claimed = store.claim(slots(), await currentLedger(true));
      if (!claimed) {
        reply(response, 503, { error: 'pool_empty' });
        return;
      }
      // Return the run identifier before any long-running verification or
      // settlement. The browser polls this run only; no automatic resubmit.
      reply(response, 202, { mode: 'live-testnet', runId: claimed.runId, status: 'claimed', transactionHash: null });
      await execute(claimed);
    } catch (error) {
      console.error('Full Orbit live run failed', claimed?.runId, error.message);
      if (!response.headersSent) {
        reply(response, 503, { runId: claimed?.runId, error: 'live_verification_or_settlement_failed' });
      }
    } finally {
      busy = false;
      nextRun = Date.now() + cooldownMs;
    }
  });
  server.waitForIdle = async () => {
    while (busy) await new Promise(resolve => setTimeout(resolve, 250));
  };
  return server;
}
