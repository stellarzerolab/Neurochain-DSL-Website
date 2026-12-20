import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync } from 'node:fs';
import http from 'node:http';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const release = process.env.NC_FULL_ORBIT_RELEASE_DIR;
const commit = process.env.NC_FULL_ORBIT_COMMIT;
const model = process.env.NC_FULL_ORBIT_MODEL;
const socket = process.env.NC_FULL_ORBIT_SOCKET;
assert.ok(release && isAbsolute(release) && /^[0-9a-f]{40}$/.test(commit));
assert.ok(model && isAbsolute(model));
assert.ok(socket && isAbsolute(socket) && socket.endsWith('.sock'));
const maxOutput = 512 * 1024;
const timeoutMs = 90000;
const cooldownMs = 5000;
const origins = new Set(['https://stellarzerolab.com', 'https://www.stellarzerolab.com']);
const worker = fileURLToPath(new URL('worker.mjs', import.meta.url));

let active;
let nextRun = 0;

function reply(response, code, body, extraHeaders = {}) {
  response.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

function runWorker() {
  return new Promise((resolve, reject) => {
    // Fixed executable and arguments. No request parameter reaches the worker.
    const child = spawn('/usr/bin/unshare', ['-Urn', '--', process.execPath, worker], {
      cwd: release,
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, CARGO_HOME: process.env.CARGO_HOME,
        RUSTUP_HOME: process.env.RUSTUP_HOME, CARGO_NET_OFFLINE: 'true', CARGO_BUILD_JOBS: '2',
        CARGO_INCREMENTAL: '0', CARGO_PROFILE_DEV_DEBUG: '0', CARGO_PROFILE_TEST_DEBUG: '0',
        NC_FULL_ORBIT_RELEASE_DIR: release, NC_FULL_ORBIT_COMMIT: commit, NC_FULL_ORBIT_MODEL: model,
      },
      detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    active = child;
    let stdout = Buffer.alloc(0);
    let stderr = '';
    let failure;
    function stop(reason) {
      failure ??= reason;
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch (error) { if (error.code !== 'ESRCH') console.error('Unable to stop demo worker:', error.code); }
      }
    }
    const timer = setTimeout(() => stop('demo timed out'), timeoutMs);
    child.stdout.on('data', chunk => {
      if (stdout.length + chunk.length > maxOutput) stop('worker output limit exceeded');
      else stdout = Buffer.concat([stdout, chunk]);
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
    child.once('error', error => { failure ??= error.message; });
    child.once('close', code => {
      clearTimeout(timer);
      active = undefined;
      nextRun = Date.now() + cooldownMs;
      if (failure || code !== 0) {
        console.error('Offline worker failed:', failure ?? code, stderr);
        reject(new Error('Offline verification failed.'));
        return;
      }
      try {
        const result = JSON.parse(stdout.toString('utf8'));
        assert.equal(result.commit, commit);
        assert.equal(result.chain.networkCalls, 0);
        assert.equal(result.chain.grants, 1);
        assert.equal(result.chain.deliveries, 1);
        assert.equal(result.chain.exactVerify, 'accepted');
        resolve(result);
      } catch (error) { reject(error); }
    });
  });
}

const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 8000, requestTimeout: 10000 }, async (request, response) => {
  if (request.headers.origin && !origins.has(request.headers.origin)) {
    reply(response, 403, { error: 'origin_not_allowed' });
    return;
  }
  if (request.url === '/api/full-orbit/status' && request.method === 'GET') {
    reply(response, 200, { commit, mode: 'isolated-offline', busy: !!active });
    return;
  }
  if (request.url !== '/api/full-orbit/run') {
    reply(response, 404, { error: 'not_found' });
    return;
  }
  if (request.method !== 'POST') {
    reply(response, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    return;
  }
  if (request.headers['transfer-encoding'] || (request.headers['content-length'] && request.headers['content-length'] !== '0')) {
    reply(response, 400, { error: 'fixed_demo_accepts_no_input' }, { Connection: 'close' });
    return;
  }
  if (active || Date.now() < nextRun) {
    reply(response, 429, { error: 'demo_busy' }, { 'Retry-After': '5' });
    return;
  }
  const runId = randomUUID();
  const started = Date.now();
  try {
    const result = await runWorker();
    console.info('Offline demo passed', runId, Date.now() - started, 'ms');
    reply(response, 200, { ...result, runId, elapsedMs: Date.now() - started, finishedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Offline demo failed', runId, error.message);
    reply(response, 503, { error: 'offline_verification_failed', runId });
  }
});
server.keepAliveTimeout = 5000;
server.listen(socket, () => {
  chmodSync(socket, 0o660);
  console.info('Full Orbit offline demo ready', commit);
});
process.once('SIGTERM', () => {
  if (active?.pid) {
    try { process.kill(-active.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') console.error(error.code); }
  }
  server.close(() => process.exit(0));
});
