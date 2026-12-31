'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const { startTestApp, freePort, initTestState, makeTempDir, RawClient } = require('./helpers');

const PASSWORD = 'TestPassword123!';

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false, headers: { Connection: 'close' } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
  });
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function waitPortClosed(port, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await canConnect(port))) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail(`port ${port} should stop listening`);
}

async function waitPortOpen(port, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await canConnect(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail(`port ${port} should start listening`);
}

/** Allocate `count` distinct free loopback ports, avoiding 80/443/18080. */
async function distinctPorts(count) {
  const ports = [];
  const deadline = Date.now() + 8000;
  while (ports.length < count && Date.now() < deadline) {
    const port = await freePort();
    if (port === 80 || port === 443 || port === 18080) continue;
    if (!ports.includes(port)) ports.push(port);
  }
  if (ports.length < count) assert.fail('could not allocate distinct free ports');
  return ports;
}

function readDiskState(env) {
  const file = (env.app.store && env.app.store.stateFile) || path.join(env.dataDir, 'state.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Try a brand new login with a specific Host header (fresh cookie jar). */
async function tryHostLogin(baseUrl, basePath, hostHeader) {
  const client = new RawClient(baseUrl, basePath, { hostHeader });
  const res = await client.login(PASSWORD);
  return { client, res };
}

test('unified access: enabling HTTPS moves Node to loopback, blocks IP login and reserves both panel ports', async (t) => {
  const [publicPort, internalPort, inboundPort] = await distinctPorts(3);
  const sslCalls = [];
  const env = await startTestApp({
    portOverride: publicPort,
    init: {
      panelPort: publicPort,
      internalPanelPort: internalPort,
      publicIp: '203.0.113.10',
    },
    sslRunner: async (args) => {
      sslCalls.push(args);
      return { ok: true, output: 'stub' };
    },
  });
  t.after(() => env.close());
  const internalBaseUrl = `http://127.0.0.1:${internalPort}`;
  const publicBaseUrl = `http://127.0.0.1:${publicPort}`;
  assert.equal(env.baseUrl, publicBaseUrl);
  assert.equal(await canConnect(publicPort), true, 'HTTP setup: Node listens on the public panel port');
  assert.equal(await canConnect(internalPort), false);

  const owner = new RawClient(publicBaseUrl, env.basePath);
  const loginRes = await owner.login(PASSWORD);
  assert.equal(loginRes.status, 200, JSON.stringify(loginRes.data));

  // A running inbound on its own port.
  const createInbound = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Move Socks', protocol: 'socks5', port: inboundPort, listenHost: '127.0.0.1', mode: 'direct' },
  });
  assert.equal(createInbound.status, 201, JSON.stringify(createInbound.data));
  const inboundId = createInbound.data.inbound.id;

  // Enable automatic HTTPS: the helper gets the internal loopback port + the
  // unified public panel port; login mode is forced to domain-only.
  const enableRes = await owner.api('PUT', '/api/settings/access', {
    body: { domain: 'panel.example.com', sslEnabled: true, loginMode: 'both' },
  });
  assert.equal(enableRes.status, 200, JSON.stringify(enableRes.data));
  assert.deepEqual(sslCalls, [['apply', 'panel.example.com', String(internalPort), String(publicPort)]]);
  assert.equal(enableRes.data.access.loginMode, 'domain');
  assert.equal(enableRes.data.access.panelPort, publicPort);
  assert.equal(enableRes.data.access.sslEnabled, true);
  assert.equal('httpsPort' in enableRes.data.access, false);
  assert.deepEqual(enableRes.data.access.loginUrls.map((u) => u.url), [
    `https://panel.example.com:${publicPort}/pg-testpanel/`,
  ], 'with HTTPS enabled only the domain link exists, on the unified panel port');

  const diskAfterEnable = readDiskState(env);
  assert.equal(diskAfterEnable.settings.panelPort, publicPort);
  assert.equal(diskAfterEnable.settings.httpsPort, publicPort);
  assert.equal(diskAfterEnable.settings.internalPanelPort, internalPort);
  assert.equal(diskAfterEnable.settings.sslApplied, true);
  assert.equal(diskAfterEnable.settings.loginMode, 'domain');

  // Node releases the public port (Caddy takes it) and serves the panel on loopback.
  await waitPortClosed(publicPort);
  assert.equal(await canConnect(internalPort), true, 'Node now listens on the internal loopback port');
  const listening = env.app.httpServer.address();
  assert.equal(listening.address, '127.0.0.1');
  assert.equal(listening.port, internalPort);

  // Existing sessions keep working on the new listener.
  owner.baseUrl = internalBaseUrl;
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200, JSON.stringify(me.data));
  assert.equal(me.data.user.isOwner, true);

  // New logins: IP and loopback Host headers are rejected; only the domain works.
  const ipHost = await tryHostLogin(internalBaseUrl, env.basePath, `203.0.113.10:${publicPort}`);
  assert.equal(ipHost.res.status, 403, JSON.stringify(ipHost.res.data));
  assert.equal(ipHost.res.data.code, 'login_host_not_allowed');
  const loopbackHost = await tryHostLogin(internalBaseUrl, env.basePath, `127.0.0.1:${internalPort}`);
  assert.equal(loopbackHost.res.status, 403);
  assert.equal(loopbackHost.res.data.code, 'login_host_not_allowed');
  const domainHost = await tryHostLogin(internalBaseUrl, env.basePath, `panel.example.com:${publicPort}`);
  assert.equal(domainHost.res.status, 200, JSON.stringify(domainHost.res.data));
  assert.equal(domainHost.res.data.user.role, 'owner');
  const meta = await domainHost.client.api('GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.data.loginMode, 'domain');

  // Settings view knows Caddy fronts the unified port; the address has no separate HTTPS port.
  const panel = await owner.api('GET', '/api/settings/panel');
  assert.equal(panel.status, 200);
  assert.equal(panel.data.sslActive, true);
  assert.deepEqual(panel.data.address, { panelPort: publicPort, basePath: '/pg-testpanel' });
  assert.equal('httpsPort' in panel.data.address, false);

  // Both the public panel port (Caddy) and the internal loopback port are
  // reserved: new inbounds and updates cannot claim either of them.
  for (const port of [internalPort, publicPort]) {
    const clash = await owner.api('POST', '/api/inbounds', {
      body: { name: `Clash ${port}`, protocol: 'socks5', port, listenHost: '127.0.0.1', mode: 'direct' },
    });
    assert.equal(clash.status, 409, JSON.stringify(clash.data));
    assert.equal(clash.data.code, 'port_conflict');
    const patchClash = await owner.api('PUT', `/api/inbounds/${inboundId}`, { body: { port } });
    assert.equal(patchClash.status, 409, JSON.stringify(patchClash.data));
    assert.equal(patchClash.data.code, 'port_conflict');
  }
  assert.equal(env.app.state.inbounds.length, 1);
  assert.equal(env.app.state.inbounds[0].port, inboundPort, 'the existing inbound was not modified');

  // Disable automatic HTTPS: helper is stopped, Node moves back onto the unified
  // public port and both domain and IP logins work again over HTTP.
  const disableRes = await owner.api('PUT', '/api/settings/access', {
    body: { sslEnabled: false, loginMode: 'both' },
  });
  assert.equal(disableRes.status, 200, JSON.stringify(disableRes.data));
  assert.deepEqual(sslCalls, [
    ['apply', 'panel.example.com', String(internalPort), String(publicPort)],
    ['disable'],
  ]);
  assert.equal(disableRes.data.access.sslEnabled, false);
  assert.equal(disableRes.data.access.loginMode, 'both');
  assert.equal(disableRes.data.access.panelPort, publicPort);
  assert.deepEqual(disableRes.data.access.loginUrls.map((u) => u.url), [
    `http://panel.example.com:${publicPort}/pg-testpanel/`,
    `http://203.0.113.10:${publicPort}/pg-testpanel/`,
  ], 'without HTTPS, domain and IP share the same unified panel port');

  await waitPortClosed(internalPort);
  await waitPortOpen(publicPort);
  const listeningAfter = env.app.httpServer.address();
  assert.equal(listeningAfter.port, publicPort, 'Node listens on the public panel port again');
  assert.equal(env.app.state.settings.httpsPort, publicPort);
  assert.equal(env.app.state.settings.internalPanelPort, internalPort, 'the internal port is kept for the next enable');

  owner.baseUrl = publicBaseUrl;
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'the session survives the listener move back');
  const ipAfter = await tryHostLogin(publicBaseUrl, env.basePath, `203.0.113.10:${publicPort}`);
  assert.equal(ipAfter.res.status, 200, JSON.stringify(ipAfter.res.data));
  const domainAfter = await tryHostLogin(publicBaseUrl, env.basePath, `panel.example.com:${publicPort}`);
  assert.equal(domainAfter.res.status, 200, JSON.stringify(domainAfter.res.data));
  const panelAfter = await owner.api('GET', '/api/settings/panel');
  assert.equal(panelAfter.data.sslActive, false);
  assert.deepEqual(panelAfter.data.address, { panelPort: publicPort, basePath: '/pg-testpanel' });
  const shell = await httpGet(`${publicBaseUrl}${env.basePath}/`);
  assert.equal(shell.status, 200);
  assert.ok(shell.text.includes('assets/app.js?v=23'), 'the panel shell is served on the unified public port');
});

test('unified access: certificate probe failure rolls back to HTTP on the public panel port', async (t) => {
  const [publicPort, internalPort] = await distinctPorts(2);
  const sslCalls = [];
  const env = await startTestApp({
    portOverride: publicPort,
    init: {
      panelPort: publicPort,
      internalPanelPort: internalPort,
      publicIp: '203.0.113.10',
      domain: 'existing.example.com',
    },
    sslRunner: async (args) => {
      sslCalls.push(args);
      return { ok: true, output: 'stub' };
    },
    appOptions: {
      certProbe: async () => {
        throw new Error('cert not issued');
      },
    },
  });
  t.after(() => env.close());
  const baseUrl = `http://127.0.0.1:${publicPort}`;
  const owner = new RawClient(baseUrl, env.basePath);
  assert.equal((await owner.login(PASSWORD)).status, 200);

  const failed = await owner.api('PUT', '/api/settings/access', {
    body: { domain: 'new.example.com', sslEnabled: true, loginMode: 'both' },
  });
  assert.equal(failed.status, 502, JSON.stringify(failed.data));
  assert.equal(failed.data.code, 'ssl_certificate_failed');
  assert.deepEqual(sslCalls, [
    ['apply', 'new.example.com', String(internalPort), String(publicPort)],
    ['disable'],
  ], 'the helper is rolled back after the certificate probe fails');
  assert.equal(failed.data.details.progress.rollback.ok, true);
  assert.equal(failed.data.details.progress.rollback.target, 'disabled');
  assert.equal(failed.data.details.progress.rollback.attempted, true);
  const certStep = failed.data.details.progress.steps.find((step) => step.id === 'certificate');
  assert.equal(certStep.status, 'failed');

  // State is exactly as before the failed attempt.
  const s = env.app.state.settings;
  assert.equal(s.domain, 'existing.example.com');
  assert.equal(s.sslEnabled, false);
  assert.equal(s.sslApplied, false);
  assert.equal(s.loginMode, 'both');
  assert.equal(s.panelPort, publicPort);
  assert.equal(s.httpsPort, publicPort);
  assert.equal(s.internalPanelPort, internalPort);
  assert.equal(env.app.state.audit.some((entry) => entry.action === 'access.updated'), false);

  // A fresh public listener is serving HTTP again and the temporary loopback is gone.
  await waitPortOpen(publicPort);
  await waitPortClosed(internalPort);
  assert.equal(env.app.httpServer.address().port, publicPort);
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200, 'existing sessions keep working after the rollback');
  const access = await owner.api('GET', '/api/settings/access');
  assert.equal(access.data.access.sslEnabled, false);
  assert.equal(access.data.access.loginMode, 'both');
  assert.equal(access.data.access.domain, 'existing.example.com');
  const meta = await owner.api('GET', '/api/meta');
  assert.equal(meta.data.loginMode, 'both');
});

test('unified access: disabling HTTPS on port 443 requires moving the panel port first', async (t) => {
  const [internalPort, nextPublicPort] = await distinctPorts(2);
  const sslCalls = [];
  const env = await startTestApp({
    portOverride: internalPort,
    init: {
      panelPort: 443,
      internalPanelPort: internalPort,
      publicIp: '203.0.113.10',
      domain: 'panel.example.com',
      sslEnabled: true,
      sslApplied: true,
    },
    sslRunner: async (args) => {
      sslCalls.push(args);
      return { ok: true, output: 'stub' };
    },
  });
  t.after(() => env.close());
  const internalBaseUrl = `http://127.0.0.1:${internalPort}`;
  const owner = new RawClient(internalBaseUrl, env.basePath, { hostHeader: 'panel.example.com' });
  const loginRes = await owner.login(PASSWORD);
  assert.equal(loginRes.status, 200, JSON.stringify(loginRes.data));
  assert.equal(env.app.httpServer.address().port, internalPort);

  // 443 belongs to Caddy while HTTPS is active, so disabling HTTPS is refused
  // until the public panel port is changed to something else.
  const refused = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: false, loginMode: 'both' } });
  assert.equal(refused.status, 400, JSON.stringify(refused.data));
  assert.equal(refused.data.code, 'panel_port_change_required');
  assert.match(refused.data.error, /۸۰ و ۴۴۳/);
  assert.equal(sslCalls.length, 0, 'the helper is never touched by the refused disable');
  const s = env.app.state.settings;
  assert.equal(s.sslEnabled, true);
  assert.equal(s.sslApplied, true);
  assert.equal(s.panelPort, 443);
  assert.equal(s.loginMode, 'domain');
  assert.equal(env.app.state.audit.some((entry) => entry.action === 'access.updated'), false);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);

  // Move the unified public panel port in Settings: Caddy is re-applied to the
  // new public port while Node keeps the same internal loopback port.
  const moved = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: nextPublicPort } });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.deepEqual(sslCalls, [['apply', 'panel.example.com', String(internalPort), String(nextPublicPort)]]);
  assert.equal(moved.data.address.panelPort, nextPublicPort);
  assert.equal(env.app.state.settings.httpsPort, nextPublicPort);
  assert.equal(env.app.state.settings.internalPanelPort, internalPort);
  assert.equal(env.app.httpServer.address().port, internalPort, 'Node does not rebind on a panel port change under HTTPS');
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);

  // Now disabling HTTPS succeeds and Node binds the new unified public port.
  const disabled = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: false, loginMode: 'both' } });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.data));
  assert.deepEqual(sslCalls, [
    ['apply', 'panel.example.com', String(internalPort), String(nextPublicPort)],
    ['disable'],
  ]);
  assert.equal(disabled.data.access.sslEnabled, false);
  assert.equal(disabled.data.access.panelPort, nextPublicPort);
  assert.deepEqual(disabled.data.access.loginUrls.map((u) => u.url), [
    `http://panel.example.com:${nextPublicPort}/pg-testpanel/`,
    `http://203.0.113.10:${nextPublicPort}/pg-testpanel/`,
  ]);

  await waitPortClosed(internalPort);
  const newPublicBaseUrl = `http://127.0.0.1:${nextPublicPort}`;
  await waitPortOpen(nextPublicPort);
  assert.equal(env.app.httpServer.address().port, nextPublicPort);
  owner.baseUrl = newPublicBaseUrl;
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200, 'the session survives disabling on the new panel port');
  const panel = await owner.api('GET', '/api/settings/panel');
  assert.equal(panel.data.sslActive, false);
  assert.deepEqual(panel.data.address, { panelPort: nextPublicPort, basePath: '/pg-testpanel' });
});

test('unified access: legacy disk state migrates to the unified port and domain-only login on startup', async (t) => {
  const [legacyNodePort, publicPort] = await distinctPorts(2);
  const dataDir = makeTempDir('pg-unified-migrate-');
  initTestState(dataDir, {
    panelPort: legacyNodePort,
    publicIp: '203.0.113.10',
    domain: 'panel.example.com',
    sslEnabled: true,
  });
  // Rewrite state.json into the pre-Batch-22 split layout: Node on legacyNodePort,
  // Caddy HTTPS on publicPort, no internalPanelPort and IP login still allowed.
  const stateFile = path.join(dataDir, 'state.json');
  const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal('internalPanelPort' in raw.settings, true, 'initTestState seeds a shape-complete state');
  delete raw.settings.internalPanelPort;
  raw.settings.httpsPort = publicPort;
  raw.settings.sslApplied = true;
  raw.settings.loginMode = 'both';
  fs.writeFileSync(stateFile, JSON.stringify(raw, null, 2));

  const env = await startTestApp({ dataDir, portOverride: legacyNodePort });
  t.after(() => env.close());
  const s = env.app.state.settings;
  assert.equal(s.panelPort, publicPort, 'the old HTTPS port becomes the unified public panel port');
  assert.equal(s.httpsPort, publicPort, 'the compatibility alias mirrors the unified port');
  assert.equal(s.internalPanelPort, legacyNodePort, 'the old Node port becomes the internal loopback port');
  assert.equal(s.loginMode, 'domain', 'existing HTTPS installs switch to domain-only login');
  assert.equal(s.sslEnabled, true);
  assert.equal(s.sslApplied, true);
  assert.equal(s.domain, 'panel.example.com');
  assert.equal(env.app.httpServer.address().port, legacyNodePort);

  const internalBaseUrl = `http://127.0.0.1:${legacyNodePort}`;
  // IP and loopback Host logins are rejected right after the migration.
  const ipLogin = await tryHostLogin(internalBaseUrl, env.basePath, `203.0.113.10:${publicPort}`);
  assert.equal(ipLogin.res.status, 403, JSON.stringify(ipLogin.res.data));
  assert.equal(ipLogin.res.data.code, 'login_host_not_allowed');
  const loopbackLogin = await tryHostLogin(internalBaseUrl, env.basePath, `127.0.0.1:${legacyNodePort}`);
  assert.equal(loopbackLogin.res.status, 403);
  // Domain login works and persists the migrated layout.
  const domainLogin = await tryHostLogin(internalBaseUrl, env.basePath, `panel.example.com:${publicPort}`);
  assert.equal(domainLogin.res.status, 200, JSON.stringify(domainLogin.res.data));
  const access = await domainLogin.client.api('GET', '/api/settings/access');
  assert.equal(access.status, 200);
  assert.equal(access.data.access.loginMode, 'domain');
  assert.equal(access.data.access.panelPort, publicPort);
  assert.equal('httpsPort' in access.data.access, false);
  assert.deepEqual(access.data.access.loginUrls.map((u) => u.url), [
    `https://panel.example.com:${publicPort}/pg-testpanel/`,
  ]);
  const disk = readDiskState(env);
  assert.equal(disk.settings.panelPort, publicPort);
  assert.equal(disk.settings.httpsPort, publicPort);
  assert.equal(disk.settings.internalPanelPort, legacyNodePort);
  assert.equal(disk.settings.loginMode, 'domain');
  const meta = await domainLogin.client.api('GET', '/api/meta');
  assert.equal(meta.data.loginMode, 'domain');
});

test('unified access: HTTP login host checks follow the configured login mode', async (t) => {
  const env = await startTestApp({
    init: {
      publicIp: '203.0.113.10',
      domain: 'panel.example.com',
      sslEnabled: false,
    },
  });
  t.after(() => env.close());
  const baseUrl = env.baseUrl;
  const hostPort = Number(new URL(baseUrl).port);
  const owner = new RawClient(baseUrl, env.basePath);
  assert.equal((await owner.login(PASSWORD)).status, 200);
  const ipHostHeader = `203.0.113.10:${hostPort}`;
  const domainHostHeader = `panel.example.com:${hostPort}`;
  const loopbackHostHeader = `127.0.0.1:${hostPort}`;

  // loginMode: domain → only the domain Host may sign in (case-insensitive).
  const toDomain = await owner.api('PUT', '/api/settings/access', { body: { loginMode: 'domain', sslEnabled: false } });
  assert.equal(toDomain.status, 200, JSON.stringify(toDomain.data));
  assert.equal(toDomain.data.access.loginMode, 'domain');
  const domainOk = await tryHostLogin(baseUrl, env.basePath, domainHostHeader);
  assert.equal(domainOk.res.status, 200, JSON.stringify(domainOk.res.data));
  const upperDomain = await tryHostLogin(baseUrl, env.basePath, `PANEL.EXAMPLE.COM:${hostPort}`);
  assert.equal(upperDomain.res.status, 200, 'domain Host matching is case-insensitive');
  const ipDenied = await tryHostLogin(baseUrl, env.basePath, ipHostHeader);
  assert.equal(ipDenied.res.status, 403);
  assert.equal(ipDenied.res.data.code, 'login_host_not_allowed');
  const loopbackDenied = await tryHostLogin(baseUrl, env.basePath, loopbackHostHeader);
  assert.equal(loopbackDenied.res.status, 403);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'existing sessions are not affected by host checks');
  assert.equal((await owner.api('GET', '/api/meta')).data.loginMode, 'domain');

  // loginMode: ip → only the public IP Host may sign in.
  const toIp = await owner.api('PUT', '/api/settings/access', { body: { loginMode: 'ip', sslEnabled: false } });
  assert.equal(toIp.status, 200, JSON.stringify(toIp.data));
  assert.equal(toIp.data.access.loginMode, 'ip');
  const ipOk = await tryHostLogin(baseUrl, env.basePath, ipHostHeader);
  assert.equal(ipOk.res.status, 200, JSON.stringify(ipOk.res.data));
  const domainDenied = await tryHostLogin(baseUrl, env.basePath, domainHostHeader);
  assert.equal(domainDenied.res.status, 403);
  assert.equal(domainDenied.res.data.code, 'login_host_not_allowed');
  const loopbackDenied2 = await tryHostLogin(baseUrl, env.basePath, loopbackHostHeader);
  assert.equal(loopbackDenied2.res.status, 403);
  assert.equal((await owner.api('GET', '/api/meta')).data.loginMode, 'ip');

  // loginMode: both → domain and IP Host logins both work.
  const toBoth = await owner.api('PUT', '/api/settings/access', { body: { loginMode: 'both', sslEnabled: false } });
  assert.equal(toBoth.status, 200, JSON.stringify(toBoth.data));
  assert.equal(toBoth.data.access.loginMode, 'both');
  assert.equal((await tryHostLogin(baseUrl, env.basePath, ipHostHeader)).res.status, 200);
  assert.equal((await tryHostLogin(baseUrl, env.basePath, domainHostHeader)).res.status, 200);
  assert.equal((await owner.api('GET', '/api/meta')).data.loginMode, 'both');
  const access = await owner.api('GET', '/api/settings/access');
  assert.equal(access.data.access.panelPort, 8080, 'the stored unified panel port is unchanged by login-mode switches');
  assert.deepEqual(access.data.access.loginUrls.map((u) => u.url), [
    'http://panel.example.com:8080/pg-testpanel/',
    'http://203.0.113.10:8080/pg-testpanel/',
  ], 'both login URLs use the same unified panel port');
});
