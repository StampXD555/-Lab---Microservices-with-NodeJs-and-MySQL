// One command for the whole check: start the system -> official e2e test -> Step 5.6 experiments.
// Uses Docker Compose when Docker is running; otherwise runs the 4 services on this computer
// (that mode needs the databases from db/init/01-init.sql in your local MySQL).
// Results are saved in results/
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(path.dirname(fileURLToPath(import.meta.url)));
mkdirSync('results', { recursive: true });

const GW = 'http://localhost:8080';
const PORTS = { 'product-service': 3001, 'cart-service': 3002, 'order-service': 3003, gateway: 8080 };
const useDocker = spawnSync('docker', ['info']).status === 0;
const children = {};
const report = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (line = '') => { console.log(line); report.push(line); };

function compose(args, inherit = false) {
  const r = spawnSync('docker', ['compose', ...args], { encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe' });
  if (r.status !== 0) throw new Error(`docker compose ${args.join(' ')} failed\n${r.stderr || ''}`);
  return r.stdout || '';
}

// Build and start the stack, showing the output and keeping a copy for troubleshooting
const composeUp = () => new Promise((resolve, reject) => {
  let log = '';
  const p = spawn('docker', ['compose', 'up', '-d', '--build']);
  for (const stream of [p.stdout, p.stderr]) stream.on('data', (d) => { log += d; process.stdout.write(d); });
  p.on('error', reject);
  p.on('close', (code) => {
    writeFileSync('results/compose-up.txt', log);
    if (code === 0) resolve();
    else reject(new Error(`docker compose up failed\n${log.slice(-3000)}`));
  });
});

const portFree = (port) => new Promise((resolve) => {
  const s = createServer();
  s.once('error', () => resolve(false));
  s.listen(port, () => s.close(() => resolve(true)));
});

function startLocal(name) {
  const log = openSync(`results/${name}.log`, 'a');
  children[name] = spawn(process.execPath, ['src/index.js'], { cwd: name, stdio: ['ignore', log, log] });
}

async function waitFor(url, test, seconds = 90) {
  for (let i = 0; i < seconds; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (test(res.status, await res.json())) return;
    } catch { /* not ready yet */ }
    await sleep(1000);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function start() {
  if (useDocker) {
    console.log('Mode: Docker Compose (first build takes a few minutes)');
    await composeUp();
    compose(['restart', 'gateway']); // reset the rate-limit counters
  } else {
    console.log('Mode: local (no Docker) - using the MySQL installed on this computer');
    for (const name of Object.keys(PORTS)) {
      if (!(await portFree(PORTS[name]))) throw new Error(`Port ${PORTS[name]} is already in use. Close that program first.`);
    }
    for (const name of Object.keys(PORTS)) {
      if (!existsSync(`${name}/node_modules`)) {
        console.log(`Installing packages for ${name} ...`);
        const r = spawnSync('npm ci', { cwd: name, shell: true, stdio: 'inherit' });
        if (r.status !== 0) throw new Error(`npm ci failed in ${name}`);
      }
    }
    for (const name of Object.keys(PORTS)) { writeFileSync(`results/${name}.log`, ''); startLocal(name); }
  }
  await waitFor(`${GW}/health`, (status) => status === 200);
}

async function call(method, url, { token, body, headers = {} } = {}) {
  const t0 = Date.now();
  const res = await fetch(url.startsWith('http') ? url : GW + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* empty body */ }
  return { status: res.status, data, headers: res.headers, ms: Date.now() - t0 };
}

async function circuit() {
  if (useDocker) return JSON.parse(compose(['exec', '-T', 'cart-service', 'wget', '-qO-', 'http://localhost:3002/health'])).productCircuit;
  return (await call('GET', 'http://localhost:3002/health')).data.productCircuit;
}

async function stopProduct() {
  if (useDocker) return compose(['stop', 'product-service']);
  const child = children['product-service'];
  const gone = new Promise((r) => child.once('exit', r));
  child.kill();
  await gone;
}

async function startProduct() {
  if (useDocker) compose(['start', 'product-service']);
  else startLocal('product-service');
  await waitFor(`${GW}/health`, (_s, body) => body.services?.product?.status === 'UP');
}

const verdict = (ok) => say(`  => ${ok ? 'AS EXPECTED' : 'DIFFERENT - check this one'}`);

async function experiments() {
  say(`Step 5.6 experiments (${useDocker ? 'Docker Compose' : 'local mode'}) ${new Date().toISOString()}`);
  const login = async (username, password) => (await call('POST', '/auth/login', { body: { username, password } })).data.accessToken;
  const token = await login('alice', 'alice123');
  const admin = await login('admin', 'admin123');
  const pid = (await call('POST', '/api/products', { token: admin, body: { name: 'Experiment Item', price: 100, stock: 5 } })).data.id;
  const stock = async () => (await call('GET', `/api/products/${pid}`)).data.stock;
  const orderCount = async () => (await call('GET', '/api/orders', { token })).data.data.length;
  await call('DELETE', '/api/cart', { token });
  await call('POST', '/api/cart/items', { token, body: { productId: pid, qty: 2 } });

  say('\n1. Product Service stopped');
  const before = await orderCount();
  await stopProduct();
  const health = await call('GET', '/health');
  const cart = await call('GET', '/api/cart', { token });
  const order = await call('POST', '/api/orders', { token });
  const after = await orderCount();
  say(`  GET /health      ${health.status} ${health.data.status}, product=${health.data.services.product.status}`);
  say(`  GET /api/cart    ${cart.status} degraded=${cart.data?.degraded}`);
  say(`  POST /api/orders ${order.status} ${order.data?.error}; orders before=${before} after=${after}`);
  verdict(health.status === 503 && cart.data?.degraded === true && order.status === 503);

  say('\n2. Circuit breaker opens');
  let last;
  for (let i = 0; i < 3; i++) last = await call('GET', '/api/cart', { token });
  const opened = await circuit();
  const fast = await call('GET', '/api/cart', { token });
  say(`  productCircuit=${opened}; third call ${last.ms} ms, next call ${fast.ms} ms`);
  verdict(opened === 'OPEN');

  say('\n3. Product Service started again');
  await startProduct();
  await sleep(11000);
  const recovered = await call('GET', '/api/cart', { token });
  const closed = await circuit();
  say(`  GET /api/cart ${recovered.status} total=${recovered.data?.total} degraded=${recovered.data?.degraded}; productCircuit=${closed}`);
  verdict(recovered.data?.degraded === false && recovered.data?.total === 200 && closed === 'CLOSED');

  say('\n4. Payment fails (compensation)');
  const s1 = await stock();
  const failed = await call('POST', '/api/orders', { token, headers: { 'x-simulate-payment': 'fail' } });
  const s2 = await stock();
  say(`  POST /api/orders ${failed.status} status=${failed.data?.status} error=${failed.data?.error}; stock before=${s1} after=${s2}`);
  verdict(failed.status === 402 && failed.data?.status === 'FAILED' && s1 === s2);

  say('\n5. Same Idempotency-Key twice');
  const headers = { 'idempotency-key': `exp-${Date.now()}` };
  const first = await call('POST', '/api/orders', { token, headers });
  const second = await call('POST', '/api/orders', { token, headers });
  const s3 = await stock();
  say(`  first ${first.status} id=${first.data?.id}; second ${second.status} id=${second.data?.id} replayed=${second.headers.get('idempotent-replayed')}; stock ${s2} -> ${s3}`);
  verdict(first.status === 201 && second.status === 200 && first.data?.id === second.data?.id && s3 === s2 - 2);

  // clean up
  await call('POST', `/api/orders/${first.data?.id}/cancel`, { token });
  await call('DELETE', '/api/cart', { token });
  await call('DELETE', `/api/products/${pid}`, { token: admin });
}

let exitCode = 0;
try {
  await start();
  console.log('\n===== Official test: tests/e2e.mjs =====');
  const e2e = spawnSync(process.execPath, ['tests/e2e.mjs'], { encoding: 'utf8' });
  console.log(e2e.stdout + e2e.stderr);
  writeFileSync('results/e2e.txt', e2e.stdout + e2e.stderr);
  if (e2e.status !== 0) exitCode = 1;

  console.log('===== Experiments =====');
  await experiments();
  writeFileSync('results/experiments.txt', report.join('\n') + '\n');
  if (useDocker) writeFileSync('results/docker-ps.txt', compose(['ps']));
  console.log('\nResults saved in the results folder.');

  if (process.stdin.isTTY) {
    console.log('The system is still running at http://localhost:8080 (you can use Postman now).');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await new Promise((r) => rl.question('Press Enter to finish...', r));
    rl.close();
  }
} catch (err) {
  exitCode = 1;
  let text = `ERROR: ${err.message}\n`;
  for (const name of Object.keys(children)) {
    const log = readFileSync(`results/${name}.log`, 'utf8').trim().split('\n').slice(-8).join('\n');
    text += `\n--- ${name} (last lines)\n${log}\n`;
  }
  if (useDocker) {
    const logs = spawnSync('docker', ['compose', 'logs', '--tail', '30'], { encoding: 'utf8' });
    text += `\n${logs.stdout || ''}`;
  }
  console.log(text);
  writeFileSync('results/error.txt', text);
} finally {
  for (const child of Object.values(children)) child.kill();
}
process.exit(exitCode);
