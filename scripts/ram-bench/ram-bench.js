#!/usr/bin/env node
// RAM benchmark: starts every production service (server, mcp-server, healthcheck,
// optionally ddns-keeper) with a throwaway database, then measures memory at three phases:
//   1. startup — shortly after the services booted, before any real work
//   2. load    — at the end of a synthetic workload (peak during the load is reported too)
//   3. idle    — after the workload stopped and the services were left alone
// It also reports request latency during the load so speed regressions are visible.
//
// Requires a prior build (`npm run build -w server && npm run build -w mcp-server`).
// Usage: node scripts/ram-bench/ram-bench.js --label baseline [--load-seconds 30]
//        [--idle-seconds 60] [--settle-seconds 10] [--node-args "--max-old-space-size=64"]
// [--env KEY=VALUE]... [--ddns] [--skip-healthcheck] [--combined]
// Results: scripts/ram-bench/results/<label>.json — compare runs with compare.js.

const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const RESULTS_DIR = path.join(__dirname, 'results');
const SERVER_PORT = 3100;
const MCP_PORT = 3101;
const DDNS_PORT = 3110;
const MB = 1024 * 1024;

const parseArgs = (argv) => {
  const opts = { label: 'run', loadSeconds: 30, idleSeconds: 60, settleSeconds: 10, nodeArgs: [], env: {}, ddns: false, healthcheck: true, concurrency: 8 };
  const rest = [...argv];
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--label') opts.label = rest.shift();
    else if (arg === '--load-seconds') opts.loadSeconds = Number(rest.shift());
    else if (arg === '--idle-seconds') opts.idleSeconds = Number(rest.shift());
    else if (arg === '--settle-seconds') opts.settleSeconds = Number(rest.shift());
    else if (arg === '--concurrency') opts.concurrency = Number(rest.shift());
    else if (arg === '--node-args') opts.nodeArgs = rest.shift().split(/\s+/).filter(Boolean);
    else if (arg === '--env') {
      const [key, ...value] = rest.shift().split('=');
      opts.env[key] = value.join('=');
    } else if (arg === '--ddns') opts.ddns = true;
    else if (arg === '--skip-healthcheck') opts.healthcheck = false;
    else if (arg === '--combined') opts.combined = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- memory sampling ---------------------------------------------------------------------

// Returns { pid: { rss, private } } in bytes. rss = working set; private = private/anonymous bytes.
const sampleMemory = (pids) => {
  if (process.platform === 'win32') {
    const out = execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} | Select-Object Id,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress`],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(out);
    return Object.fromEntries((Array.isArray(parsed) ? parsed : [parsed]).map((p) => [p.Id, { rss: p.WorkingSet64, private: p.PrivateMemorySize64 }]));
  }
  return Object.fromEntries(
    pids.map((pid) => {
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      const kb = (name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(status)?.[1] ?? 0) * 1024;
      return [pid, { rss: kb('VmRSS'), private: kb('RssAnon') }];
    }),
  );
};

const snapshot = (services) => {
  const sample = sampleMemory(services.map((s) => s.child.pid));
  const perService = Object.fromEntries(services.map((s) => [s.name, sample[s.child.pid] ?? { rss: 0, private: 0 }]));
  const total = Object.values(perService).reduce((acc, v) => ({ rss: acc.rss + v.rss, private: acc.private + v.private }), { rss: 0, private: 0 });
  return { perService, total };
};

// --- HTTP helpers ------------------------------------------------------------------------

const api = async (method, urlPath, { token, body } = {}) => {
  const response = await fetch(`http://127.0.0.1:${SERVER_PORT}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

const waitForUrl = async (url, timeoutMs = 120000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (ok) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
};

// Minimal MCP SSE client: keeps one SSE stream open and exchanges JSON-RPC over /messages.
const createMcpClient = async (apiKey) => {
  const controller = new AbortController();
  const response = await fetch(`http://127.0.0.1:${MCP_PORT}/sse`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const pending = new Map();
  let buffer = '';
  let endpoint;
  let resolveEndpoint;
  const endpointReady = new Promise((resolve) => { resolveEndpoint = resolve; });

  const handleEvent = (raw) => {
    const event = /^event: (.*)$/m.exec(raw)?.[1];
    const data = /^data: (.*)$/m.exec(raw)?.[1];
    if (event === 'endpoint') { endpoint = data; resolveEndpoint(); }
    else if (event === 'message' && data) {
      const message = JSON.parse(data);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  };

  (async () => {
    while (true) {
      const { done, value } = await reader.read().catch(() => ({ done: true }));
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop();
      parts.forEach(handleEvent);
    }
  })();

  await endpointReady;
  let nextId = 1;
  const post = (payload) => fetch(`http://127.0.0.1:${MCP_PORT}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const request = (method, params) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, (message) => resolve({ status: message.error ? 500 : 200 }));
    post({ jsonrpc: '2.0', id, method, params });
  });

  await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'ram-bench', version: '1.0.0' } });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return { request, close: () => controller.abort() };
};

// --- workload ----------------------------------------------------------------------------

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

const runLoad = async ({ token, mcp, seconds, concurrency, onTick }) => {
  const deadline = Date.now() + seconds * 1000;
  const stats = { requests: 0, errors: 0 };
  const latencies = [];
  const now = () => new Date().toISOString().slice(0, 19);
  const actions = [
    () => api('POST', '/api/pee', { token, body: {} }),
    () => api('POST', '/api/poop', { token, body: {} }),
    () => api('POST', '/api/drank-milk', { token, body: { amount: 80, source: 'BOOB', isNewBottle: true } }),
    () => api('POST', '/api/sleep', { token, body: { start: now(), end: now() } }),
    () => api('POST', '/api/served-milk', { token, body: { amount: 100, status: 'FRIDGE' } }),
    () => api('GET', '/api/home', { token }),
    () => api('GET', '/api/drank-milk', { token }),
    () => api('GET', '/api/sleep', { token }),
    () => api('GET', '/api/nappy', { token }),
    () => api('GET', '/api/predictions', { token }),
    () => mcp.request('tools/list', {}),
    () => mcp.request('tools/call', { name: 'get_current_time', arguments: {} }),
  ];

  const ticker = setInterval(onTick, 2000);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (Date.now() < deadline) {
        const startedAt = performance.now();
        const result = await actions[Math.floor(Math.random() * actions.length)]().catch(() => ({ status: 0 }));
        latencies.push(performance.now() - startedAt);
        stats.requests += 1;
        if (result.status >= 400 || result.status === 0) stats.errors += 1;
      }
    }),
  );
  clearInterval(ticker);
  const sorted = latencies.sort((a, b) => a - b);
  return { ...stats, rps: Number((stats.requests / seconds).toFixed(1)), p50Ms: Number(percentile(sorted, 0.5).toFixed(1)), p95Ms: Number(percentile(sorted, 0.95).toFixed(1)) };
};

// Sequential timing of a few cheap endpoints — a stable latency probe independent of concurrency.
const probeLatency = async (token) => {
  const timings = [];
  await Array.from({ length: 200 }).reduce(async (prev) => {
    await prev;
    const startedAt = performance.now();
    await api('GET', '/api/home', { token });
    timings.push(performance.now() - startedAt);
  }, Promise.resolve());
  const sorted = timings.sort((a, b) => a - b);
  return { p50Ms: Number(percentile(sorted, 0.5).toFixed(2)), p95Ms: Number(percentile(sorted, 0.95).toFixed(2)) };
};

// --- main --------------------------------------------------------------------------------

const toMb = (bytes) => (bytes / MB).toFixed(1);

const printPhase = (name, snap) => {
  const rows = Object.entries(snap.perService).map(([service, v]) => `  ${service.padEnd(14)} rss ${toMb(v.rss).padStart(7)} MB   private ${toMb(v.private).padStart(7)} MB`);
  console.log(`\n[${name}]\n${rows.join('\n')}\n  ${'TOTAL'.padEnd(14)} rss ${toMb(snap.total.rss).padStart(7)} MB   private ${toMb(snap.total.private).padStart(7)} MB`);
};

const main = async () => {
  const opts = parseArgs(process.argv.slice(2));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-bench-'));
  const adminPassword = 'BenchAdmin123!';
  const baseEnv = {
    ...process.env,
    ...opts.env,
    NODE_ENV: 'production',
    DB_PATH: path.join(tmpDir, 'bench.db'),
    JWT_ACCESS_SECRET: 'bench-access-secret-bench-access-secret',
    JWT_REFRESH_SECRET: 'bench-refresh-secret-bench-refresh-secret',
    SEED_ADMIN_USERNAME: 'admin',
    SEED_ADMIN_PASSWORD: adminPassword,
    BCRYPT_ROUNDS: '10',
  };
  const logs = [];

  const start = (name, script, cwd, env) => {
    const child = spawn(process.execPath, [...opts.nodeArgs, script], { cwd, env: { ...baseEnv, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => logs.push(`[${name}] ${d}`));
    child.stderr.on('data', (d) => logs.push(`[${name}:err] ${d}`));
    return { name, child };
  };

  const services = opts.combined
    ? [start('server+mcp', 'combined.js', ROOT, { PORT: String(SERVER_PORT), MCP_MODE: 'sse', MCP_PORT: String(MCP_PORT), BABY_API_URL: `http://127.0.0.1:${SERVER_PORT}` })]
    : [
      start('server', 'dist/index.js', ROOT, { PORT: String(SERVER_PORT) }),
      start('mcp', 'dist/mcp-server/index.js', ROOT, { MCP_MODE: 'sse', MCP_PORT: String(MCP_PORT), BABY_API_URL: `http://127.0.0.1:${SERVER_PORT}` }),
    ];
  if (opts.healthcheck) {
    services.push(start('healthcheck', 'healthcheck.js', ROOT, {
      HEALTHCHECK_URL: `http://127.0.0.1:${SERVER_PORT}/api/ping`,
      HEALTHCHECK_INTERVAL_MS: '5000',
      HEALTHCHECK_GRACE_MS: '300000',
    }));
  }
  if (opts.ddns) {
    services.push(start('ddns-keeper', 'dist/index.js', path.join(ROOT, 'ddns-keeper'), { HTTP_PORT: String(DDNS_PORT) }));
  }

  const cleanup = () => {
    services.forEach(({ child }) => child.kill());
    setTimeout(() => fs.rmSync(tmpDir, { recursive: true, force: true }), 1000);
  };
  process.on('SIGINT', () => { cleanup(); process.exit(1); });

  try {
    await waitForUrl(`http://127.0.0.1:${SERVER_PORT}/api/ping`);
    console.log(`Services up (${opts.label}). Settling ${opts.settleSeconds}s before the startup sample...`);
    await sleep(opts.settleSeconds * 1000);
    const startup = snapshot(services);
    printPhase('startup', startup);

    // Provision a baby + user + API key so the workload has something to act on.
    const admin = (await api('POST', '/api/auth/login', { body: { username: 'admin', password: adminPassword } })).data;
    const baby = (await api('POST', '/api/admin/babies', { token: admin.accessToken, body: { name: 'Bench' } })).data;
    await api('POST', '/api/admin/users', { token: admin.accessToken, body: { username: 'bench', password: 'BenchUser123!', role: 'user', babyId: baby.id } });
    const user = (await api('POST', '/api/auth/login', { body: { username: 'bench', password: 'BenchUser123!' } })).data;
    const key = (await api('POST', '/api/admin/api-keys', { token: admin.accessToken, body: { name: 'bench', babyId: baby.id } })).data;
    const mcp = await createMcpClient(key.key);

    let peak = snapshot(services);
    const onTick = () => {
      const snap = snapshot(services);
      if (snap.total.rss > peak.total.rss) peak = snap;
    };
    console.log(`Running load for ${opts.loadSeconds}s with concurrency ${opts.concurrency}...`);
    const stats = await runLoad({ token: user.accessToken, mcp, seconds: opts.loadSeconds, concurrency: opts.concurrency, onTick });
    const load = snapshot(services);
    printPhase('load (end)', load);
    printPhase('load (peak)', peak);
    console.log(`\n  ${stats.requests} requests (${stats.rps}/s), ${stats.errors} errors, p50 ${stats.p50Ms} ms, p95 ${stats.p95Ms} ms`);

    mcp.close();
    const latency = await probeLatency(user.accessToken);
    console.log(`  sequential GET /api/home: p50 ${latency.p50Ms} ms, p95 ${latency.p95Ms} ms`);
    console.log(`\nIdling for ${opts.idleSeconds}s...`);
    await sleep(opts.idleSeconds * 1000);
    const idle = snapshot(services);
    printPhase('idle', idle);

    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    const outFile = path.join(RESULTS_DIR, `${opts.label}.json`);
    fs.writeFileSync(outFile, JSON.stringify({ label: opts.label, options: { nodeArgs: opts.nodeArgs, env: opts.env, ddns: opts.ddns, loadSeconds: opts.loadSeconds, idleSeconds: opts.idleSeconds }, stats, latency, startup, load, peak, idle }, null, 2));
    console.log(`\nSaved ${path.relative(ROOT, outFile)}`);
  } catch (err) {
    console.error('Benchmark failed:', err);
    console.error(logs.slice(-40).join(''));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
};

main();
