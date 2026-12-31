'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const { startTestApp, freePort, silentLogger, RawClient } = require('./helpers');
const { normalizeBasePathInput } = require('../src/state');
const { normalizeInbound } = require('../src/inbounds');
const { Application } = require('../src/app');
const { loadConfig } = require('../src/config');

const PASSWORD = 'TestPassword123!';
const OLD_PATH = '/pg-testpanel';

async function loginClient(env, password = PASSWORD, username = 'admin') {
  const client = new RawClient(env.baseUrl, env.basePath);
  const res = await client.login(password, username);
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.data)}`);
  return client;
}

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

async function getJson(url) {
  const res = await httpGet(url);
  return JSON.parse(res.text);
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

function readDiskState(env) {
  const file = (env.app.store && env.app.store.stateFile) || path.join(env.dataDir, 'state.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('panel address: normalizeBasePathInput accepts clean paths and rejects unsafe ones', () => {
  assert.equal(normalizeBasePathInput('/pg-newpath'), '/pg-newpath');
  assert.equal(normalizeBasePathInput('pg-newpath'), '/pg-newpath');
  assert.equal(normalizeBasePathInput('  /pg-newpath/  '), '/pg-newpath');
  assert.equal(normalizeBasePathInput('/pg-test_panel.1'), '/pg-test_panel.1');
  assert.equal(normalizeBasePathInput('/a/b~c'), '/a/b~c');
  assert.equal(normalizeBasePathInput('/ab'), '/ab');

  for (const bad of [
    '', '   ', '/', '///', '/a',
    '/api', '/API', '/api/', '/assets', '/assets/app.js', '/health', '/favicon.ico',
    '/bad path', '/pg//x', '/pg/../x', '/pg/./x', '/..', '/../x',
    '/pg?x=1', '/pg#hash', '/فضا', '/pg\\x', `/${'x'.repeat(90)}`,
  ]) {
    assert.throws(() => normalizeBasePathInput(bad), `expected rejection for ${JSON.stringify(bad)}`);
  }
});

test('panel address: batch 21 UI sources, login requirement and English labels', () => {
  const root = path.join(__dirname, '..');
  const appSource = fs.readFileSync(path.join(root, 'src', 'static', 'app.js'), 'utf8');
  const i18nSource = fs.readFileSync(path.join(root, 'src', 'static', 'i18n.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(root, 'src', 'static', 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('assets/app.js?v=23') && indexHtml.includes('assets/i18n.js?v=21'), 'batch 23 assets are cache-busted');

  // Access page: description sentences and the automatic-SSL tool row are gone.
  const accessStart = appSource.indexOf('function renderAccess(data)');
  const accessEnd = appSource.indexOf('async function submitAccessForm(', accessStart);
  assert.ok(accessStart > 0 && accessEnd > accessStart, 'renderAccess source found');
  const accessSource = appSource.slice(accessStart, accessEnd);
  assert.equal(accessSource.includes('page-desc'), false, 'Access page description is removed');
  assert.equal(accessSource.includes('آدرس عمومی سرور برای ساخت لینک ورود پنل'), false, 'first description sentence is removed');
  assert.equal(accessSource.includes('برای IP گواهی خودکار صادر نمی‌شود'), false, 'IP certificate sentence is removed');
  assert.equal(accessSource.includes('<dt>ابزار SSL خودکار</dt>'), false, 'automatic SSL tool row is removed from the KV card');
  assert.ok(accessSource.includes('دامنه، IP و HTTPS</div>'), 'Access card title is "دامنه، IP و HTTPS"');
  assert.equal(accessSource.includes('دامنه، IP و HTTPS خودکار'), false, 'automatic is removed from the Access card title');
  assert.ok(accessSource.includes('<dt>مسیر محرمانهٔ پنل</dt>') && accessSource.includes('<dt>پورت پنل</dt>'), 'secret path and port rows remain');
  assert.ok(accessSource.includes('از بخش «تنظیمات» قابل تغییرند'), 'Access page points to Settings for port/path changes');
  assert.equal(accessSource.includes('از این صفحه قابل تغییر نیستند'), false, 'stale "cannot change here" note is gone');
  assert.equal(accessSource.includes('خالی بگذارید یا admin وارد کند'), false, 'stale empty-username login note is gone');
  assert.ok(accessSource.includes('ورود مدیر اصلی و مدیران فرعی با نام کاربری و رمز عبور انجام می‌شود.'), 'login links note updated');

  // Login: username is required and always posted.
  const loginStart = appSource.indexOf('function renderLogin()');
  const loginEnd = appSource.indexOf('function onSessionExpired()', loginStart);
  const loginSource = appSource.slice(loginStart, loginEnd);
  assert.ok(loginStart > 0 && loginEnd > loginStart, 'renderLogin source found');
  assert.match(loginSource, /id="login-username"[^>]*\brequired\b/, 'username input has the required attribute');
  assert.equal(loginSource.includes('می‌توانید خالی بگذارید'), false, 'old empty-username hint is removed');
  const submitStart = appSource.indexOf('async function submitLogin(form)');
  const submitSource = appSource.slice(submitStart, submitStart + 2500);
  assert.ok(submitStart > 0, 'submitLogin source found');
  assert.ok(submitSource.includes('if (!username)') && submitSource.includes('نام کاربری را وارد کنید.'), 'client validates the username');
  assert.ok(submitSource.includes('body: { username, password }'), 'login request always sends a username');
  assert.equal(submitSource.includes('username ? { username, password } : { password }'), false, 'password-only login payload is removed');

  // Settings: panel port/path card with random path button and redirect helper.
  const settingsStart = appSource.indexOf('function renderSettings(data)');
  const settingsEnd = appSource.indexOf('function generateRandomBasePath()', settingsStart);
  assert.ok(settingsStart > 0 && settingsEnd > settingsStart, 'renderSettings source found');
  const settingsSource = appSource.slice(settingsStart, settingsEnd);
  for (const marker of [
    'data-form="panel-address"',
    'id="s-panel-port"',
    'id="s-base-path"',
    'data-action="generate-base-path"',
    'data-target="s-base-path"',
    'ساخت مسیر رندوم',
    'ذخیرهٔ پورت و مسیر پنل',
    'پورت و مسیر پنل',
  ]) {
    assert.ok(settingsSource.includes(marker), `Settings panel-address card contains ${marker}`);
  }
  assert.ok(settingsSource.includes('${panelAddressCard}'), 'panel address card is rendered in Settings');
  assert.ok(appSource.includes('function generateRandomBasePath()'), 'random path helper exists');
  assert.match(appSource, /function generateRandomBasePath\(\)[\s\S]*?return `\/pg-\$\{Array\.from\(bytes/, 'random path helper returns an /pg-<hex> path');
  assert.ok(appSource.includes('function panelAddressRedirectUrl(nextPort, nextPath, oldPort)'), 'redirect URL helper exists');
  assert.ok(appSource.includes('async function submitPanelAddressForm(form)'), 'panel address submit helper exists');
  assert.ok(appSource.includes("api('PUT', '/api/settings/panel/address'"), 'submit helper calls the panel address endpoint');
  assert.ok(appSource.includes('location.replace(panelAddressRedirectUrl(nextPort, nextPath, oldPort))'), 'submit helper redirects to the new address');
  assert.ok(appSource.includes("case 'panel-address': await submitPanelAddressForm(form); break;"), 'form submit case is wired');
  assert.ok(appSource.includes("case 'generate-base-path': {"), 'click action for random path is wired');
  assert.ok(appSource.includes("'settings.panel_address_updated': 'تغییر پورت یا مسیر پنل'"), 'audit label for panel address change exists');
  assert.equal(appSource.includes('خالی بگذارد یا admin وارد کند'), false, 'no page still claims the owner may leave the username empty');

  // exact English dictionary entries requested in batch 21
  const exact = {
    'دامنه، IP و HTTPS': 'Domain, IP and HTTPS',
    'دامنه با HTTPS خودکار': 'Domain with automatic HTTPS',
    'دامنه (بدون SSL)': 'Domain (no SSL)',
    'آی‌پی سرور': 'Server IP',
    'تغییر پورت یا مسیر پنل': 'Panel port or path changed',
    'پورت و مسیر پنل': 'Panel port and path',
    'پورت پنل': 'Panel port',
    'ساخت مسیر رندوم': 'Generate random path',
    'ذخیرهٔ پورت و مسیر پنل': 'Save panel port and path',
    'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳) باشد.': 'Panel port must be a number between 1 and 65535 (excluding 80 and 443).',
    'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.': 'Panel port must be a number between 1 and 65535 (excluding 80).',
    'پورت پنل نمی‌تواند با پورت داخلی شنود پنل یکسان باشد.': 'The panel port cannot be the same as the internal panel listen port.',
    'برای غیرفعال‌سازی HTTPS خودکار، ابتدا پورت پنل را در بخش تنظیمات به پورتی غیر از ۸۰ و ۴۴۳ تغییر دهید.': 'To disable automatic HTTPS, first change the panel port in Settings to a port other than 80 or 443.',
    'با فعال‌بودن HTTPS خودکار، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.': 'With automatic HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.',
    'برای تغییر پورت و مسیر به بخش تنظیمات بروید': 'To change the port or path, go to Settings',
    'نام کاربری را وارد کنید.': 'Enter the username.',
  };
  for (const [fa, en] of Object.entries(exact)) {
    const escaped = fa.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`"${escaped}":\\s*"${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
    assert.match(i18nSource, pattern, `i18n dictionary translates ${JSON.stringify(fa)}`);
  }
  assert.equal(i18nSource.includes('The owner can leave the username empty or enter admin'), false, 'stale empty-username translation is gone');
  assert.equal(i18nSource.includes('"دامنه، IP و HTTPS خودکار"'), false, 'stale automatic Access card title translation is gone');

  // Batch 22: one unified public panel port; HTTPS locks login to the domain only.
  assert.equal(appSource.includes('id="a-https-port"'), false, 'the separate HTTPS port field is removed from the Access form');
  assert.equal(appSource.includes('form.querySelector(\'#a-https-port\')'), false, 'the Access form no longer reads an HTTPS port');
  assert.ok(appSource.includes('function syncAccessLoginModeForSsl(form)'), 'login-mode lock helper exists');
  assert.ok(appSource.includes('id="a-login-mode"') && appSource.includes('data-role="login-mode-hint"'), 'login mode select and its hint exist');
  const syncStart = appSource.indexOf('function syncAccessLoginModeForSsl(form)');
  const syncEnd = appSource.indexOf('function syncAccessSslFromDomain(form)', syncStart);
  const syncSource = appSource.slice(syncStart, syncEnd);
  assert.ok(syncSource.includes("loginSelect.value = 'domain'") && syncSource.includes('loginSelect.disabled = true'), 'checking SSL forces and locks domain-only login');
  assert.ok(syncSource.includes('loginSelect.disabled = false'), 'unchecking SSL unlocks the login mode');
  const accessSubmitStart = appSource.indexOf('async function submitAccessForm(form)');
  const submitAccessSource = appSource.slice(accessSubmitStart, appSource.indexOf('function renderSettings(', accessSubmitStart));
  assert.ok(submitAccessSource.includes("const loginMode = sslEnabled ? 'domain' :"), 'submit forces domain-only login when SSL is on');
  assert.ok(submitAccessSource.includes("api('PUT', '/api/settings/access', { body: { domain, publicIp, sslEnabled, loginMode } })"), 'submitAccessForm sends no separate HTTPS port');
  assert.equal(submitAccessSource.includes('httpsPort'), false, 'submitAccessForm no longer submits an HTTPS port');
  assert.ok(appSource.includes('const httpsExample = `https://دامنه${panelPort !== 443 ? `:${panelPort}` : \'\'}'), 'the access guide reflects the unified panel port');
  assert.ok(appSource.includes('const sslActive = Boolean(data.sslActive);') && appSource.includes('panelPortHint') && appSource.includes('panelAddressNote'), 'Settings knows whether HTTPS fronts the unified panel port');
  assert.equal(appSource.includes('پورت HTTPS خودکار'), false, 'the old automatic HTTPS port field copy is gone');
  assert.equal(i18nSource.includes('"پورت HTTPS خودکار"'), false, 'stale automatic HTTPS port translation is gone');
});

test('panel address: validation, conflicts, RBAC and no_changes', async (t) => {
  const env = await startTestApp({
    init: {
      basePath: OLD_PATH,
      panelPort: 8080,
      publicIp: '203.0.113.10',
      inbounds: [normalizeInbound({ name: 'Socks Main', protocol: 'socks5', port: 1080, listenHost: '127.0.0.1' })],
    },
  });
  t.after(() => env.close());

  const anon = new RawClient(env.baseUrl, env.basePath);
  const anonRes = await anon.api('PUT', '/api/settings/panel/address', { body: { basePath: '/pg-nope' } });
  assert.equal(anonRes.status, 401);
  assert.equal(anonRes.data.code, 'unauthenticated');

  const owner = await loginClient(env);
  const panel = await owner.api('GET', '/api/settings/panel');
  assert.equal(panel.status, 200);
  assert.deepEqual(panel.data.address, { panelPort: 8080, basePath: OLD_PATH });
  assert.deepEqual(Object.keys(panel.data.settings).sort(), ['loginBlockMinutes', 'loginMaxFailures', 'sessionTtlHours', 'theme']);
  assert.equal(panel.data.owner.username, 'admin');

  // Invalid ports.
  for (const badPort of [80, 443, 0, 70000, -1, 65536, 'abc', '1.5', '', '  ', null, true]) {
    const res = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: badPort } });
    assert.equal(res.status, 400, `port ${JSON.stringify(badPort)} -> ${JSON.stringify(res.data)}`);
    assert.equal(res.data.code, 'invalid_panel_port', `port ${JSON.stringify(badPort)}`);
  }

  // Port conflicts with inbound ports (there is no separate HTTPS port any more,
  // and 80/443 are already rejected as invalid above while HTTPS is off).
  const inboundConflict = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: 1080 } });
  assert.equal(inboundConflict.status, 400);
  assert.equal(inboundConflict.data.code, 'panel_port_conflict');
  assert.match(inboundConflict.data.error, /Socks Main/);

  // Invalid base paths.
  for (const badPath of [
    '', '   ', '/', '///', '/api', '/API', '/assets', '/assets/app.js', '/health', '/favicon.ico',
    '/a', '/bad path', '/pg//x', '/pg/../x', '/pg/./x', `/${'x'.repeat(90)}`, 123, null, ['/pg-x'],
  ]) {
    const res = await owner.api('PUT', '/api/settings/panel/address', { body: { basePath: badPath } });
    assert.equal(res.status, 400, `path ${JSON.stringify(badPath)} -> ${JSON.stringify(res.data)}`);
    assert.equal(res.data.code, 'invalid_base_path', `path ${JSON.stringify(badPath)}`);
  }

  // Nothing changed.
  for (const body of [{}, { panelPort: 8080 }, { basePath: OLD_PATH }, { basePath: `${OLD_PATH}/` }, { panelPort: '8080', basePath: OLD_PATH }]) {
    const res = await owner.api('PUT', '/api/settings/panel/address', { body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.data.code, 'no_changes', JSON.stringify(body));
  }

  // All rejected requests left state, disk and routes untouched.
  assert.equal(env.app.state.settings.panelPort, 8080);
  assert.equal(env.app.state.settings.basePath, OLD_PATH);
  assert.equal(env.app.state.audit.some((entry) => entry.action === 'settings.panel_address_updated'), false);
  const disk = readDiskState(env);
  assert.equal(disk.settings.panelPort, 8080);
  assert.equal(disk.settings.basePath, OLD_PATH);
  const meta = await getJson(`${env.baseUrl}${OLD_PATH}/api/meta`);
  assert.equal(meta.basePath, OLD_PATH);
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200);
});

test('panel address: path change hands the session cookie over and persists', async (t) => {
  const env = await startTestApp({ init: { basePath: OLD_PATH, panelPort: 8080 } });
  t.after(() => env.close());
  const client = await loginClient(env);
  assert.ok(client.cookie.startsWith('pg_session='), 'client holds a session cookie');

  const res = await client.api('PUT', '/api/settings/panel/address', { body: { basePath: '/pg-newpath' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.changed, { panelPort: false, basePath: true, sslReapplied: false });
  assert.deepEqual(res.data.address, { panelPort: 8080, basePath: '/pg-newpath' });
  assert.deepEqual(res.data.previous, { panelPort: 8080, basePath: OLD_PATH });
  assert.equal(res.data.access.basePath, '/pg-newpath');
  assert.deepEqual(res.data.panel.address, { panelPort: 8080, basePath: '/pg-newpath' });
  assert.deepEqual(Object.keys(res.data.panel.settings).sort(), ['loginBlockMinutes', 'loginMaxFailures', 'sessionTtlHours', 'theme']);

  // Two Set-Cookie headers: expire the old path-scoped cookie and set the same token on the new path.
  const cookies = res.setCookies.filter((line) => line.startsWith('pg_session='));
  assert.equal(cookies.length, 2, JSON.stringify(res.setCookies));
  assert.equal(cookies[0], `pg_session=; Path=${OLD_PATH}; Max-Age=0; HttpOnly; SameSite=Strict`);
  assert.ok(cookies[1].startsWith(`${client.cookie}; Path=/pg-newpath; Max-Age=`), cookies[1]);
  assert.ok(cookies[1].endsWith('; HttpOnly; SameSite=Strict'), cookies[1]);
  const maxAge = Number(/Max-Age=(\d+)/.exec(cookies[1])[1]);
  assert.ok(maxAge > 0 && maxAge <= 168 * 3600, `new cookie Max-Age=${maxAge}`);

  // Old path no longer resolves; new path serves the panel.
  const oldMeta = await httpGet(`${env.baseUrl}${OLD_PATH}/api/meta`);
  assert.equal(oldMeta.status, 404);
  const oldPage = await httpGet(`${env.baseUrl}${OLD_PATH}/`);
  assert.equal(oldPage.status, 404);
  const meta = await getJson(`${env.baseUrl}/pg-newpath/api/meta`);
  assert.equal(meta.basePath, '/pg-newpath');
  const page = await httpGet(`${env.baseUrl}/pg-newpath/`);
  assert.equal(page.status, 200);
  assert.ok(page.text.includes('assets/app.js?v=23'), 'new path serves the panel shell');

  // The existing session (same cookie token) keeps working on the new path.
  client.basePath = '/pg-newpath';
  const me = await client.api('GET', '/api/auth/me');
  assert.equal(me.status, 200, JSON.stringify(me.data));
  assert.equal(me.data.user.username, 'admin');
  assert.equal(me.data.user.isOwner, true);

  // Audit and disk persistence.
  const audit = env.app.state.audit.filter((entry) => entry.action === 'settings.panel_address_updated');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor, 'admin');
  assert.equal(audit[0].details, `port=8080->8080 path=${OLD_PATH}->/pg-newpath`);
  const disk = readDiskState(env);
  assert.equal(disk.settings.basePath, '/pg-newpath');
  assert.equal(disk.settings.panelPort, 8080);
  assert.equal(disk.settings.httpsPort, 8080, 'the compatibility HTTPS port mirrors the unified panel port');

  // The old path is gone even for an authenticated client.
  const stale = await client.request('GET', `${OLD_PATH}/api/auth/me`);
  assert.equal(stale.status, 404);
});

test('panel address: sub-admin with settings-write can change the path', async (t) => {
  const env = await startTestApp({ init: { basePath: OLD_PATH, panelPort: 8080 } });
  t.after(() => env.close());
  const owner = await loginClient(env);
  const created = await owner.api('POST', '/api/users', {
    body: { username: 'subadmin', password: 'SubAdminPass123', role: 'admin' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));

  const sub = await loginClient(env, 'SubAdminPass123', 'subadmin');
  const panel = await sub.api('GET', '/api/settings/panel');
  assert.equal(panel.status, 200);
  assert.deepEqual(panel.data.address, { panelPort: 8080, basePath: OLD_PATH });
  assert.deepEqual(Object.keys(panel.data.settings).sort(), ['loginBlockMinutes', 'loginMaxFailures', 'sessionTtlHours', 'theme']);
  assert.equal(panel.data.canManageOwner, false);
  assert.equal(panel.data.owner, null);

  const res = await sub.api('PUT', '/api/settings/panel/address', { body: { basePath: '/pg-subpath' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.changed, { panelPort: false, basePath: true, sslReapplied: false });
  assert.deepEqual(res.data.panel.address, { panelPort: 8080, basePath: '/pg-subpath' });
  assert.equal(res.data.panel.canManageOwner, false);

  const audit = env.app.state.audit.filter((entry) => entry.action === 'settings.panel_address_updated');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor, 'subadmin');
  assert.equal(audit[0].details, `port=8080->8080 path=${OLD_PATH}->/pg-subpath`);

  sub.basePath = '/pg-subpath';
  const subMe = await sub.api('GET', '/api/auth/me');
  assert.equal(subMe.status, 200);
  assert.equal(subMe.data.user.username, 'subadmin');
  assert.equal(subMe.data.user.role, 'admin');
  owner.basePath = '/pg-subpath';
  const ownerMe = await owner.api('GET', '/api/auth/me');
  assert.equal(ownerMe.status, 200);
  assert.equal(ownerMe.data.user.isOwner, true);
});

test('panel address: port change rebinds the live server and survives restart', async (t) => {
  const env = await startTestApp({ init: { basePath: OLD_PATH, panelPort: 8080 } });
  let restarted = null;
  t.after(async () => {
    if (restarted) await restarted.close();
    await env.close();
  });
  const client = await loginClient(env);
  const oldPort = Number(new URL(env.baseUrl).port);
  const nextPort = await freePort();
  assert.notEqual(nextPort, oldPort);

  const res = await client.api('PUT', '/api/settings/panel/address', { body: { panelPort: nextPort } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.changed, { panelPort: true, basePath: false, sslReapplied: false });
  assert.deepEqual(res.data.address, { panelPort: nextPort, basePath: OLD_PATH });
  assert.deepEqual(res.data.previous, { panelPort: 8080, basePath: OLD_PATH });
  assert.equal(res.setCookies.filter((line) => line.startsWith('pg_session=')).length, 0, 'port-only change does not reset cookies');

  assert.equal(env.app.state.settings.panelPort, nextPort);
  assert.equal(env.app.state.settings.httpsPort, nextPort, 'the HTTPS alias follows the unified port');
  assert.equal(env.app.config.port, nextPort);
  assert.equal(readDiskState(env).settings.panelPort, nextPort);
  assert.equal(readDiskState(env).settings.httpsPort, nextPort);
  const audit = env.app.state.audit.filter((entry) => entry.action === 'settings.panel_address_updated');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].details, `port=8080->${nextPort} path=${OLD_PATH}->${OLD_PATH}`);

  // The old listener closes after the response; the new one serves the panel right away.
  await waitPortClosed(oldPort);
  env.baseUrl = `http://127.0.0.1:${nextPort}`;
  client.baseUrl = env.baseUrl;
  const meta = await getJson(`${env.baseUrl}${OLD_PATH}/api/meta`);
  assert.equal(meta.basePath, OLD_PATH);
  const page = await httpGet(`${env.baseUrl}${OLD_PATH}/`);
  assert.equal(page.status, 200);
  const me = await client.api('GET', '/api/auth/me');
  assert.equal(me.status, 200);

  // Combined port + path change in one request.
  const thirdPort = await freePort();
  assert.notEqual(thirdPort, nextPort);
  const combined = await client.api('PUT', '/api/settings/panel/address', { body: { panelPort: thirdPort, basePath: '/pg-third' } });
  assert.equal(combined.status, 200, JSON.stringify(combined.data));
  assert.deepEqual(combined.data.changed, { panelPort: true, basePath: true, sslReapplied: false });
  const combinedCookies = combined.setCookies.filter((line) => line.startsWith('pg_session='));
  assert.equal(combinedCookies.length, 2, 'combined change hands the cookie over to the new path');
  assert.equal(combinedCookies[0], `pg_session=; Path=${OLD_PATH}; Max-Age=0; HttpOnly; SameSite=Strict`);
  assert.ok(combinedCookies[1].includes('; Path=/pg-third; Max-Age='), combinedCookies[1]);
  await waitPortClosed(nextPort);
  env.baseUrl = `http://127.0.0.1:${thirdPort}`;
  client.baseUrl = env.baseUrl;
  client.basePath = '/pg-third';
  const me2 = await client.api('GET', '/api/auth/me');
  assert.equal(me2.status, 200);
  assert.equal((await httpGet(`${env.baseUrl}${OLD_PATH}/api/meta`)).status, 404);

  // Close and restart without a port override: the saved panel port wins over PROXYGATE_PORT.
  await env.close();
  const config = loadConfig({
    PROXYGATE_DATA_DIR: env.dataDir,
    PROXYGATE_HOST: '127.0.0.1',
    PROXYGATE_PORT: '0',
    PROXYGATE_TELEGRAM_API: 'http://telegram.invalid',
  });
  restarted = new Application({
    config,
    autoRestart: false,
    logger: silentLogger,
    sslRunner: async () => ({ ok: true, output: 'stub' }),
    dnsLookup: async () => [],
    certProbe: async () => ({ ok: true }),
    httpsProbe: async () => ({ ok: true }),
    telegramFetch: async () => new Response(JSON.stringify({ ok: true, result: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    telegramPollTimeoutSec: 0,
    telegramEmptyPollDelayMs: 20,
    readyTimeoutMs: 2000,
  });
  await restarted.initialize();
  const address = await restarted.listen();
  assert.equal(address.port, thirdPort, 'restart listens on the saved panel port');
  assert.equal(restarted.state.settings.basePath, '/pg-third');
  const metaAfterRestart = await getJson(`http://127.0.0.1:${thirdPort}/pg-third/api/meta`);
  assert.equal(metaAfterRestart.basePath, '/pg-third');
  await restarted.close();
  restarted = null;
});

test('panel address: port already in use is rejected without touching state', async (t) => {
  const env = await startTestApp({ init: { basePath: OLD_PATH, panelPort: 8080 } });
  t.after(() => env.close());
  const blocker = net.createServer();
  await new Promise((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => blocker.close(() => resolve())));
  const busyPort = blocker.address().port;

  const owner = await loginClient(env);
  const beforePort = env.app.config.port;
  const res = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: busyPort } });
  assert.equal(res.status, 400, JSON.stringify(res.data));
  assert.equal(res.data.code, 'panel_port_in_use');
  assert.match(res.data.error, new RegExp(String(busyPort)));

  assert.equal(env.app.state.settings.panelPort, 8080);
  assert.equal(env.app.config.port, beforePort);
  assert.equal(readDiskState(env).settings.panelPort, 8080);
  assert.equal(env.app.state.audit.some((entry) => entry.action === 'settings.panel_address_updated'), false);
  // The untouched server still answers on the original address.
  const meta = await getJson(`${env.baseUrl}${OLD_PATH}/api/meta`);
  assert.equal(meta.basePath, OLD_PATH);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
});

test('panel address: SSL-active port change reapplies the helper on the unified public port and path-only does not', async (t) => {
  const sslCalls = [];
  const sslRunner = async (args) => {
    sslCalls.push(args);
    return { ok: true, output: 'stub' };
  };
  const publicPort = await freePort();
  const internalPort = await freePort();
  const env = await startTestApp({
    portOverride: internalPort,
    init: {
      basePath: OLD_PATH,
      panelPort: publicPort,
      internalPanelPort: internalPort,
      publicIp: '203.0.113.10',
      domain: 'panel.example.com',
      sslEnabled: true,
      sslApplied: true,
      inbounds: [normalizeInbound({ name: 'Socks Main', protocol: 'socks5', port: 1080, listenHost: '127.0.0.1' })],
    },
    sslRunner,
  });
  t.after(() => env.close());
  const owner = new RawClient(env.baseUrl, env.basePath, { hostHeader: `panel.example.com:${publicPort}` });
  const loginRes = await owner.login(PASSWORD);
  assert.equal(loginRes.status, 200, JSON.stringify(loginRes.data));
  assert.equal(Number(new URL(env.baseUrl).port), internalPort, 'Node serves the panel on the internal loopback port');
  assert.equal(env.app.state.settings.sslApplied, true);
  assert.equal(env.app.httpServer.address().port, internalPort);

  // Path-only change with SSL active must not call the SSL helper and keeps Node on loopback.
  const pathRes = await owner.api('PUT', '/api/settings/panel/address', { body: { basePath: '/pg-sslpath' } });
  assert.equal(pathRes.status, 200, JSON.stringify(pathRes.data));
  assert.deepEqual(pathRes.data.changed, { panelPort: false, basePath: true, sslReapplied: false });
  assert.equal(sslCalls.length, 0, 'path-only change never touches Caddy');
  assert.equal(env.app.state.settings.sslApplied, true);
  owner.basePath = '/pg-sslpath';

  // Rejected ports while HTTPS is active: 80 stays reserved, the internal loopback
  // port and inbound ports are off-limits, and nothing touches Caddy.
  const port80 = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: 80 } });
  assert.equal(port80.status, 400);
  assert.equal(port80.data.code, 'invalid_panel_port');
  assert.match(port80.data.error, /به‌جز ۸۰/);
  const internalConflict = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: internalPort } });
  assert.equal(internalConflict.status, 400);
  assert.equal(internalConflict.data.code, 'panel_port_conflict');
  const inboundConflict = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: 1080 } });
  assert.equal(inboundConflict.status, 400);
  assert.equal(inboundConflict.data.code, 'panel_port_conflict');
  assert.match(inboundConflict.data.error, /Socks Main/);
  assert.equal(sslCalls.length, 0);

  // Port change: Caddy takes the new public port and proxies to the unchanged internal port.
  const portA = await freePort();
  assert.notEqual(portA, publicPort);
  const resA = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: portA } });
  assert.equal(resA.status, 200, JSON.stringify(resA.data));
  assert.deepEqual(resA.data.changed, { panelPort: true, basePath: false, sslReapplied: true });
  assert.deepEqual(resA.data.address, { panelPort: portA, basePath: '/pg-sslpath' });
  assert.deepEqual(resA.data.previous, { panelPort: publicPort, basePath: '/pg-sslpath' });
  assert.deepEqual(sslCalls, [['apply', 'panel.example.com', String(internalPort), String(portA)]]);
  assert.equal(env.app.state.settings.sslApplied, true);
  assert.equal(env.app.state.settings.panelPort, portA);
  assert.equal(env.app.state.settings.httpsPort, portA, 'the compatibility HTTPS port mirrors the unified port');
  assert.equal(env.app.state.settings.internalPanelPort, internalPort, 'the internal loopback port is unchanged');
  assert.equal(env.app.config.port, portA);
  assert.equal(env.app.httpServer.address().port, internalPort, 'Node does not rebind while Caddy fronts the panel');
  const diskA = readDiskState(env);
  assert.equal(diskA.settings.panelPort, portA);
  assert.equal(diskA.settings.httpsPort, portA);
  assert.equal(diskA.settings.internalPanelPort, internalPort);
  const audit = env.app.state.audit.filter((entry) => entry.action === 'settings.panel_address_updated');
  assert.equal(audit[audit.length - 1].details, `port=${publicPort}->${portA} path=/pg-sslpath->/pg-sslpath`);

  // No listener move happened: the same internal listener keeps answering.
  const access = await owner.api('GET', '/api/settings/access');
  assert.equal(access.status, 200);
  assert.equal(access.data.access.loginMode, 'domain');
  assert.equal('httpsPort' in access.data.access, false);
  assert.deepEqual(access.data.access.loginUrls.map((u) => u.url), [`https://panel.example.com:${portA}/pg-sslpath/`], 'HTTPS login uses only the domain on the unified port (no IP link)');
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
  assert.equal((await httpGet(`${env.baseUrl}/pg-sslpath/`)).status, 200);

  // Port 443 is a valid unified HTTPS port while automatic HTTPS is active.
  const res443 = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: 443 } });
  assert.equal(res443.status, 200, JSON.stringify(res443.data));
  assert.deepEqual(sslCalls[1], ['apply', 'panel.example.com', String(internalPort), '443']);
  assert.equal(res443.data.changed.sslReapplied, true);
  assert.deepEqual(res443.data.access.loginUrls.map((u) => u.url), ['https://panel.example.com/pg-sslpath/']);
  assert.equal(env.app.state.settings.panelPort, 443);
  assert.equal(env.app.state.settings.httpsPort, 443);

  // A later non-default port still forwards internal + the new public port.
  const portB = await freePort();
  assert.notEqual(portB, portA);
  const resB = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: portB } });
  assert.equal(resB.status, 200, JSON.stringify(resB.data));
  assert.deepEqual(sslCalls, [
    ['apply', 'panel.example.com', String(internalPort), String(portA)],
    ['apply', 'panel.example.com', String(internalPort), '443'],
    ['apply', 'panel.example.com', String(internalPort), String(portB)],
  ]);
  assert.equal(resB.data.changed.sslReapplied, true);
  assert.deepEqual(resB.data.access.loginUrls.map((u) => u.url), [`https://panel.example.com:${portB}/pg-sslpath/`]);
  assert.equal(env.app.state.settings.panelPort, portB);
  assert.equal(env.app.state.settings.httpsPort, portB);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
  assert.equal((await httpGet(`${env.baseUrl}/pg-sslpath/`)).status, 200);
});

test('panel address: SSL helper failure rolls back the port/path change', async (t) => {
  const failPort = await freePort();
  const publicPort = await freePort();
  const internalPort = await freePort();
  const sslCalls = [];
  const sslRunner = async (args) => {
    sslCalls.push(args);
    if (args[3] === String(failPort)) {
      throw new Error('caddy reload failed');
    }
    return { ok: true, output: 'stub' };
  };
  const env = await startTestApp({
    portOverride: internalPort,
    init: {
      basePath: OLD_PATH,
      panelPort: publicPort,
      internalPanelPort: internalPort,
      publicIp: '203.0.113.10',
      domain: 'panel.example.com',
      sslEnabled: true,
      sslApplied: true,
    },
    sslRunner,
  });
  t.after(() => env.close());
  const owner = new RawClient(env.baseUrl, env.basePath, { hostHeader: `panel.example.com:${publicPort}` });
  assert.equal((await owner.login(PASSWORD)).status, 200);
  const originalConfigPort = env.app.config.port;

  const res = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: failPort, basePath: '/pg-should-not-stick' } });
  assert.equal(res.status, 502, JSON.stringify(res.data));
  assert.equal(res.data.code, 'ssl_helper_failed');
  assert.match(res.data.error, /caddy reload failed/);
  assert.deepEqual(sslCalls, [['apply', 'panel.example.com', String(internalPort), String(failPort)]]);
  assert.equal(res.setCookies.filter((line) => line.startsWith('pg_session=')).length, 0, 'failed change does not touch cookies');

  // Nothing was persisted or swapped.
  assert.equal(env.app.state.settings.panelPort, publicPort);
  assert.equal(env.app.state.settings.httpsPort, publicPort);
  assert.equal(env.app.state.settings.internalPanelPort, internalPort);
  assert.equal(env.app.state.settings.basePath, OLD_PATH);
  assert.equal(env.app.state.settings.sslApplied, true);
  assert.equal(env.app.config.port, originalConfigPort);
  const disk = readDiskState(env);
  assert.equal(disk.settings.panelPort, publicPort);
  assert.equal(disk.settings.httpsPort, publicPort);
  assert.equal(disk.settings.basePath, OLD_PATH);
  assert.equal(env.app.state.audit.some((entry) => entry.action === 'settings.panel_address_updated'), false);

  // The same listener keeps serving the old path; the new path never existed.
  assert.equal((await httpGet(`${env.baseUrl}${OLD_PATH}/api/meta`)).status, 200);
  assert.equal((await httpGet(`${env.baseUrl}/pg-should-not-stick/api/meta`)).status, 404);
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200);

  // A later successful port change still works after the failed attempt.
  const okPort = await freePort();
  const ok = await owner.api('PUT', '/api/settings/panel/address', { body: { panelPort: okPort } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(sslCalls, [
    ['apply', 'panel.example.com', String(internalPort), String(failPort)],
    ['apply', 'panel.example.com', String(internalPort), String(okPort)],
  ]);
  assert.equal(env.app.state.settings.panelPort, okPort);
  assert.equal(env.app.state.settings.httpsPort, okPort);
  assert.equal(env.app.state.settings.basePath, OLD_PATH);
});
