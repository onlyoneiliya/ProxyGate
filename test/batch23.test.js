'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  startTestApp, Client, RawClient, initTestState,
} = require('./helpers');
const {
  Store, createInitialState, normalizeImportedState,
} = require('../src/state');
const {
  hashPassword, hashActivationCode, verifyActivationCode, ownerActivationRequired, issueOwnerActivation,
} = require('../src/auth');
const {
  compareVersions, resolveRelease, cleanupOldBackups, updateProxyGate,
} = require('../src/update');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'src', 'cli.js');
const PASSWORD = 'TestPassword123!';
const NEW_PASSWORD = 'NewOwnerPass123!';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'pg-b23-'));
}

function runCli(args, dataDir, extraEnv = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, PROXYGATE_DATA_DIR: dataDir, ...extraEnv },
    encoding: 'utf8',
    timeout: 40000,
  });
}

function extractCode(output) {
  const match = /کد موقت: ([A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4})/.exec(String(output || ''));
  return match ? match[1] : '';
}

function readState(dataDir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
}

function writeState(dataDir, state) {
  fs.writeFileSync(path.join(dataDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('activation: fresh install code activates the owner, signs in and stores only hashes', async (t) => {
  const dataDir = makeTempDir('pg-b23-act-');
  t.after(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  const init = runCli([
    'init', '--activation', '--base-path', '/pg-b23act', '--public-ip', '203.0.113.10',
    '--login-mode', 'both', '--port', '8080',
  ], dataDir);
  assert.equal(init.status, 0, init.stderr);
  const code = extractCode(init.stdout);
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/, init.stdout);
  assert.match(init.stdout, /انقضای کد موقت:/);
  assert.equal(/activation code|کد فعال‌سازی/i.test(init.stdout), false, 'init prints temp code wording only');

  const disk0 = readState(dataDir);
  assert.equal(disk0.owner.activated, false);
  assert.equal(disk0.owner.passwordHash, '');
  assert.ok(disk0.owner.activation.codeHash.startsWith('scrypt$'));
  assert.ok(Date.parse(disk0.owner.activation.expiresAt) > Date.now() + 71 * 3600 * 1000);
  const diskText0 = fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8');
  assert.equal(diskText0.includes(code), false, 'plaintext temp code is never stored on disk');
  assert.equal(diskText0.includes(code.replace(/-/g, '')), false, 'normalized plaintext code is never stored on disk');
  assert.equal(disk0.settings.loginMode, 'both');

  const env = await startTestApp({ dataDir });
  t.after(() => env.close());

  const client = new Client(env.baseUrl, env.basePath);
  const meta0 = await client.api('GET', '/api/meta');
  assert.equal(meta0.status, 200);
  assert.equal(meta0.data.activationRequired, true);
  assert.equal(meta0.data.version, '1.1.4');

  // Normal owner login is blocked until the temp code is used.
  const blocked = await client.api('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, 'owner_activation_required');

  // Wrong code is rejected, audited and rate-limited separately from login.
  const wrong = await client.api('POST', '/api/auth/activate', {
    body: { code: 'AAAA-AAAA-AAAA', username: 'boss', password: NEW_PASSWORD },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.code, 'invalid_activation_code');
  assert.ok(env.app.state.audit.some((a) => a.action === 'auth.owner_activation_failed'));

  // Validation errors do not consume the code.
  const reserved = await client.api('POST', '/api/auth/activate', {
    body: { code, username: 'owner', password: NEW_PASSWORD },
  });
  assert.equal(reserved.status, 400);
  assert.equal(reserved.data.code, 'invalid_owner_username');
  const weak = await client.api('POST', '/api/auth/activate', {
    body: { code, username: 'boss', password: 'short' },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.data.code, 'weak_password');

  // Code is accepted case-insensitively and without dashes; response signs the owner in.
  const activated = await client.api('POST', '/api/auth/activate', {
    body: { code: code.replace(/-/g, '').toLowerCase(), username: 'Boss.User', password: NEW_PASSWORD },
  });
  assert.equal(activated.status, 200, JSON.stringify(activated.data));
  assert.equal(activated.data.user.role, 'owner');
  assert.equal(activated.data.user.isOwner, true);
  assert.equal(activated.data.user.username, 'boss.user');
  assert.ok(activated.setCookies.some((line) => line.startsWith('pg_session=') && /HttpOnly/i.test(line)));
  assert.ok(client.cookie.startsWith('pg_session='), 'activation signs the owner in');

  const me = await client.api('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'boss.user');
  assert.equal(me.data.user.isOwner, true);
  const meta1 = await client.api('GET', '/api/meta');
  assert.equal(meta1.data.activationRequired, false);

  const disk1 = readState(dataDir);
  assert.equal(disk1.owner.activated, true);
  assert.equal(disk1.owner.username, 'boss.user');
  assert.ok(disk1.owner.passwordHash.startsWith('scrypt$'));
  assert.equal(disk1.owner.activation, null);
  const diskText1 = fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8');
  assert.equal(diskText1.includes(NEW_PASSWORD), false, 'new password is stored hashed only');
  assert.equal(diskText1.includes(code), false);
  assert.ok(env.app.state.audit.some((a) => a.action === 'auth.owner_activated'));

  // A second activation attempt is rejected.
  const again = await new Client(env.baseUrl, env.basePath).api('POST', '/api/auth/activate', {
    body: { code, username: 'other', password: NEW_PASSWORD },
  });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'owner_already_activated');

  // Old default owner credentials no longer work; the chosen username/password do.
  const oldLogin = await new Client(env.baseUrl, env.basePath).login(PASSWORD, 'admin');
  assert.equal(oldLogin.status, 401);
  const newClient = new Client(env.baseUrl, env.basePath);
  const newLogin = await newClient.login(NEW_PASSWORD, 'boss.user');
  assert.equal(newLogin.status, 200, JSON.stringify(newLogin.data));
  assert.equal(newLogin.data.user.username, 'boss.user');

  // CLI helpers reflect the activated owner.
  const info = runCli(['info'], dataDir);
  assert.equal(info.status, 0, info.stderr);
  assert.match(info.stdout, /وضعیت مدیر اصلی: فعال/);
  assert.equal(info.stdout.includes('فعال‌سازی‌نشده'), false);
  const validate = runCli(['validate'], dataDir);
  assert.equal(validate.status, 0, validate.stderr);
  const regenerate = runCli(['temp-code'], dataDir);
  assert.equal(regenerate.status, 1);
  assert.match(regenerate.stderr, /قبلاً فعال شده/);
  // `activation-code` stays as a silent alias for the renamed command.
  const alias = runCli(['activation-code'], dataDir);
  assert.equal(alias.status, 1);
  assert.match(alias.stderr, /قبلاً فعال شده/);
});

test('activation: expired code is rejected and temp-code regenerates a fresh one', async (t) => {
  const dataDir = makeTempDir('pg-b23-exp-');
  t.after(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  const init = runCli([
    'init', '--activation', '--base-path', '/pg-b23exp', '--public-ip', '203.0.113.10', '--login-mode', 'both',
  ], dataDir);
  assert.equal(init.status, 0, init.stderr);
  const code1 = extractCode(init.stdout);
  assert.ok(code1);

  // Expire the stored activation record before the panel boots.
  const disk0 = readState(dataDir);
  disk0.owner.activation.expiresAt = new Date(Date.now() - 60000).toISOString();
  writeState(dataDir, disk0);

  const infoPending = runCli(['info'], dataDir);
  assert.equal(infoPending.status, 0, infoPending.stderr);
  assert.match(infoPending.stdout, /فعال‌سازی‌نشده/);
  assert.match(infoPending.stdout, /sudo proxygate temp-code/);
  assert.equal(runCli(['validate'], dataDir).status, 0, 'expired code is still structurally valid');

  const env1 = await startTestApp({ dataDir });
  const expired = await new Client(env1.baseUrl, env1.basePath).api('POST', '/api/auth/activate', {
    body: { code: code1, username: 'admin2', password: NEW_PASSWORD },
  });
  assert.equal(expired.status, 410);
  assert.equal(expired.data.code, 'activation_expired');
  await env1.close();

  // Regenerate from the CLI (the wrapper stops the service around this call).
  const regen = runCli(['temp-code', '--ttl-hours', '2'], dataDir);
  assert.equal(regen.status, 0, regen.stderr);
  const code2 = extractCode(regen.stdout);
  assert.ok(code2);
  assert.equal(/activation code|کد فعال‌سازی/i.test(regen.stdout), false, 'temp-code prints temp code wording only');
  assert.notEqual(code2, code1);
  assert.match(regen.stdout, /کد قبلی دیگر معتبر نیست/);
  const disk1 = readState(dataDir);
  assert.equal(disk1.owner.activated, false);
  assert.notEqual(disk1.owner.activation.codeHash, disk0.owner.activation.codeHash);
  const delta = Date.parse(disk1.owner.activation.expiresAt) - Date.now();
  assert.ok(delta > 1.5 * 3600 * 1000 && delta < 2.5 * 3600 * 1000, `new expiry delta=${delta}`);

  const env2 = await startTestApp({ dataDir });
  t.after(() => env2.close());
  const client = new Client(env2.baseUrl, env2.basePath);
  const oldCode = await client.api('POST', '/api/auth/activate', {
    body: { code: code1, username: 'admin2', password: NEW_PASSWORD },
  });
  assert.equal(oldCode.status, 401);
  assert.equal(oldCode.data.code, 'invalid_activation_code');
  const ok = await client.api('POST', '/api/auth/activate', {
    body: { code: code2, username: 'admin2', password: NEW_PASSWORD },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.user.username, 'admin2');
});

test('activation: HTTPS/domain-only sign-in is enforced, with separate rate limiting', async (t) => {
  const dataDir = makeTempDir('pg-b23-host-');
  t.after(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ } });

  const init = runCli([
    'init', '--activation', '--base-path', '/pg-b23host', '--domain', 'panel.example.com',
    '--public-ip', '203.0.113.10', '--login-mode', 'domain',
  ], dataDir);
  assert.equal(init.status, 0, init.stderr);
  const code = extractCode(init.stdout);
  assert.ok(code);

  // Tighten the limiter so the test stays fast; three failures block the IP.
  const disk = readState(dataDir);
  disk.settings.loginMaxFailures = 3;
  disk.settings.loginBlockMinutes = 5;
  writeState(dataDir, disk);

  const env = await startTestApp({ dataDir });
  t.after(() => env.close());

  const badHost = new RawClient(env.baseUrl, env.basePath, { hostHeader: '127.0.0.1' });
  const denied = await badHost.api('POST', '/api/auth/activate', {
    body: { code, username: 'boss', password: NEW_PASSWORD },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'login_host_not_allowed');

  const goodHost = new RawClient(env.baseUrl, env.basePath, { hostHeader: 'panel.example.com' });
  for (let i = 0; i < 3; i += 1) {
    const res = await goodHost.api('POST', '/api/auth/activate', {
      body: { code: 'WRONG-CODE-2222', username: 'boss', password: NEW_PASSWORD },
    });
    assert.equal(res.status, 401, `attempt ${i + 1}`);
    assert.equal(res.data.code, 'invalid_activation_code');
  }
  const limited = await goodHost.api('POST', '/api/auth/activate', {
    body: { code, username: 'boss', password: NEW_PASSWORD },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.data.code, 'rate_limited');
  assert.equal(env.app.state.audit.filter((a) => a.action === 'auth.owner_activation_failed').length, 3);
  assert.equal(JSON.stringify(env.app.state).includes(code), false, 'the temp code never reaches state or audit');
});

test('owner migration: legacy password owners stay activated and backup import accepts activation-mode owners', () => {
  const dataDir = makeTempDir('pg-b23-mig-');
  try {
    initTestState(dataDir, { password: PASSWORD });
    const file = path.join(dataDir, 'state.json');
    const legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete legacy.owner.activated;
    delete legacy.owner.activation;
    fs.writeFileSync(file, `${JSON.stringify(legacy, null, 2)}\n`);

    const store = new Store(dataDir, file);
    const loaded = store.load();
    assert.equal(loaded.owner.activated, true, 'existing password owners migrate as activated');
    assert.equal(loaded.owner.activation, null);
    assert.equal(ownerActivationRequired(loaded), false);
  } finally {
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  const base = createInitialState({
    passwordHash: hashPassword(PASSWORD),
    basePath: '/pg-b23imp',
    panelPort: 8080,
    publicIp: '203.0.113.10',
  });

  // A backup from an activation-mode install keeps only the activation hash and stays unactivated.
  const activationCode = 'ABCD-EFGH-JKLM';
  const future = new Date(Date.now() + 3600 * 1000).toISOString();
  const importedActivation = clone(base);
  importedActivation.owner = {
    username: 'admin',
    passwordHash: '',
    activated: false,
    activation: { codeHash: hashActivationCode(activationCode), createdAt: new Date().toISOString(), expiresAt: future },
    createdAt: base.owner.createdAt,
    updatedAt: base.owner.updatedAt,
  };
  const restoredActivation = normalizeImportedState(importedActivation, base);
  assert.equal(restoredActivation.owner.activated, false);
  assert.equal(restoredActivation.owner.passwordHash, '');
  assert.equal(ownerActivationRequired(restoredActivation), true);
  assert.equal(verifyActivationCode(activationCode, restoredActivation.owner.activation.codeHash), true);
  assert.equal(restoredActivation.settings.backupKey, base.settings.backupKey, 'local backup key is kept on import');

  // An older backup with a password owner (no activation fields) migrates as activated.
  const importedLegacy = clone(base);
  delete importedLegacy.owner.activated;
  delete importedLegacy.owner.activation;
  const restoredLegacy = normalizeImportedState(importedLegacy, base);
  assert.equal(restoredLegacy.owner.activated, true);
  assert.equal(restoredLegacy.owner.activation, null);
  assert.equal(ownerActivationRequired(restoredLegacy), false);

  // A password owner always wins over stale activation data.
  const importedBoth = clone(base);
  importedBoth.owner.activated = false;
  importedBoth.owner.activation = { codeHash: hashActivationCode(activationCode), createdAt: new Date().toISOString(), expiresAt: future };
  const restoredBoth = normalizeImportedState(importedBoth, base);
  assert.equal(restoredBoth.owner.activated, true);
  assert.equal(restoredBoth.owner.activation, null);

  // A backup without any owner credentials is rejected.
  const importedBroken = clone(base);
  importedBroken.owner = { username: 'admin', passwordHash: '', activated: false, activation: null };
  assert.throws(() => normalizeImportedState(importedBroken, base), /مدیر اصلی ناقص/);

  // issueOwnerActivation clamps the TTL and clears any password hash.
  const state = clone(base);
  const issued = issueOwnerActivation(state, { ttlHours: 9999 });
  assert.equal(issued.ttlHours, 720);
  assert.equal(state.owner.activated, false);
  assert.equal(state.owner.passwordHash, '');
  assert.equal(hashActivationCode(issued.code).startsWith('scrypt$'), true);
  assert.equal(verifyActivationCode(issued.code.toLowerCase().replace(/-/g, ''), state.owner.activation.codeHash), true);
  assert.equal(verifyActivationCode('ZZZZ-ZZZZ-ZZZZ', state.owner.activation.codeHash), false);
});

test('cli init: validates activation, login-mode and TTL options', () => {
  const dirs = [];
  const makeDir = () => {
    const dir = makeTempDir('pg-b23-cli-');
    dirs.push(dir);
    return dir;
  };
  try {
    let res = runCli(['init', '--activation', '--password', 'Secret123', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /هم‌زمان/);

    res = runCli(['init', '--activation', '--login-mode', 'domain', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /دامنه/);

    res = runCli(['init', '--activation', '--login-mode', 'ip', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /آی‌پی عمومی/);

    res = runCli(['init', '--activation', '--login-mode', 'bogus', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /روش ورود/);

    res = runCli(['init', '--activation', '--activation-ttl-hours', '0', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /۱ تا ۷۲۰/);

    res = runCli(['init', '--activation', '--ssl', '--port', '8080'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /دامنه/);

    res = runCli(['temp-code'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /فایل وضعیت پیدا نشد/);
    res = runCli(['activation-code'], makeDir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /فایل وضعیت پیدا نشد/);

    // Successful activation init with a custom TTL and IP-only login.
    const dataDir = makeDir();
    res = runCli([
      'init', '--activation', '--activation-ttl-hours', '5', '--login-mode', 'ip',
      '--public-ip', '203.0.113.10', '--base-path', '/pg-b23cli', '--port', '9099',
    ], dataDir);
    assert.equal(res.status, 0, res.stderr);
    assert.ok(extractCode(res.stdout));
    assert.match(res.stdout, /روش ورود: فقط آی‌پی/);
    const disk = readState(dataDir);
    assert.equal(disk.settings.loginMode, 'ip');
    assert.equal(disk.settings.panelPort, 9099);
    assert.equal(disk.settings.basePath, '/pg-b23cli');
    const ttl = Date.parse(disk.owner.activation.expiresAt) - Date.now();
    assert.ok(ttl > 4.5 * 3600 * 1000 && ttl < 5.5 * 3600 * 1000, `ttl=${ttl}`);
    assert.equal(runCli(['validate'], dataDir).status, 0);

    // init still refuses to overwrite an existing state without --force.
    res = runCli(['init', '--activation', '--port', '9099'], dataDir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /از قبل وجود دارد/);
  } finally {
    for (const dir of dirs) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
});

// ----------------------------------------------------------------- updater

const SKIP_NAMES = new Set(['data', 'node_modules', '.git']);

function copyProject(destination) {
  fs.cpSync(ROOT, destination, {
    recursive: true,
    filter: (src) => !SKIP_NAMES.has(path.basename(src)),
  });
}

function setPackageVersion(dir, version) {
  const file = path.join(dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  pkg.version = version;
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

function makeRelease(workDir, version, mutate) {
  const staging = path.join(workDir, `stage-${version}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const topName = `ProxyGate-${version}`;
  const top = path.join(staging, topName);
  copyProject(top);
  setPackageVersion(top, version);
  if (typeof mutate === 'function') mutate(top);
  const archive = path.join(workDir, `release-${version}.tar.gz`);
  const tar = spawnSync('tar', ['-czf', archive, '-C', staging, topName], { encoding: 'utf8' });
  assert.equal(tar.status, 0, `tar failed: ${tar.stderr || tar.error}`);
  return archive;
}

function releaseFetch(archive, tag, hits) {
  return async (url) => {
    const target = String(url);
    if (hits) hits.push(target);
    if (target.includes('/releases/latest')) {
      return new Response(JSON.stringify({
        tag_name: tag,
        tarball_url: 'http://release.test/pkg.tar.gz',
        html_url: `http://release.test/${tag}`,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target === 'http://release.test/pkg.tar.gz') {
      return new Response(fs.readFileSync(archive), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
}

const quietLogger = { log() {} };

function writeLegacyPasswordState(dataDir, basePath = '/pg-b23upd') {
  const state = createInitialState({
    passwordHash: hashPassword(PASSWORD),
    basePath,
    panelPort: 8080,
    publicIp: '203.0.113.10',
  });
  delete state.owner.activated;
  delete state.owner.activation;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  return state;
}

test('update: version helpers, release resolution and backup retention', async () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('v1.1.0', '1.1.0'), 0);
  assert.equal(compareVersions('1.0.9', '1.1.0'), -1);
  assert.equal(compareVersions('not-a-version', '1.0.0'), -1);

  const tagged = await resolveRelease({ version: '1.2.3' });
  assert.equal(tagged.source, 'tag');
  assert.equal(tagged.tag, 'v1.2.3');
  assert.match(tagged.sourceUrl, /\/archive\/refs\/tags\/v1\.2\.3\.tar\.gz$/);

  const custom = await resolveRelease({ sourceUrl: 'http://example.test/custom.tar.gz', version: 'v9.9.9' });
  assert.equal(custom.source, 'custom');
  assert.equal(custom.sourceUrl, 'http://example.test/custom.tar.gz');
  assert.equal(custom.tag, 'v9.9.9');

  let requested = '';
  const released = await resolveRelease({
    fetchImpl: async (url) => {
      requested = String(url);
      return new Response(JSON.stringify({ tag_name: 'v1.1.0', tarball_url: 'http://release.test/pkg.tar.gz' }), { status: 200 });
    },
  });
  assert.match(requested, /api\.github\.com\/repos\/onlyoneiliya\/ProxyGate\/releases\/latest$/);
  assert.equal(released.source, 'release');
  assert.equal(released.tag, 'v1.1.0');
  assert.equal(released.sourceUrl, 'http://release.test/pkg.tar.gz');

  const fallback = await resolveRelease({ fetchImpl: async () => new Response('nope', { status: 404 }) });
  assert.equal(fallback.source, 'branch');
  assert.match(fallback.sourceUrl, /\/archive\/refs\/heads\/main\.tar\.gz$/);
  assert.match(fallback.warning, /404/);

  const retry = await resolveRelease({ fetchImpl: async () => { throw new Error('network down'); } });
  assert.equal(retry.source, 'branch');
  assert.match(retry.warning, /network down/);

  const backupRoot = makeTempDir('pg-b23-keep-');
  try {
    fs.mkdirSync(path.join(backupRoot, 'unrelated'));
    for (const stamp of ['20260101T000000Z', '20260102T000000Z', '20260103T000000Z', '20260104T000000Z']) {
      fs.mkdirSync(path.join(backupRoot, `update-${stamp}`));
      fs.writeFileSync(path.join(backupRoot, `update-${stamp}.state.json`), '{}');
    }
    cleanupOldBackups(backupRoot, 2);
    const names = fs.readdirSync(backupRoot).sort();
    assert.deepEqual(names, [
      'unrelated',
      'update-20260103T000000Z',
      'update-20260103T000000Z.state.json',
      'update-20260104T000000Z',
      'update-20260104T000000Z.state.json',
    ]);
  } finally {
    try { fs.rmSync(backupRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

test('update: applies a release, backs up app+state, migrates state and reports up-to-date', async (t) => {
  const work = makeTempDir('pg-b23-upd-');
  t.after(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ } });

  const appDir = path.join(work, 'app');
  const dataDir = path.join(work, 'data');
  const backupDir = path.join(work, 'backups');
  copyProject(appDir);
  setPackageVersion(appDir, '1.0.0');
  fs.writeFileSync(path.join(appDir, 'docs-marker.txt'), 'old');
  writeLegacyPasswordState(dataDir);

  const archive = makeRelease(work, '1.1.0', (top) => {
    fs.mkdirSync(path.join(top, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(top, 'docs', 'marker.txt'), 'new-release');
  });

  const calls = { restart: [], health: [], hits: [] };
  const options = {
    appDir,
    dataDir,
    backupDir,
    fetchImpl: releaseFetch(archive, 'v1.1.0', calls.hits),
    installBins: false,
    logger: quietLogger,
    keepBackups: 2,
    runAsApp: ({ appDir: dir, dataDir: dd, stateFile }) => {
      const store = new Store(dd, stateFile);
      // eslint-disable-next-line global-require, import/no-dynamic-require
      const fresh = require(path.join(dir, 'src', 'state.js'));
      const state = fresh.ensureStateShape(store.load());
      store.setState(state);
      store.save();
    },
    restartService: async (arg) => { calls.restart.push(arg); },
    checkHealth: async ({ expectedVersion }) => {
      calls.health.push(expectedVersion);
      const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
      return pkg.version === expectedVersion;
    },
  };

  // --check reports the available update without touching anything.
  const check = await updateProxyGate({ ...options, check: true });
  assert.equal(check.updated, false);
  assert.equal(check.reason, 'check');
  assert.equal(check.currentVersion, '1.0.0');
  assert.equal(check.nextVersion, '1.1.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version, '1.0.0');
  assert.equal(fs.existsSync(backupDir), false, 'check mode creates no backups');
  assert.equal(calls.restart.length, 0);
  assert.equal(calls.health.length, 0);
  assert.ok(calls.hits.includes('http://release.test/pkg.tar.gz'));

  // Real update.
  const result = await updateProxyGate(options);
  assert.equal(result.updated, true);
  assert.equal(result.fromVersion, '1.0.0');
  assert.equal(result.toVersion, '1.1.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version, '1.1.0');
  assert.equal(fs.readFileSync(path.join(appDir, 'docs', 'marker.txt'), 'utf8'), 'new-release');
  assert.equal(fs.readFileSync(path.join(appDir, 'docs-marker.txt'), 'utf8'), 'old', 'untracked files are untouched');
  // Runtime data and the state file are outside the managed entries and only migrated in place.
  assert.equal(fs.existsSync(path.join(appDir, 'data')), false, 'runtime data is never copied back into appDir');
  const migrated = readState(dataDir);
  assert.equal(migrated.owner.activated, true, 'new release state migration ran against the live state');
  assert.equal(migrated.owner.activation, null);
  assert.equal(calls.restart.length, 1);
  assert.deepEqual(calls.restart[0], { service: 'proxygate' });
  assert.deepEqual(calls.health, ['1.1.0']);
  // Backup contains the previous application and the pre-migration state.
  assert.ok(result.backupDir && fs.existsSync(result.backupDir));
  assert.equal(JSON.parse(fs.readFileSync(path.join(result.backupDir, 'package.json'), 'utf8')).version, '1.0.0');
  assert.equal(fs.existsSync(path.join(result.backupDir, 'data')), false);
  const stateBackup = `${result.backupDir}.state.json`;
  assert.ok(fs.existsSync(stateBackup), 'state.json is backed up next to the application backup');
  assert.equal(JSON.parse(fs.readFileSync(stateBackup, 'utf8')).owner.activated, undefined, 'state backup preserves the pre-migration bytes');

  // Running again on the same release is a no-op.
  const upToDate = await updateProxyGate(options);
  assert.equal(upToDate.updated, false);
  assert.equal(upToDate.reason, 'up_to_date');
  assert.equal(calls.restart.length, 1, 'no restart when already on the latest version');
  assert.equal(calls.health.length, 1);
});

test('update: failed health check rolls back application files, state and service', async (t) => {
  const work = makeTempDir('pg-b23-rb-');
  t.after(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ } });

  const appDir = path.join(work, 'app');
  const dataDir = path.join(work, 'data');
  const backupDir = path.join(work, 'backups');
  copyProject(appDir);
  setPackageVersion(appDir, '1.1.0');
  fs.mkdirSync(path.join(appDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'docs', 'marker.txt'), 'old-release');
  writeLegacyPasswordState(dataDir, '/pg-b23rb');
  const originalStateText = fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8');

  const archive = makeRelease(work, '1.2.0', (top) => {
    fs.mkdirSync(path.join(top, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(top, 'docs', 'marker.txt'), 'broken-release');
  });

  const calls = { restart: [], health: [] };
  await assert.rejects(
    () => updateProxyGate({
      appDir,
      dataDir,
      backupDir,
      fetchImpl: releaseFetch(archive, 'v1.2.0'),
      installBins: false,
      logger: quietLogger,
      // Simulate the new release migrating state in a way the health check won't accept.
      runAsApp: ({ dataDir: dd, stateFile }) => {
        const store = new Store(dd, stateFile);
        const state = store.load();
        state.owner.username = 'migrated';
        store.save();
      },
      restartService: async (arg) => { calls.restart.push(arg); },
      checkHealth: async ({ expectedVersion }) => {
        calls.health.push(expectedVersion);
        return false;
      },
    }),
    /به‌روزرسانی ProxyGate ناموفق بود/,
  );

  // Application files, state and the service are back on the previous release.
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version, '1.1.0');
  assert.equal(fs.readFileSync(path.join(appDir, 'docs', 'marker.txt'), 'utf8'), 'old-release');
  assert.equal(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'), originalStateText, 'state.json is restored from the pre-update backup');
  assert.deepEqual(calls.health, ['1.2.0']);
  assert.deepEqual(calls.restart, [{ service: 'proxygate' }, { service: 'proxygate', rollback: true }]);
  const backups = fs.readdirSync(backupDir).filter((name) => name.startsWith('update-') && !name.endsWith('.state.json'));
  assert.equal(backups.length, 1, 'backup is kept for inspection after rollback');
});

test('update: rejects older releases without --force and skips unmanaged backup when preparing', async (t) => {
  const work = makeTempDir('pg-b23-old-');
  t.after(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ } });

  const appDir = path.join(work, 'app');
  const dataDir = path.join(work, 'data');
  const backupDir = path.join(work, 'backups');
  copyProject(appDir);
  setPackageVersion(appDir, '2.0.0');
  writeLegacyPasswordState(dataDir);

  const archive = makeRelease(work, '1.9.0');
  let restarts = 0;
  const baseOptions = {
    appDir,
    dataDir,
    backupDir,
    fetchImpl: releaseFetch(archive, 'v1.9.0'),
    installBins: false,
    logger: quietLogger,
    restartService: async () => { restarts += 1; },
    checkHealth: async () => true,
    runAsApp: () => {},
  };
  await assert.rejects(() => updateProxyGate(baseOptions), /قدیمی‌تر از نسخهٔ نصب‌شده/);
  assert.equal(restarts, 0);
  assert.equal(fs.existsSync(backupDir), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version, '2.0.0');

  // --check on a newer installed version is informational, not an error.
  const newer = await updateProxyGate({ ...baseOptions, check: true });
  assert.equal(newer.reason, 'newer_installed');
  assert.equal(newer.updated, false);
});
