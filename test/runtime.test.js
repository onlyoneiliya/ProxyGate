'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadConfig } = require('../src/config');
const { RuntimeManager, probeTcp, NO_ACTIVE_USERS_MESSAGE, DEFAULT_READY_TIMEOUT_MS } = require('../src/runtime');
const { normalizeInbound, createProxyUser, deleteProxyUser } = require('../src/inbounds');
const { FAKE_TELEMT, makeTempDir, freePort, silentLogger, socks5Echo, startEchoServer } = require('./helpers');

function makeRuntime(overrides = {}) {
  const dataDir = overrides.dataDir || makeTempDir();
  const config = loadConfig({ PROXYGATE_DATA_DIR: dataDir, PROXYGATE_TELEMT_BIN: overrides.telemtBin || '' });
  const telemtCommand = Object.prototype.hasOwnProperty.call(overrides, 'telemtCommand')
    ? overrides.telemtCommand
    : [process.execPath, FAKE_TELEMT, 'run'];
  const runtime = new RuntimeManager({
    config,
    logger: silentLogger,
    telemtCommand,
    autoRestart: overrides.autoRestart === true,
    readyTimeoutMs: overrides.readyTimeoutMs || 6000,
    socksOptions: { handshakeTimeoutMs: 3000, connectTimeoutMs: 3000 },
  });
  return { runtime, config, dataDir };
}

function mtprotoInbound(port, extra = {}, users = [{ username: 'proxygate', secret: 'c'.repeat(32) }]) {
  const inbound = normalizeInbound({
    name: 'MT Fake',
    protocol: 'mtproto',
    port,
    listenHost: '127.0.0.1',
    publicHost: 'proxy.example.com',
    mode: 'direct',
    mtproto: { transport: 'tls', fakeTlsDomain: 'example.com', channel: '@chan', adTag: '1234567890abcdef1234567890abcdef' },
    ...extra,
  });
  for (const user of users) createProxyUser(inbound, user);
  return inbound;
}

async function waitUntil(fn, timeoutMs = 4000, stepMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return false;
}

test('runtime: writes Telemt config, launches the engine and waits for readiness', async (t) => {
  const { runtime, config } = makeRuntime();
  const port = await freePort();
  const inbound = mtprotoInbound(port);
  t.after(async () => {
    await runtime.shutdown();
  });

  assert.deepEqual(runtime.getStatus(inbound.id), {
    status: 'stopped', pid: null, startedAt: null, lastError: '', logs: [], stats: null,
  });

  await runtime.start(inbound);
  const status = runtime.getStatus(inbound.id);
  assert.equal(status.status, 'running');
  assert.ok(Number.isInteger(status.pid) && status.pid > 0);
  assert.equal(status.lastError, '');
  assert.ok(status.logs.some((line) => line.includes('fake telemt listening')));
  assert.ok(status.logs.some((line) => line.includes('Telemt is listening')));

  const configPath = path.join(config.enginesDir, 'mtproto', inbound.id, 'telemt.toml');
  assert.equal(fs.existsSync(configPath), true);
  const toml = fs.readFileSync(configPath, 'utf8');
  assert.match(toml, new RegExp(`\\[server\\]\\nport = ${port}`));
  assert.match(toml, /\[\[server\.listeners\]\]\nip = "127\.0\.0\.1"/);
  assert.match(toml, new RegExp(`ad_tag = "1234567890abcdef1234567890abcdef"`));
  assert.match(toml, /\[access\.users\]\n"proxygate" = "c{32}"/);
  assert.equal(await probeTcp('127.0.0.1', port, 500), true);

  // A second proxy user is written as another [access.users] entry and restarts the engine.
  createProxyUser(inbound, { name: 'Second', username: 'second_user', secret: 'd'.repeat(32) });
  await runtime.apply(inbound);
  const multiToml = fs.readFileSync(configPath, 'utf8');
  assert.match(multiToml, /\[access\.users\]\n"proxygate" = "c{32}"\n"second_user" = "d{32}"/);
  assert.equal(runtime.getStatus(inbound.id).status, 'running');

  // Starting with a changed upstream rewrites the config and restarts the engine.
  const tunnel = normalizeInbound(
    { mode: 'tunnel', upstream: { type: 'socks5', host: '203.0.113.9', port: 1080, username: 'u', password: 'p' } },
    { existing: inbound },
  );
  await runtime.start(tunnel);
  const rewritten = fs.readFileSync(configPath, 'utf8');
  assert.match(rewritten, /\[\[upstreams\]\]\ntype = "socks5"\naddress = "203\.0\.113\.9:1080"/);
  assert.equal(runtime.getStatus(inbound.id).status, 'running');

  await runtime.stop(inbound.id);
  assert.equal(runtime.getStatus(inbound.id).status, 'stopped');
  const closed = await waitUntil(async () => !(await probeTcp('127.0.0.1', port, 250)));
  assert.equal(closed, true, 'engine port should be released after stop');
});

test('runtime: engine startup failure is reported with logs and error status', async () => {
  const { runtime } = makeRuntime();
  const port = await freePort();
  const inbound = mtprotoInbound(port);
  process.env.FAKE_TELEMT_FAIL = '1';
  let failureStatus;
  try {
    await assert.rejects(runtime.start(inbound), /هنگام راه‌اندازی خارج شد/);
    failureStatus = runtime.getStatus(inbound.id);
  } finally {
    delete process.env.FAKE_TELEMT_FAIL;
    await runtime.shutdown();
  }
  assert.equal(failureStatus.status, 'error');
  assert.ok(failureStatus.logs.some((line) => line.includes('simulated telemt startup failure')));
});

test('runtime: missing Telemt binary produces an actionable error', async () => {
  const { runtime } = makeRuntime({ telemtBin: path.join(makeTempDir(), 'does-not-exist-telemt'), telemtCommand: null });
  const inbound = mtprotoInbound(await freePort());
  try {
    await assert.rejects(runtime.start(inbound), /نصب نشده|پیدا نشد/);
    assert.equal(runtime.getStatus(inbound.id).status, 'error');
  } finally {
    await runtime.shutdown();
  }
});

test('runtime: SOCKS5 inbounds run in-process, report stats and fail cleanly on busy ports', async (t) => {
  const { runtime } = makeRuntime({ telemtCommand: null, telemtBin: path.join(makeTempDir(), 'missing') });
  const echo = await startEchoServer();
  const port = await freePort();
  const inbound = normalizeInbound({
    name: 'Runtime SOCKS',
    protocol: 'socks5',
    port,
    listenHost: '127.0.0.1',
    mode: 'direct',
  });
  createProxyUser(inbound, { username: 'user1', password: 'pass12345' });
  createProxyUser(inbound, { name: 'Second', username: 'user2', password: 'second-pass-2' });
  t.after(async () => {
    await runtime.shutdown();
    await echo.close();
  });

  await runtime.start(inbound);
  const status = runtime.getStatus(inbound.id);
  assert.equal(status.status, 'running');
  assert.equal(status.pid, process.pid);
  assert.equal(status.stats.successfulConnections, 0);
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'user1', password: 'pass12345', targetPort: echo.port }, 'runtime-echo'),
    'runtime-echo',
  );
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'user2', password: 'second-pass-2', targetPort: echo.port }, 'runtime-echo-2'),
    'runtime-echo-2',
  );
  // Removing one user restarts the listener; the remaining user still works.
  deleteProxyUser(inbound, inbound.users.find((u) => u.username === 'user2').id);
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'user1', password: 'pass12345', targetPort: echo.port }, 'after-removal'),
    'after-removal',
  );
  const after = runtime.getStatus(inbound.id);
  // Applying a user change restarts the listener, so stats start fresh after the restart.
  assert.equal(after.stats.successfulConnections, 1);
  assert.ok(after.stats.bytesUp >= 12);
  assert.ok(after.stats.bytesDown >= 12);
  assert.ok(Array.isArray(runtime.listStatuses()[inbound.id].logs));

  // Disabling the last enabled user stops the engine and reports "no_users".
  const gone = runtime.getStatus(inbound.id);
  assert.equal(gone.status, 'running');
  const lastUser = inbound.users[0];
  inbound.users[0] = { ...lastUser, enabled: false };
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'no_users');
  assert.equal(runtime.getStatus(inbound.id).lastError, NO_ACTIVE_USERS_MESSAGE);
  assert.equal(await probeTcp('127.0.0.1', port, 250), false, 'listener must be closed when no active user remains');
  // Re-enabling the user applies the inbound and starts the listener again.
  inbound.users[0] = { ...inbound.users[0], enabled: true };
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'user1', password: 'pass12345', targetPort: echo.port }, 're-enabled'),
    're-enabled',
  );

  // Occupied port -> descriptive Persian error, state becomes "error".
  {
    // The echo server still listens on this port.
    const clashing = normalizeInbound({ name: 'Clash', protocol: 'socks5', port: echo.port, listenHost: '127.0.0.1' });
    createProxyUser(clashing, { username: 'clashuser', password: 'clash-pass-1' });
    await assert.rejects(runtime.start(clashing), /در حال استفاده است/);
    assert.equal(runtime.getStatus(clashing.id).status, 'error');
  }

  await runtime.apply({ ...inbound, enabled: false });
  assert.equal(runtime.getStatus(inbound.id).status, 'stopped');
});

test('runtime: an inbound container without active users is not started (no_users)', async (t) => {
  const { runtime, config } = makeRuntime();
  const port = await freePort();
  const inbound = mtprotoInbound(port, { name: 'No Users MT' }, []);
  t.after(async () => {
    await runtime.shutdown();
  });

  // Starting without users is not an error: the engine simply stays down.
  await runtime.start(inbound);
  const status = runtime.getStatus(inbound.id);
  assert.equal(status.status, 'no_users');
  assert.equal(status.pid, null);
  assert.equal(status.lastError, NO_ACTIVE_USERS_MESSAGE);
  assert.ok(status.logs.some((line) => line.includes(NO_ACTIVE_USERS_MESSAGE)));
  assert.equal(await probeTcp('127.0.0.1', port, 250), false);
  const configPath = path.join(config.enginesDir, 'mtproto', inbound.id, 'telemt.toml');
  assert.equal(fs.existsSync(configPath), false, 'Telemt must not be launched or configured without users');

  // apply() behaves the same way while the inbound stays enabled.
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'no_users');

  // Adding the first active user starts the engine.
  createProxyUser(inbound, { username: 'proxygate', secret: 'e'.repeat(32) });
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'running');
  assert.equal(await probeTcp('127.0.0.1', port, 500), true);
  assert.match(fs.readFileSync(configPath, 'utf8'), /\[access\.users\]\n"proxygate" = "e{32}"/);

  // Deleting the last user stops the engine and returns to no_users.
  deleteProxyUser(inbound, inbound.users[0].id);
  await runtime.apply(inbound);
  assert.equal(runtime.getStatus(inbound.id).status, 'no_users');
  const closed = await waitUntil(async () => !(await probeTcp('127.0.0.1', port, 250)));
  assert.equal(closed, true);
});

test('runtime: default Telemt readiness timeout leaves headroom for the real STUN probe', () => {
  // Real Telemt needs ~6-8s before it binds its listener; the default must be
  // comfortably above that so healthy engines are not killed mid-startup.
  assert.ok(DEFAULT_READY_TIMEOUT_MS >= 20000);
  const dataDir = makeTempDir();
  const config = loadConfig({ PROXYGATE_DATA_DIR: dataDir, PROXYGATE_TELEMT_BIN: '' });
  assert.equal(new RuntimeManager({ config, logger: silentLogger }).readyTimeoutMs, DEFAULT_READY_TIMEOUT_MS);
  assert.equal(new RuntimeManager({ config, logger: silentLogger, readyTimeoutMs: 0 }).readyTimeoutMs, DEFAULT_READY_TIMEOUT_MS);
});

test('runtime: crashes are restarted automatically when autoRestart is enabled', async (t) => {
  const { runtime } = makeRuntime({ autoRestart: true, readyTimeoutMs: 6000 });
  const port = await freePort();
  const inbound = mtprotoInbound(port);
  t.after(async () => {
    await runtime.shutdown();
  });

  await runtime.start(inbound);
  const first = runtime.getStatus(inbound.id);
  assert.equal(first.status, 'running');
  const entry = runtime.entries.get(inbound.id);
  // Simulate an unexpected crash of the engine process.
  entry.child.kill('SIGKILL');
  const restarted = await waitUntil(async () => {
    const st = runtime.getStatus(inbound.id);
    return st.status === 'running' && st.pid && st.pid !== first.pid;
  }, 12000, 150);
  assert.equal(restarted, true, 'runtime should relaunch the crashed engine');
  const after = runtime.getStatus(inbound.id);
  assert.ok(after.logs.some((line) => line.includes('auto-restart attempt 1')));
  assert.equal(after.status, 'running');
});
