'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');

const { Socks5Server } = require('../src/socks5');
const { normalizeInbound, createProxyUser } = require('../src/inbounds');
const {
  startTestApp, Client, loginClient, freePort, startEchoServer, socks5Echo,
} = require('./helpers');

const PASSWORD = 'TestPassword123!';

test('api: secret base path hides everything else and static assets are served locally', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const client = new Client(env.baseUrl, env.basePath);

  // Outside the secret path: a plain 404 with no hint that a panel exists.
  for (const hidden of ['/', '/index.html', '/api/meta', '/pg-testpanelx/', '/admin', '/assets/app.js', '/assets/i18n.js']) {
    const res = await client.raw('GET', hidden);
    assert.equal(res.status, 404, `expected 404 for ${hidden}`);
    assert.equal(await res.text(), 'Not Found');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-powered-by'), null);
  }

  // The bare secret path redirects to the trailing-slash URL.
  const redirect = await client.raw('GET', env.basePath);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), `${env.basePath}/`);

  const page = await client.raw('GET', `${env.basePath}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const html = await page.text();
  assert.match(html, /ProxyGate/);
  assert.match(html, /assets\/styles\.css/);
  assert.match(html, /assets\/i18n\.js/);
  assert.match(html, /assets\/app\.js/);
  // The bilingual helper loads before the app so the stored language applies on first paint.
  assert.ok(html.indexOf('assets/i18n.js') < html.indexOf('assets/app.js'));
  assert.match(html, /dir="rtl"/);
  assert.match(html, /lang="fa"/);
  // No external resources and no inline scripts (CSP blocks them anyway).
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /https?:\/\/(?!t\.me|telegram\.me)/);

  for (const [asset, type] of [
    ['/assets/app.js', /javascript/],
    ['/assets/i18n.js', /javascript/],
    ['/assets/styles.css', /text\/css/],
    ['/assets/favicon.svg', /image\/svg\+xml/],
    ['/assets/fonts/Vazirmatn-Regular.woff2', /font\/woff2/],
    ['/assets/fonts/Vazirmatn-Bold.woff2', /font\/woff2/],
  ]) {
    const res = await client.raw('GET', `${env.basePath}${asset}`);
    assert.equal(res.status, 200, asset);
    assert.match(res.headers.get('content-type'), type, asset);
    assert.ok((await res.arrayBuffer()).byteLength > 100, asset);
  }

  // Unknown assets and path traversal attempts never reach the filesystem.
  for (const bad of [
    `${env.basePath}/assets/unknown.js`,
    `${env.basePath}/assets/%2e%2e%2f%2e%2e%2fstate.json`,
    `${env.basePath}/assets/..%2fstate.json`,
    `${env.basePath}/index.htm`,
    `${env.basePath}/api`,
  ]) {
    const res = await client.raw('GET', bad);
    assert.equal(res.status, 404, bad);
  }
  const traversalBody = await (await client.raw('GET', `${env.basePath}/assets/%2e%2e%2f%2e%2e%2fstate.json`)).text();
  assert.doesNotMatch(traversalBody, /passwordHash/);

  const meta = await client.api('GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.data.name, 'ProxyGate');
  assert.equal(meta.data.version, '1.1.1');
  assert.equal(meta.data.basePath, env.basePath);
  assert.equal(meta.data.csrfHeader, 'X-Requested-With');
  assert.equal(meta.data.csrfValue, 'ProxyGate');
  assert.equal(meta.data.sslHelperAvailable, true);
  assert.equal(meta.data.minPasswordLength, 8);
  assert.deepEqual(meta.data.theme, {
    accent: 'blue', snow: 'white', snowDensity: 'normal', background: 'midnight', radius: 'rounded', density: 'comfortable',
  });

  // Only GET/HEAD are accepted for the page and assets.
  const post = await client.raw('POST', `${env.basePath}/`, { body: {} });
  assert.equal(post.status, 405);
});

test('api: password login, signed session cookies, CSRF/origin checks and rate limiting', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const client = new Client(env.baseUrl, env.basePath);

  // Mutating requests require the CSRF header.
  const noCsrf = await client.api('POST', '/api/auth/login', { body: { password: PASSWORD }, csrf: false });
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.data.code, 'csrf_missing');

  // Invalid JSON body is rejected cleanly.
  const badJson = await client.api('POST', '/api/auth/login', { body: '{not-json' });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.data.code, 'invalid_json');

  // Wrong password.
  const wrong = await client.login('definitely-wrong');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.code, 'invalid_credentials');
  assert.equal(env.app.state.audit.some((a) => a.action === 'auth.login_failed'), true);

  // Unauthenticated access to protected endpoints.
  const anon = await client.api('GET', '/api/dashboard');
  assert.equal(anon.status, 401);
  assert.equal(anon.data.code, 'unauthenticated');
  const anonMe = await client.api('GET', '/api/auth/me');
  assert.equal(anonMe.status, 401);

  // Methods are checked before authentication for known paths.
  const wrongMethod = await client.api('DELETE', '/api/meta');
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.data.code, 'method_not_allowed');
  const unknown = await client.api('GET', '/api/does-not-exist');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.code, 'not_found');

  // Owner logs in with the default owner username and password.
  const login = await client.login(PASSWORD);
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, 'owner');
  assert.equal(login.data.user.isOwner, true);
  assert.equal(login.data.user.username, 'admin');
  assert.deepEqual(login.data.user.permissions, ['*']);
  assert.equal(client.cookie.startsWith('pg_session='), true);
  const setCookie = login.setCookies.find((line) => line.startsWith('pg_session='));
  assert.ok(setCookie);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, new RegExp(`Path=${env.basePath}(?:;|$)`));
  assert.doesNotMatch(setCookie, /Secure/i, 'plain HTTP requests must still be able to log in');
  // Only a hash of the session token is stored server-side.
  const rawToken = decodeURIComponent(client.cookie.split('=')[1]);
  assert.equal(env.app.state.sessions.length, 1);
  assert.equal(env.app.state.sessions[0].tokenHash, crypto.createHash('sha256').update(rawToken).digest('hex'));
  assert.notEqual(env.app.state.sessions[0].tokenHash, rawToken);
  assert.equal(JSON.stringify(env.app.state).includes(rawToken), false);

  const me = await client.api('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.id, 'owner');

  // A forged cookie is rejected.
  const forged = new Client(env.baseUrl, env.basePath);
  forged.cookie = 'pg_session=forged-token';
  assert.equal((await forged.api('GET', '/api/auth/me')).status, 401);

  // Cross-origin mutations are blocked even with a valid session and CSRF header.
  const evil = await client.api('POST', '/api/auth/logout', { headers: { Origin: 'http://evil.example' } });
  assert.equal(evil.status, 403);
  assert.equal(evil.data.code, 'origin_mismatch');
  assert.equal((await client.api('GET', '/api/auth/me')).status, 200);

  // Same-origin requests pass and logout clears the cookie + server session.
  const logout = await client.api('POST', '/api/auth/logout', { headers: { Origin: env.baseUrl } });
  assert.equal(logout.status, 200);
  assert.equal(env.app.state.sessions.length, 0);
  assert.equal(client.cookie, '');
  assert.equal((await client.api('GET', '/api/auth/me')).status, 401);

  // Explicit username "admin" also maps to the owner.
  const adminLogin = await client.login(PASSWORD, 'admin');
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'owner');
  await client.api('POST', '/api/auth/logout');

  // The owner must supply a username; an empty or missing username is rejected.
  const blankUser = await new Client(env.baseUrl, env.basePath).login(PASSWORD, '');
  assert.equal(blankUser.status, 401);
  assert.equal(blankUser.data.code, 'invalid_credentials');
  const missingUser = await new Client(env.baseUrl, env.basePath).api('POST', '/api/auth/login', { body: { password: PASSWORD } });
  assert.equal(missingUser.status, 401);
  assert.equal(missingUser.data.code, 'invalid_credentials');

  // Brute-force limiting is per client IP (X-Forwarded-For is honored from loopback).
  const attacker = new Client(env.baseUrl, env.basePath);
  const headers = { 'X-Forwarded-For': '198.51.100.50' };
  for (let i = 0; i < 8; i += 1) {
    const res = await attacker.api('POST', '/api/auth/login', { body: { username: 'admin', password: `wrong-${i}` }, headers });
    assert.equal(res.status, 401, `failure ${i + 1}`);
  }
  const blocked = await attacker.api('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD }, headers });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.code, 'rate_limited');
  assert.ok(blocked.data.details.retryAfterSec > 0);
  // Even the correct password is refused while blocked, but other clients are unaffected.
  const other = new Client(env.baseUrl, env.basePath);
  assert.equal((await other.api('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD }, headers: { 'X-Forwarded-For': '198.51.100.51' } })).status, 200);
});

test('api: SOCKS5 container + proxy-user lifecycle — traffic, editable upstream, regenerate, start/stop and RBAC', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env);
  const echo = await startEchoServer();
  const upstreamPort = await freePort();
  const upstreamInbound = normalizeInbound({
    name: 'upstream-fixture',
    protocol: 'socks5',
    port: upstreamPort,
    listenHost: '127.0.0.1',
    mode: 'direct',
  });
  createProxyUser(upstreamInbound, { username: 'upstream-user', password: 'upstream-pass' });
  const upstream = new Socks5Server(upstreamInbound);
  await upstream.start();
  t.after(async () => {
    await upstream.stop();
    await echo.close();
  });

  // --- Create a direct SOCKS5 container on port P1. Inbounds carry no
  // credentials, so the engine stays down ("no_users") until a user is added.
  const p1 = await freePort();
  const created = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'Socks Main',
      protocol: 'socks5',
      port: p1,
      listenHost: '127.0.0.1',
      mode: 'direct',
      enabled: true,
      // Legacy container-level credentials must be ignored, never stored.
      socks5: { auth: true, username: 'alice', password: 'first-pass-123' },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  assert.equal(inbound.protocol, 'socks5');
  assert.equal(inbound.port, p1);
  assert.equal(inbound.mode, 'direct');
  assert.equal(inbound.enabled, true);
  assert.equal(inbound.state.status, 'no_users');
  assert.equal(inbound.effectivePublicHost, '203.0.113.10');
  assert.deepEqual(inbound.users, []);
  assert.deepEqual(inbound.userCounts, { total: 0, enabled: 0, blocked: 0 });
  assert.deepEqual(inbound.socks5, { auth: true });
  assert.equal(inbound.share.available, true);
  assert.equal(inbound.share.host, '203.0.113.10');
  assert.equal(inbound.share.port, p1);
  assert.equal(inbound.share.auth, true);
  assert.equal(inbound.share.uri, undefined, 'containers never expose credential links');
  assert.equal(inbound.share.tg, undefined);
  assert.equal(env.app.state.audit.some((a) => a.action === 'inbound.created'), true);
  await assert.rejects(
    socks5Echo({ proxyPort: p1, targetHost: '127.0.0.1', targetPort: echo.port }, 'no-users'),
    /ECONNREFUSED|connect/i,
    'no listener is opened while the container has no active user',
  );

  // --- First proxy user: the engine starts and real traffic flows through it.
  const added = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Ali', username: 'alice', password: 'first-pass-123' },
  });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const alice = added.data.user;
  assert.match(alice.id, /^pru_/);
  assert.equal(alice.name, 'Ali');
  assert.equal(alice.enabled, true);
  assert.equal(alice.username, 'alice');
  assert.equal(alice.password, 'first-pass-123');
  assert.equal(alice.links.available, true);
  assert.equal(alice.links.host, '203.0.113.10');
  assert.equal(alice.links.uri, `socks5://alice:first-pass-123@203.0.113.10:${p1}#Ali`);
  assert.equal(alice.links.tg, `tg://socks?server=203.0.113.10&port=${p1}&user=alice&pass=first-pass-123`);
  assert.equal(added.data.inbound.state.status, 'running');
  assert.deepEqual(added.data.inbound.userCounts, { total: 1, enabled: 1, blocked: 0 });
  assert.equal(added.data.inbound.users.length, 1);
  assert.equal(added.data.inbound.share.uri, undefined);
  assert.equal(env.app.state.audit.some((a) => a.action === 'proxy_user.created'), true);

  // Actual traffic through the newly started inbound with the user's credentials.
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'direct-ok'),
    'direct-ok',
  );
  await assert.rejects(
    socks5Echo({ proxyPort: p1, username: 'alice', password: 'wrong-pass', targetHost: '127.0.0.1', targetPort: echo.port }, 'bad-pass'),
    /socks auth rejected/,
  );

  const dash = await owner.api('GET', '/api/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.stats.inboundsTotal, 1);
  assert.equal(dash.data.stats.inboundsRunning, 1);
  // One successful connection plus one rejected bad-password attempt.
  assert.equal(dash.data.stats.totalConnections, 2);
  assert.ok(dash.data.stats.bytesUp >= 9);
  assert.equal(dash.data.stats.proxyUsers, 1);
  assert.equal(dash.data.stats.proxyUsersEnabled, 1);
  assert.equal(dash.data.inbounds[0].share, null, 'dashboard summaries never include share links');
  assert.equal(dash.data.inbounds[0].users, undefined, 'dashboard summaries never include proxy users');
  assert.deepEqual(dash.data.inbounds[0].userCounts, { total: 1, enabled: 1, blocked: 0 });
  assert.ok(Array.isArray(dash.data.recentAudit));
  assert.equal(dash.data.system.version, '1.1.1');
  // Live server resource usage (CPU / RAM / disk) is part of the dashboard payload.
  const resources = dash.data.system.resources;
  assert.ok(resources && typeof resources === 'object');
  assert.equal(typeof resources.cpu.percent, 'number');
  assert.ok(resources.cpu.percent >= 0 && resources.cpu.percent <= 100);
  assert.ok(Number.isInteger(resources.cpu.cores) && resources.cpu.cores >= 1);
  assert.ok(resources.memory.totalBytes > 0);
  assert.ok(resources.memory.usedBytes >= 0 && resources.memory.usedBytes <= resources.memory.totalBytes);
  assert.ok(resources.memory.percent >= 0 && resources.memory.percent <= 100);
  assert.ok(resources.disk === null || (typeof resources.disk.percent === 'number' && resources.disk.totalBytes > 0 && resources.disk.usedBytes >= 0));
  assert.equal(typeof resources.sampledAt, 'string');
  assert.equal(Number.isNaN(Date.parse(resources.sampledAt)), false);

  // The dashboard payload carries the daily traffic series for the past week
  // (today and the six previous days) for the card shown right below the
  // resource panel — daily buckets, not multi-week buckets.
  assert.ok(dash.data.traffic && Array.isArray(dash.data.traffic.daily), 'dashboard includes daily traffic stats');
  assert.equal(dash.data.traffic.daily.length, 7, 'dashboard traffic series spans one week of days');
  assert.equal(dash.data.traffic.daily[6].date, dash.data.traffic.today, 'the last daily bucket is today');
  assert.equal(dash.data.traffic.weekly.length, 1, 'dashboard requests only the current week, not a multi-week series');
  assert.ok(dash.data.traffic.totals.today.total > 0, 'dashboard sampling folds live engine traffic');
  assert.ok(dash.data.traffic.daily[6].total >= dash.data.traffic.totals.today.total);
  const firstDashDay = new Date(`${dash.data.traffic.daily[0].date}T00:00:00.000Z`);
  const lastDashDay = new Date(`${dash.data.traffic.daily[6].date}T00:00:00.000Z`);
  assert.equal(lastDashDay.getTime() - firstDashDay.getTime(), 6 * 86400000, 'daily series covers today and the 6 previous days');

  // --- Traffic history API: daily/weekly buckets fold the live engine counters.
  const anonClient = new Client(env.baseUrl, env.basePath);
  assert.equal((await anonClient.api('GET', '/api/stats/traffic')).status, 401);
  const stats1 = await owner.api('GET', '/api/stats/traffic?days=7&weeks=2');
  assert.equal(stats1.status, 200, JSON.stringify(stats1.data));
  assert.equal(stats1.data.retentionDays, 180);
  assert.match(stats1.data.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(stats1.data.daily.length, 7);
  assert.equal(stats1.data.weekly.length, 2);
  assert.equal(stats1.data.daily[6].date, stats1.data.today);
  assert.equal(stats1.data.daily[6].up, env.app.state.traffic.days[stats1.data.today].up);
  assert.equal(stats1.data.daily[6].down, env.app.state.traffic.days[stats1.data.today].down);
  assert.ok(stats1.data.daily[6].total > 0, 'traffic flowed through the SOCKS5 engine');
  assert.ok(stats1.data.daily[6].up >= 9);
  assert.ok(stats1.data.daily[6].down >= 9);
  assert.ok(stats1.data.totals.today.total > 0);
  assert.ok(stats1.data.totals.last7Days.total >= stats1.data.totals.today.total);
  assert.ok(stats1.data.totals.allTime.total >= stats1.data.totals.last30Days.total);
  assert.equal(stats1.data.trackedSince, stats1.data.today);
  const weekStartDate = new Date(`${stats1.data.weekly[1].weekStart}T00:00:00.000Z`);
  assert.equal(weekStartDate.getUTCDay(), 1, 'weekly buckets start on Monday');
  assert.ok(Number.isNaN(Date.parse(stats1.data.generatedAt)) === false);

  // More real traffic increases today's bucket and the weekly total accordingly.
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'stats-again'),
    'stats-again',
  );
  const stats2 = await owner.api('GET', '/api/stats/traffic');
  assert.equal(stats2.status, 200);
  assert.equal(stats2.data.daily.length, 14, 'default daily range');
  assert.equal(stats2.data.weekly.length, 12, 'default weekly range');
  assert.ok(stats2.data.totals.today.total > stats1.data.totals.today.total, 'sampling folds the new engine deltas');
  assert.ok(stats2.data.daily[13].total > stats1.data.daily[6].total);
  assert.equal(stats2.data.weekly[11].total >= stats2.data.daily[13].total, true);
  // The live traffic history is kept in state (and persisted by the throttled state saver).
  const liveToday = env.app.state.traffic.days[stats2.data.today];
  assert.ok(liveToday && liveToday.up + liveToday.down === stats2.data.daily[13].total);
  assert.equal(liveToday.up, stats2.data.daily[13].up);

  // Query parameters are clamped to safe ranges; invalid values fall back to defaults.
  const wide = await owner.api('GET', '/api/stats/traffic?days=500&weeks=500');
  assert.equal(wide.status, 200);
  assert.equal(wide.data.daily.length, 90);
  assert.equal(wide.data.weekly.length, 26);
  const narrow = await owner.api('GET', '/api/stats/traffic?days=1&weeks=1');
  assert.equal(narrow.data.daily.length, 1);
  assert.equal(narrow.data.weekly.length, 1);
  assert.equal(narrow.data.daily[0].date, narrow.data.today);
  const invalid = await owner.api('GET', '/api/stats/traffic?days=abc&weeks=-4');
  assert.equal(invalid.status, 200);
  assert.equal(invalid.data.daily.length, 14);
  assert.equal(invalid.data.weekly.length, 1);

  // --- Port conflicts and validation.
  const dup = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Dup', protocol: 'socks5', port: p1, listenHost: '127.0.0.1', socks5: { auth: false } },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'port_conflict');
  assert.match(dup.data.error, /Socks Main/);
  const reserved = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Panel clash', protocol: 'socks5', port: 8080, listenHost: '127.0.0.1', socks5: { auth: false } },
  });
  assert.equal(reserved.status, 409);
  assert.match(reserved.data.error, /رزرو/);
  const badPort = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Bad', protocol: 'socks5', port: 70000, socks5: { auth: false } },
  });
  assert.equal(badPort.status, 400);

  // --- Protocol is immutable; editing the container keeps its proxy users.
  const changeProto = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { protocol: 'mtproto' } });
  assert.equal(changeProto.status, 400);
  assert.equal(changeProto.data.code, 'protocol_immutable');
  const renamed = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { name: 'Socks Renamed' } });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
  assert.equal(renamed.data.inbound.name, 'Socks Renamed');
  assert.equal(renamed.data.inbound.users.length, 1, 'editing a container keeps its users');
  assert.equal(renamed.data.inbound.users[0].id, alice.id);
  assert.equal(renamed.data.inbound.users[0].username, 'alice');
  assert.equal(renamed.data.inbound.users[0].password, 'first-pass-123');
  assert.equal(renamed.data.inbound.mode, 'direct');
  assert.equal(renamed.data.inbound.state.status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetPort: echo.port }, 'renamed-ok'),
    'renamed-ok',
  );

  // --- Switch the existing inbound to tunnel mode and change the upstream later.
  const toTunnel = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: {
      mode: 'tunnel',
      upstream: { type: 'socks5', host: '127.0.0.1', port: upstreamPort, username: 'upstream-user', password: 'upstream-pass' },
    },
  });
  assert.equal(toTunnel.status, 200, JSON.stringify(toTunnel.data));
  assert.equal(toTunnel.data.inbound.mode, 'tunnel');
  assert.equal(toTunnel.data.inbound.upstream.host, '127.0.0.1');
  assert.equal(toTunnel.data.inbound.upstream.port, upstreamPort);
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetPort: echo.port }, 'tunnel-ok'),
    'tunnel-ok',
  );
  assert.equal(upstream.getStatus().stats.successfulConnections, 1, 'traffic must flow through the upstream proxy');

  // Upstream address remains editable after creation; pointing it at a dead port breaks traffic.
  const deadPort = await freePort();
  const retarget = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { upstream: { type: 'socks5', host: '127.0.0.1', port: deadPort, username: 'upstream-user', password: 'upstream-pass' } },
  });
  assert.equal(retarget.status, 200);
  assert.equal(retarget.data.inbound.upstream.port, deadPort);
  await assert.rejects(
    socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetPort: echo.port }, 'nope'),
    /CONNECT failed with code 5/,
  );
  const retarget2 = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { upstream: { type: 'socks5', host: '127.0.0.1', port: upstreamPort, username: 'upstream-user', password: 'upstream-pass' } },
  });
  assert.equal(retarget2.status, 200);
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetPort: echo.port }, 'tunnel-again'),
    'tunnel-again',
  );
  // Invalid upstream payloads are rejected without changing the live config.
  const badUpstream = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { upstream: { type: 'ftp', host: '1.2.3.4', port: 21 } } });
  assert.equal(badUpstream.status, 400);
  assert.equal(badUpstream.data.code, 'invalid_upstream');
  const missingUpstream = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { mode: 'tunnel', upstream: null } });
  assert.equal(missingUpstream.status, 400);

  // --- Regenerating a proxy user rotates only that user's password.
  const regenerated = await owner.api('POST', `/api/inbounds/${inbound.id}/users/${alice.id}/regenerate`, { body: {} });
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  const newPassword = regenerated.data.user.password;
  assert.notEqual(newPassword, 'first-pass-123');
  assert.ok(newPassword.length >= 16);
  assert.equal(regenerated.data.user.id, alice.id);
  assert.equal(regenerated.data.user.name, 'Ali');
  assert.equal(regenerated.data.user.username, 'alice');
  assert.equal(regenerated.data.user.links.uri, `socks5://alice:${newPassword}@203.0.113.10:${p1}#Ali`);
  assert.equal(regenerated.data.inbound.state.status, 'running');
  assert.equal(env.app.state.audit.some((a) => a.action === 'proxy_user.credentials_regenerated'), true);
  await assert.rejects(
    socks5Echo({ proxyPort: p1, username: 'alice', password: 'first-pass-123', targetPort: echo.port }, 'old-pass'),
    /socks auth rejected/,
  );
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: 'alice', password: newPassword, targetPort: echo.port }, 'new-pass-ok'),
    'new-pass-ok',
  );
  // The legacy container-level regenerate route is gone.
  const legacyRegen = await owner.api('POST', `/api/inbounds/${inbound.id}/regenerate`, { body: {} });
  assert.equal(legacyRegen.status, 404);

  // --- Start / stop / restart / logs / delete on a second container.
  const p2 = await freePort();
  const disabled = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Socks Two', protocol: 'socks5', port: p2, listenHost: '127.0.0.1', enabled: false },
  });
  assert.equal(disabled.status, 201, JSON.stringify(disabled.data));
  const second = disabled.data.inbound;
  assert.equal(second.enabled, false);
  assert.equal(second.state.status, 'stopped');
  const restartDisabled = await owner.api('POST', `/api/inbounds/${second.id}/restart`, { body: {} });
  assert.equal(restartDisabled.status, 400);
  assert.equal(restartDisabled.data.code, 'inbound_disabled');

  // Starting a container without users succeeds but keeps the engine down.
  const startedEmpty = await owner.api('POST', `/api/inbounds/${second.id}/start`, { body: {} });
  assert.equal(startedEmpty.status, 200, JSON.stringify(startedEmpty.data));
  assert.equal(startedEmpty.data.inbound.enabled, true);
  assert.equal(startedEmpty.data.inbound.state.status, 'no_users');
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: 'bob', password: 'bob-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'still-down'),
    /ECONNREFUSED|connect/i,
  );

  // Adding the first user to an enabled container starts the engine.
  const bobAdded = await owner.api('POST', `/api/inbounds/${second.id}/users`, {
    body: { name: 'Bob', username: 'bob', password: 'bob-pass-123' },
  });
  assert.equal(bobAdded.status, 201, JSON.stringify(bobAdded.data));
  const bob = bobAdded.data.user;
  assert.equal(bobAdded.data.inbound.state.status, 'running');
  assert.equal(bobAdded.data.inbound.enabled, true);
  assert.equal(bobAdded.data.user.links.uri, `socks5://bob:bob-pass-123@203.0.113.10:${p2}#Bob`);
  assert.equal(
    await socks5Echo({ proxyPort: p2, username: 'bob', password: 'bob-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'second-ok'),
    'second-ok',
  );
  // Proxy users are scoped to their own container.
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: 'alice', password: newPassword, targetHost: '127.0.0.1', targetPort: echo.port }, 'cross-container'),
    /socks auth rejected/,
    'a user of the first container must not authenticate on the second container',
  );
  await assert.rejects(
    socks5Echo({ proxyPort: p1, username: 'bob', password: 'bob-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'cross-container'),
    /socks auth rejected/,
    'a user of the second container must not authenticate on the first container',
  );

  const restarted = await owner.api('POST', `/api/inbounds/${second.id}/restart`, { body: {} });
  assert.equal(restarted.status, 200);
  assert.equal(restarted.data.inbound.state.status, 'running');

  const logs = await owner.api('GET', `/api/inbounds/${second.id}/logs`);
  assert.equal(logs.status, 200);
  assert.ok(logs.data.logs.some((line) => line.includes('SOCKS5 listening')));
  assert.equal(logs.data.state.status, 'running');

  const stopped = await owner.api('POST', `/api/inbounds/${second.id}/stop`, { body: {} });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.data.inbound.enabled, false);
  assert.equal(stopped.data.inbound.state.status, 'stopped');
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: 'bob', password: 'bob-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'closed'),
    /ECONNREFUSED|connect/i,
  );

  // --- Sub-users: only the «admin» role exists; removed roles are rejected.
  const mkUser = async (username, role) => {
    const res = await owner.api('POST', '/api/users', { body: { username, password: `${username}-Pass123`, role } });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    return res.data.user;
  };
  for (const removedRole of ['viewer', 'operator']) {
    const res = await owner.api('POST', '/api/users', {
      body: { username: `${removedRole}1`, password: 'RemovedRolePass123', role: removedRole },
    });
    assert.equal(res.status, 400, `${removedRole} must be rejected`);
    assert.equal(res.data.code, 'invalid_role');
    assert.match(res.data.error, /تنها نقش مدیر \(admin\)/);
  }
  assert.equal(env.app.state.users.length, 0, 'removed roles must not create users');
  const adminUser = await mkUser('admin1', 'admin');
  assert.equal(adminUser.role, 'admin');
  assert.equal(adminUser.roleLabel, 'مدیر');

  // Admin (the only sub-user role) can see credentials and manage proxy users.
  const admin = await loginClient(env, 'admin1-Pass123', 'admin1');
  const adminList = await admin.api('GET', '/api/inbounds');
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.inbounds.length, 2);
  const adminMain = adminList.data.inbounds.find((item) => item.id === inbound.id);
  assert.equal(adminMain.share.available, true);
  assert.equal(adminMain.share.uri, undefined);
  assert.equal(adminMain.users.length, 1);
  assert.equal(adminMain.users[0].username, 'alice');
  assert.equal(typeof adminMain.users[0].password, 'string');
  assert.equal(typeof adminMain.users[0].links.uri, 'string');
  const adminAdded = await admin.api('POST', `/api/inbounds/${inbound.id}/users`, { body: { name: 'Admin Made' } });
  assert.equal(adminAdded.status, 201, JSON.stringify(adminAdded.data));
  assert.match(adminAdded.data.user.username, /^pg[a-z0-9]{7}$/);
  assert.ok(adminAdded.data.user.password.length >= 16);
  assert.equal(adminAdded.data.inbound.state.status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: p1, username: adminAdded.data.user.username, password: adminAdded.data.user.password, targetHost: '127.0.0.1', targetPort: echo.port }, 'admin-user-ok'),
    'admin-user-ok',
  );
  assert.equal((await admin.api('DELETE', `/api/inbounds/${inbound.id}/users/${adminAdded.data.user.id}`)).status, 200);
  assert.equal((await admin.api('PUT', `/api/inbounds/${inbound.id}`, { body: { name: 'Renamed By Admin' } })).status, 200);
  assert.equal((await admin.api('GET', `/api/inbounds/${second.id}/logs`)).status, 200);

  // Admins manage backups, panel users, settings, Telegram, audit and the dashboard.
  assert.equal((await admin.api('GET', '/api/backups')).status, 200);
  assert.equal((await admin.api('POST', '/api/backups', { body: {} })).status, 201, 'admins may create backups');
  // The backup passphrase API is gone for everyone.
  assert.equal((await admin.api('GET', '/api/backups/passphrase')).status, 404);
  assert.equal((await owner.api('GET', '/api/backups/passphrase')).status, 404);
  const adminUsers = await admin.api('GET', '/api/users');
  assert.equal(adminUsers.status, 200);
  assert.equal(adminUsers.data.users.length, 2);
  assert.equal(adminUsers.data.users[0].isOwner, true);
  assert.equal(JSON.stringify(adminUsers.data).includes('passwordHash'), false);
  const helperRes = await admin.api('POST', '/api/users', { body: { username: 'helper', password: 'HelperPass123', role: 'admin' } });
  assert.equal(helperRes.status, 201, JSON.stringify(helperRes.data));
  assert.equal(helperRes.data.user.role, 'admin');
  const badCreate = await admin.api('POST', '/api/users', { body: { username: 'nope1', password: 'password123', role: 'operator' } });
  assert.equal(badCreate.status, 400);
  assert.equal(badCreate.data.code, 'invalid_role');
  assert.equal((await admin.api('GET', '/api/telegram')).status, 200);
  assert.equal((await admin.api('GET', '/api/telegram')).data.telegram.botToken, '');
  assert.equal((await admin.api('GET', '/api/stats/traffic')).status, 200, 'admins may view traffic stats');
  const accessEdit = await admin.api('PUT', '/api/settings/access', { body: { domain: 'x.example.com', sslEnabled: false } });
  assert.equal(accessEdit.status, 200, JSON.stringify(accessEdit.data));
  assert.equal((await admin.api('PUT', '/api/settings/access', { body: { domain: '', sslEnabled: false } })).status, 200);
  assert.equal((await admin.api('GET', '/api/audit')).status, 200);
  assert.equal((await admin.api('GET', '/api/dashboard')).data.recentAudit.length > 0, true);
  // Changing the owner account stays owner-only.
  assert.equal((await admin.api('PUT', '/api/settings/owner', { body: { currentPassword: 'whatever', username: 'x' } })).status, 403);

  // Admin cannot touch the owner account (it is not a sub-user record).
  assert.equal((await admin.api('PATCH', '/api/users/owner', { body: { role: 'admin' } })).status, 404);
  assert.equal((await admin.api('PATCH', '/api/users/owner', { body: { role: 'viewer' } })).status, 404);
  assert.equal((await admin.api('DELETE', '/api/users/owner')).status, 404);

  // --- Delete the second inbound; port is released and it disappears from the list.
  await owner.api('POST', `/api/inbounds/${second.id}/stop`, { body: {} });
  const removed = await owner.api('DELETE', `/api/inbounds/${second.id}`);
  assert.equal(removed.status, 200);
  const listAfter = await owner.api('GET', '/api/inbounds');
  assert.deepEqual(listAfter.data.inbounds.map((i) => i.name), ['Renamed By Admin']);
  assert.equal((await owner.api('DELETE', `/api/inbounds/${second.id}`)).status, 404);
});

test('api: proxy-user validation, last-user shutdown and rollback when the engine cannot start', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env);
  const echo = await startEchoServer();

  // Occupy a port so the first engine start for that container must fail.
  const blockedPort = await freePort();
  const blocker = net.createServer((socket) => socket.destroy());
  await new Promise((resolve) => blocker.listen(blockedPort, '127.0.0.1', resolve));
  let blockerClosed = false;
  const closeBlocker = () => new Promise((resolve) => {
    if (blockerClosed) { resolve(); return; }
    blockerClosed = true;
    blocker.close(() => resolve());
  });
  t.after(async () => {
    await closeBlocker();
    await echo.close();
  });

  // A container without users does not bind its port, so creation succeeds.
  const created = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Blocked', protocol: 'socks5', port: blockedPort, listenHost: '127.0.0.1', enabled: true },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  assert.equal(inbound.state.status, 'no_users');

  // Adding the first user fails because the engine cannot bind the port; the
  // request fails with 502 and the user list is rolled back to its previous state.
  const failedAdd = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Ghost', username: 'ghost', password: 'ghost-pass-123' },
  });
  assert.equal(failedAdd.status, 502, JSON.stringify(failedAdd.data));
  assert.equal(failedAdd.data.code, 'engine_start_failed');
  const afterFail = await owner.api('GET', '/api/inbounds');
  const blockedView = afterFail.data.inbounds.find((i) => i.id === inbound.id);
  assert.deepEqual(blockedView.users, [], 'failed user creation is rolled back');
  assert.deepEqual(blockedView.userCounts, { total: 0, enabled: 0, blocked: 0 });
  assert.equal(blockedView.state.status, 'no_users');
  assert.equal(env.app.state.inbounds.find((i) => i.id === inbound.id).users.length, 0);
  assert.equal(env.app.state.audit.some((a) => a.action === 'proxy_user.created'), false, 'failed mutations are not audited as created');

  // Free the port: the same request now succeeds and the engine starts.
  await closeBlocker();
  const retried = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Ghost', username: 'ghost', password: 'ghost-pass-123' },
  });
  assert.equal(retried.status, 201, JSON.stringify(retried.data));
  assert.equal(retried.data.inbound.state.status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: blockedPort, username: 'ghost', password: 'ghost-pass-123', targetHost: '127.0.0.1', targetPort: echo.port }, 'ghost-ok'),
    'ghost-ok',
  );

  // --- Validation, updates and last-user shutdown on a second container.
  const p2 = await freePort();
  const secondRes = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Users API', protocol: 'socks5', port: p2, listenHost: '127.0.0.1', enabled: true },
  });
  assert.equal(secondRes.status, 201);
  const second = secondRes.data.inbound;
  assert.equal(second.state.status, 'no_users');

  // Auto-generated credentials.
  const autoRes = await owner.api('POST', `/api/inbounds/${second.id}/users`, { body: {} });
  assert.equal(autoRes.status, 201, JSON.stringify(autoRes.data));
  const auto = autoRes.data.user;
  assert.equal(auto.name, auto.username);
  assert.match(auto.username, /^pg[a-z0-9]{7}$/);
  assert.ok(auto.password.length >= 16);
  assert.equal(auto.enabled, true);
  assert.equal(autoRes.data.inbound.state.status, 'running');
  assert.equal(
    await socks5Echo({ proxyPort: p2, username: auto.username, password: auto.password, targetHost: '127.0.0.1', targetPort: echo.port }, 'auto-ok'),
    'auto-ok',
  );

  // Duplicate usernames -> 409; invalid input -> 400 with a clear code.
  const dupUser = await owner.api('POST', `/api/inbounds/${second.id}/users`, { body: { username: auto.username, password: 'whatever-123' } });
  assert.equal(dupUser.status, 409);
  assert.equal(dupUser.data.code, 'proxy_user_conflict');
  for (const body of [
    { username: 'bad user', password: 'x' },
    { username: 'x'.repeat(65), password: 'x' },
    { username: 'okname', password: 'x'.repeat(129) },
    { username: 'okname', password: 'line1\nline2' },
  ]) {
    const invalid = await owner.api('POST', `/api/inbounds/${second.id}/users`, { body });
    assert.equal(invalid.status, 400, JSON.stringify(body));
    assert.equal(invalid.data.code, 'invalid_proxy_user');
  }
  assert.equal(env.app.state.inbounds.find((i) => i.id === second.id).users.length, 1, 'rejected users are never stored');

  // Unknown containers / users -> 404.
  assert.equal((await owner.api('POST', '/api/inbounds/inb_missing/users', { body: {} })).status, 404);
  assert.equal((await owner.api('PATCH', `/api/inbounds/${second.id}/users/pru_missing`, { body: { name: 'x' } })).data.code, 'proxy_user_not_found');
  assert.equal((await owner.api('POST', `/api/inbounds/${second.id}/users/pru_missing/regenerate`, { body: {} })).status, 404);
  assert.equal((await owner.api('DELETE', `/api/inbounds/${second.id}/users/pru_missing`)).status, 404);

  // Update label, credentials and enabled flag; disabling the last active user stops the engine.
  const updated = await owner.api('PATCH', `/api/inbounds/${second.id}/users/${auto.id}`, {
    body: { name: 'Renamed User', username: 'renamed-user', password: 'brand-new-pass-1', enabled: false },
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.data));
  assert.equal(updated.data.user.name, 'Renamed User');
  assert.equal(updated.data.user.username, 'renamed-user');
  assert.equal(updated.data.user.password, 'brand-new-pass-1');
  assert.equal(updated.data.user.enabled, false);
  assert.equal(updated.data.user.id, auto.id);
  assert.equal(updated.data.inbound.state.status, 'no_users');
  assert.deepEqual(updated.data.inbound.userCounts, { total: 1, enabled: 0, blocked: 0 });
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: 'renamed-user', password: 'brand-new-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'disabled-user'),
    /ECONNREFUSED|connect/i,
    'the engine must stop when no active user remains',
  );

  // Re-enabling the user starts the listener again with the updated credentials.
  const reenabled = await owner.api('PATCH', `/api/inbounds/${second.id}/users/${auto.id}`, { body: { enabled: true } });
  assert.equal(reenabled.status, 200, JSON.stringify(reenabled.data));
  assert.equal(reenabled.data.user.enabled, true);
  assert.equal(reenabled.data.inbound.state.status, 'running');
  // Clearing the display name falls back to the username.
  const clearedName = await owner.api('PATCH', `/api/inbounds/${second.id}/users/${auto.id}`, { body: { name: '' } });
  assert.equal(clearedName.status, 200, JSON.stringify(clearedName.data));
  assert.equal(clearedName.data.user.name, 'renamed-user');
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: auto.username, password: auto.password, targetHost: '127.0.0.1', targetPort: echo.port }, 'old-cred'),
    /socks auth rejected/,
  );
  assert.equal(
    await socks5Echo({ proxyPort: p2, username: 'renamed-user', password: 'brand-new-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'updated-ok'),
    'updated-ok',
  );

  // Deleting the last user stops the engine; the API reports no_users.
  const deleted = await owner.api('DELETE', `/api/inbounds/${second.id}/users/${auto.id}`);
  assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
  assert.equal(deleted.data.ok, true);
  assert.deepEqual(deleted.data.inbound.users, []);
  assert.equal(deleted.data.inbound.state.status, 'no_users');
  await assert.rejects(
    socks5Echo({ proxyPort: p2, username: 'renamed-user', password: 'brand-new-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'deleted-user'),
    /ECONNREFUSED|connect/i,
  );
  // Deleting the same user again is a 404.
  assert.equal((await owner.api('DELETE', `/api/inbounds/${second.id}/users/${auto.id}`)).status, 404);

  // Audit trail covers every proxy-user mutation.
  const actions = env.app.state.audit.map((entry) => entry.action);
  for (const action of ['proxy_user.created', 'proxy_user.updated', 'proxy_user.deleted']) {
    assert.ok(actions.includes(action), `missing audit action ${action}`);
  }
});

test('api: user management, account disabling and password changes', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env);

  // Validation failures.
  for (const [body, code] of [
    [{ username: 'ab', password: 'Password123', role: 'admin' }, 'invalid_user'],
    [{ username: 'admin', password: 'Password123', role: 'admin' }, 'invalid_user'],
    [{ username: 'carol', password: 'short', role: 'admin' }, 'invalid_user'],
    [{ username: 'carol', password: 'Password123', role: 'operator' }, 'invalid_role'],
    [{ username: 'carol', password: 'Password123', role: 'viewer' }, 'invalid_role'],
    [{ username: 'carol', password: 'Password123', role: 'root' }, 'invalid_role'],
  ]) {
    const res = await owner.api('POST', '/api/users', { body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.data.code, code, JSON.stringify(body));
  }
  assert.equal(env.app.state.users.length, 0, 'rejected requests must not create users');

  const carolRes = await owner.api('POST', '/api/users', {
    body: { username: 'Carol', password: 'CarolPass123', role: 'admin', displayName: 'کارول' },
  });
  assert.equal(carolRes.status, 201, JSON.stringify(carolRes.data));
  const carol = carolRes.data.user;
  assert.equal(carol.role, 'admin');
  assert.equal(carol.roleLabel, 'مدیر');
  const duplicate = await owner.api('POST', '/api/users', {
    body: { username: 'carol', password: 'AnotherPass123', role: 'admin' },
  });
  assert.equal(duplicate.status, 400);
  assert.equal(duplicate.data.code, 'invalid_user');
  assert.equal(carol.username, 'carol');
  assert.equal(carol.displayName, 'کارول');
  assert.equal(JSON.stringify(carolRes.data).includes('passwordHash'), false);

  // Usernames are case-insensitive at login.
  const sessionA = await loginClient(env, 'CarolPass123', 'CAROL');
  const sessionB = await loginClient(env, 'CarolPass123', 'carol');
  assert.equal((await sessionA.api('GET', '/api/auth/me')).data.user.displayName, 'کارول');

  // Wrong current password / weak new password are rejected.
  assert.equal((await sessionA.api('POST', '/api/auth/change-password', { body: { currentPassword: 'wrong', newPassword: 'NewCarolPass1' } })).data.code, 'invalid_current_password');
  assert.equal((await sessionA.api('POST', '/api/auth/change-password', { body: { currentPassword: 'CarolPass123', newPassword: 'short' } })).data.code, 'weak_password');

  // Successful change keeps the current session, revokes the other one.
  const changed = await sessionA.api('POST', '/api/auth/change-password', { body: { currentPassword: 'CarolPass123', newPassword: 'NewCarolPass1' } });
  assert.equal(changed.status, 200);
  assert.equal((await sessionA.api('GET', '/api/auth/me')).status, 200);
  assert.equal((await sessionB.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await new Client(env.baseUrl, env.basePath).login('CarolPass123', 'carol')).status, 401);
  const newLogin = await loginClient(env, 'NewCarolPass1', 'carol');
  assert.equal((await newLogin.api('GET', '/api/auth/me')).status, 200);

  // Only the admin role exists: removed roles are rejected and the current role stays untouched.
  const badRole = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { role: 'viewer' } });
  assert.equal(badRole.status, 400);
  assert.equal(badRole.data.code, 'invalid_role');
  const badRole2 = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { role: 'operator' } });
  assert.equal(badRole2.status, 400);
  assert.equal(badRole2.data.code, 'invalid_role');
  assert.equal((await sessionA.api('GET', '/api/backups')).status, 200, 'admin session keeps its access');
  const sameRole = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { role: 'admin' } });
  assert.equal(sameRole.status, 200);
  assert.equal(sameRole.data.user.role, 'admin');
  assert.equal((await sessionA.api('GET', '/api/dashboard')).status, 200);
  assert.equal((await owner.api('PATCH', '/api/users/usr_missing', { body: { role: 'admin' } })).status, 404);

  // Password reset by owner and disable/enable.
  const reset = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { password: 'ResetByOwner1' } });
  assert.equal(reset.status, 200);
  assert.equal((await sessionA.api('GET', '/api/auth/me')).status, 401, 'password reset revokes sessions');
  const disabled = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { disabled: true } });
  assert.equal(disabled.data.user.disabled, true);
  const disabledLogin = await new Client(env.baseUrl, env.basePath).login('ResetByOwner1', 'carol');
  assert.equal(disabledLogin.status, 401);
  assert.equal(disabledLogin.data.code, 'invalid_credentials');
  const reenabled = await owner.api('PATCH', `/api/users/${carol.id}`, { body: { disabled: false, displayName: 'Carol New' } });
  assert.equal(reenabled.data.user.disabled, false);
  assert.equal(reenabled.data.user.displayName, 'Carol New');
  const carolAgain = await loginClient(env, 'ResetByOwner1', 'carol');
  assert.equal((await carolAgain.api('GET', '/api/auth/me')).data.user.displayName, 'Carol New');

  // Deleting a user revokes their sessions immediately.
  const deleted = await owner.api('DELETE', `/api/users/${carol.id}`);
  assert.equal(deleted.status, 200);
  assert.equal((await carolAgain.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await owner.api('DELETE', `/api/users/${carol.id}`)).status, 404);

  // Owner changes their own password (password-only login keeps working).
  const ownerSecond = await loginClient(env);
  assert.equal((await owner.api('POST', '/api/auth/change-password', { body: { currentPassword: 'nope', newPassword: 'NewOwnerPass1' } })).status, 400);
  const ownerChanged = await owner.api('POST', '/api/auth/change-password', { body: { currentPassword: PASSWORD, newPassword: 'NewOwnerPass1' } });
  assert.equal(ownerChanged.status, 200);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'current owner session stays valid');
  assert.equal((await ownerSecond.api('GET', '/api/auth/me')).status, 401, 'other owner sessions are revoked');
  assert.equal((await new Client(env.baseUrl, env.basePath).login(PASSWORD)).status, 401);
  const fresh = new Client(env.baseUrl, env.basePath);
  assert.equal((await fresh.login('NewOwnerPass1')).status, 200);
});

test('api: per-inbound maxProxyUsers cap and proxy-user volume/expiry/concurrency limits', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env);
  const GIB = 1024 ** 3;
  const port = await freePort();

  const created = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Limited API', protocol: 'socks5', port, listenHost: '127.0.0.1', maxProxyUsers: 2 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  assert.equal(inbound.maxProxyUsers, 2);
  assert.deepEqual(inbound.userCounts, { total: 0, enabled: 0, blocked: 0 });

  // Invalid cap at creation -> 400 with a clear code and nothing stored.
  for (const maxProxyUsers of [0, -1, 10001, 'abc', 1.5]) {
    const bad = await owner.api('POST', '/api/inbounds', {
      body: { name: 'Bad cap', protocol: 'socks5', port: await freePort(), listenHost: '127.0.0.1', maxProxyUsers },
    });
    assert.equal(bad.status, 400, String(maxProxyUsers));
    assert.equal(bad.data.code, 'invalid_max_proxy_users');
  }
  assert.equal(env.app.state.inbounds.length, 1);

  // Invalid limit input on user creation -> 400 with specific codes, nothing stored.
  for (const [body, code] of [
    [{ dataLimitGB: -1 }, 'invalid_data_limit'],
    [{ dataLimitBytes: -1 }, 'invalid_data_limit'],
    [{ expiresAt: 'not-a-date' }, 'invalid_expires_at'],
    [{ maxUsers: 1001 }, 'invalid_max_users'],
  ]) {
    const badUser = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, { body: { username: 'x1', password: 'p1-valid-pass', ...body } });
    assert.equal(badUser.status, 400, JSON.stringify(body));
    assert.equal(badUser.data.code, code);
  }
  assert.equal(env.app.state.inbounds.find((i) => i.id === inbound.id).users.length, 0);

  // First user with all limits (GiB + ISO expiry + unique-IP count).
  const aRes = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: {
      name: 'Alice', username: 'alice', password: 'alice-pass-1',
      dataLimitGB: 2, expiresAt: '2030-01-02T03:04:05.000Z', maxUsers: 3,
    },
  });
  assert.equal(aRes.status, 201, JSON.stringify(aRes.data));
  const alice = aRes.data.user;
  assert.equal(alice.dataLimitBytes, 2 * GIB);
  assert.equal(alice.usedBytes, 0);
  assert.equal(alice.remainingBytes, 2 * GIB);
  assert.equal(alice.expiresAt, '2030-01-02T03:04:05.000Z');
  assert.equal(alice.maxUsers, 3);
  assert.equal(alice.blocked, false);
  assert.equal(alice.blockReason, '');
  assert.equal(aRes.data.inbound.state.status, 'running');

  // Second user is already expired (past date) so blocked counters work without traffic.
  const bRes = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Bob', username: 'bob', password: 'bob-pass-1', expiresAt: '2001-01-01T00:00:00Z' },
  });
  assert.equal(bRes.status, 201, JSON.stringify(bRes.data));
  const bob = bRes.data.user;
  assert.equal(bob.expiresAt, '2001-01-01T00:00:00.000Z');
  assert.equal(bob.blocked, true);
  assert.equal(bob.blockReason, 'expired');
  assert.deepEqual(bRes.data.inbound.userCounts, { total: 2, enabled: 2, blocked: 1 });

  // Cap reached: the third user is rejected without touching the state; raising the cap allows it.
  const cRes = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Carol', username: 'carol', password: 'carol-pass-1' },
  });
  assert.equal(cRes.status, 400);
  assert.equal(cRes.data.code, 'proxy_user_limit');
  assert.equal(env.app.state.inbounds.find((i) => i.id === inbound.id).users.length, 2);
  // The cap cannot be lowered below the current user count, nor set to an invalid value.
  const tooLow = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { maxProxyUsers: 1 } });
  assert.equal(tooLow.status, 400);
  assert.equal(tooLow.data.code, 'max_proxy_users_too_low');
  const badCap = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { maxProxyUsers: 0 } });
  assert.equal(badCap.status, 400);
  assert.equal(badCap.data.code, 'invalid_max_proxy_users');
  const raised = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { maxProxyUsers: 3 } });
  assert.equal(raised.status, 200, JSON.stringify(raised.data));
  assert.equal(raised.data.inbound.maxProxyUsers, 3);
  assert.equal(raised.data.inbound.state.status, 'running');
  const cOk = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Carol', username: 'carol', password: 'carol-pass-1' },
  });
  assert.equal(cOk.status, 201, JSON.stringify(cOk.data));
  // Editing unrelated fields keeps the cap; lowering below 3 users is rejected again.
  const renamed = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { name: 'Limited API 2' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.inbound.maxProxyUsers, 3);
  const tooLowAgain = await owner.api('PUT', `/api/inbounds/${inbound.id}`, { body: { maxProxyUsers: 2 } });
  assert.equal(tooLowAgain.status, 400);
  assert.equal(tooLowAgain.data.code, 'max_proxy_users_too_low');

  // PATCH limits: partial updates keep other fields; explicit null/0 clears them; invalid -> 400 + unchanged.
  const patched = await owner.api('PATCH', `/api/inbounds/${inbound.id}/users/${alice.id}`, {
    body: { dataLimitGB: 1.5, maxUsers: 2 },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  assert.equal(patched.data.user.dataLimitBytes, Math.round(1.5 * GIB));
  assert.equal(patched.data.user.expiresAt, '2030-01-02T03:04:05.000Z', 'expiry is kept when omitted');
  assert.equal(patched.data.user.maxUsers, 2);
  assert.equal(patched.data.inbound.state.status, 'running');
  for (const [body, code] of [
    [{ dataLimitGB: -2 }, 'invalid_data_limit'],
    [{ expiresAt: 'soon' }, 'invalid_expires_at'],
    [{ maxUsers: 1001 }, 'invalid_max_users'],
  ]) {
    const bad = await owner.api('PATCH', `/api/inbounds/${inbound.id}/users/${alice.id}`, { body });
    assert.equal(bad.status, 400, JSON.stringify(body));
    assert.equal(bad.data.code, code);
  }
  const stillPatched = (await owner.api('GET', '/api/inbounds')).data.inbounds[0].users.find((u) => u.id === alice.id);
  assert.equal(stillPatched.dataLimitBytes, Math.round(1.5 * GIB));
  assert.equal(stillPatched.maxUsers, 2);
  assert.equal(stillPatched.expiresAt, '2030-01-02T03:04:05.000Z');
  const cleared = await owner.api('PATCH', `/api/inbounds/${inbound.id}/users/${alice.id}`, {
    body: { dataLimitGB: 0, expiresAt: null, maxUsers: 0 },
  });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.data));
  assert.deepEqual(
    [cleared.data.user.dataLimitBytes, cleared.data.user.remainingBytes, cleared.data.user.expiresAt, cleared.data.user.maxUsers],
    [0, null, null, 0],
  );
  assert.equal(cleared.data.user.blocked, false);

  // Listing exposes the cap and blocked counts for all users.
  const list = await owner.api('GET', '/api/inbounds');
  const view = list.data.inbounds.find((i) => i.id === inbound.id);
  assert.equal(view.maxProxyUsers, 3);
  assert.deepEqual(view.userCounts, { total: 3, enabled: 3, blocked: 1 });
  assert.equal(view.users.find((u) => u.id === bob.id).blockReason, 'expired');
});

test('api: SOCKS5 usage is counted, blocks on quota, and reset-usage restores access', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env);
  const echo = await startEchoServer();
  t.after(() => echo.close());
  const port = await freePort();
  const created = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Quota API', protocol: 'socks5', port, listenHost: '127.0.0.1' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  assert.equal(inbound.maxProxyUsers, 200, 'default per-inbound cap');

  const quotaBytes = 300;
  const added = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { username: 'alice', password: 'alice-pass-1', dataLimitBytes: quotaBytes },
  });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const alice = added.data.user;
  assert.equal(alice.dataLimitBytes, quotaBytes);

  // Sending more than the quota in one shot crosses the limit: the session is cut.
  await assert.rejects(
    socks5Echo(
      { proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port },
      'x'.repeat(quotaBytes * 2),
    ),
    /socket closed/,
  );

  // Usage is reported to the server state; the API shows the user as blocked.
  let view = null;
  for (let i = 0; i < 60; i += 1) {
    const list = await owner.api('GET', '/api/inbounds');
    view = list.data.inbounds.find((item) => item.id === inbound.id);
    if (view.userCounts.blocked === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const usedAfterTraffic = view.users[0].usedBytes;
  assert.ok(usedAfterTraffic >= quotaBytes, `expected usage >= ${quotaBytes}, got ${usedAfterTraffic}`);
  assert.equal(view.users[0].blocked, true);
  assert.equal(view.users[0].blockReason, 'quota');
  assert.equal(view.users[0].remainingBytes, 0);
  assert.deepEqual(view.userCounts, { total: 1, enabled: 1, blocked: 1 });

  // New logins are rejected while the quota stays exhausted.
  await assert.rejects(
    socks5Echo({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'blocked'),
    /socks auth rejected/,
  );

  // Unknown user -> 404.
  const missing = await owner.api('POST', `/api/inbounds/${inbound.id}/users/pru_missing/reset-usage`, { body: {} });
  assert.equal(missing.status, 404);
  assert.equal(missing.data.code, 'proxy_user_not_found');

  // reset-usage zeroes the counter, relaunches the listener and is audited.
  const reset = await owner.api('POST', `/api/inbounds/${inbound.id}/users/${alice.id}/reset-usage`, { body: {} });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.user.usedBytes, 0);
  assert.equal(reset.data.user.blocked, false);
  assert.equal(reset.data.user.blockReason, '');
  assert.equal(reset.data.inbound.state.status, 'running');
  assert.equal(reset.data.inbound.userCounts.blocked, 0);
  assert.equal(
    env.app.state.audit.some((a) => a.action === 'proxy_user.usage_reset' && String(a.details).includes('alice')),
    true,
  );

  // The user can pass traffic again after the reset, and the new usage is tracked.
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'after-reset'),
    'after-reset',
  );
  const userState = env.app.state.inbounds.find((i) => i.id === inbound.id).users[0];
  for (let i = 0; i < 60 && !(userState.usedBytes >= 'after-reset'.length * 2); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(userState.usedBytes >= 'after-reset'.length * 2, `expected counted usage, got ${userState.usedBytes}`);
  assert.ok(userState.usedBytes < quotaBytes, 'small traffic stays below the quota');
});
