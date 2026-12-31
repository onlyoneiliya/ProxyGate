'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const { HttpError } = require('../src/util');
const { decryptBackup } = require('../src/backup');
const { FAKE_TELEMT, startTestApp, loginClient, freePort, startEchoServer, socks5Echo, jsonResponse, RawClient } = require('./helpers');

const PASSWORD = 'TestPassword123!';
const AD_TAG = '1234567890abcdef1234567890abcdef';
const TG_TOKEN = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij';

test('api: MTProto inbound lifecycle through the Telemt engine (fake binary)', async (t) => {
  const env = await startTestApp({
    appOptions: {
      telemtCommand: [process.execPath, FAKE_TELEMT, 'run'],
      readyTimeoutMs: 6000,
    },
  });
  t.after(() => env.close());
  const owner = await loginClient(env);
  const port = await freePort();
  const configPathFor = (id) => path.join(env.app.config.enginesDir, 'mtproto', id, 'telemt.toml');

  // Create the MTProto container. It holds listener/protocol/transport
  // settings only; without a proxy user the engine is neither configured nor
  // launched and the runtime reports "no_users".
  const created = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'MTProto TLS',
      protocol: 'mtproto',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
      enabled: true,
      mtproto: {
        transport: 'tls',
        fakeTlsDomain: 'example.com',
        channel: 'https://t.me/My_Channel',
        adTag: AD_TAG,
        preferIp: 'ipv4',
      },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  assert.equal(inbound.protocol, 'mtproto');
  assert.equal(inbound.state.status, 'no_users');
  assert.equal(inbound.mtproto.channel, '@my_channel');
  assert.equal(inbound.mtproto.channelUrl, 'https://t.me/my_channel');
  assert.equal(inbound.mtproto.adTag, AD_TAG);
  assert.equal(inbound.mtproto.secret, undefined, 'MTProto secrets belong to proxy users, never the container');
  assert.deepEqual(inbound.users, []);
  assert.deepEqual(inbound.userCounts, { total: 0, enabled: 0, blocked: 0 });
  assert.equal(inbound.share.available, true);
  assert.equal(inbound.share.host, '203.0.113.10');
  assert.equal(inbound.share.tg, undefined, 'the container share never carries a user secret');
  assert.equal(inbound.share.tme, undefined);
  assert.equal(inbound.share.channelUrl, 'https://t.me/my_channel');
  assert.equal(inbound.share.adTagActive, true);
  assert.match(inbound.share.note, /Ad Tag/);

  const configPath = configPathFor(inbound.id);
  assert.equal(fs.existsSync(configPath), false, 'Telemt must not be configured or launched without active users');

  // First proxy user: Telemt is configured with [access.users] and launched.
  const firstRes = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Main User', username: 'proxygate' },
  });
  assert.equal(firstRes.status, 201, JSON.stringify(firstRes.data));
  const firstUser = firstRes.data.user;
  assert.equal(firstUser.username, 'proxygate');
  assert.match(firstUser.secret, /^[0-9a-f]{32}$/);
  const secret1 = firstUser.secret;
  const expectedPublic = `ee${secret1}${Buffer.from('example.com').toString('hex')}`;
  assert.equal(firstUser.links.available, true);
  assert.equal(firstUser.links.host, '203.0.113.10');
  assert.equal(firstUser.links.tg, `tg://proxy?server=203.0.113.10&port=${port}&secret=${expectedPublic}`);
  assert.equal(firstUser.links.tme, `https://t.me/proxy?server=203.0.113.10&port=${port}&secret=${expectedPublic}`);
  assert.equal(firstUser.links.channelUrl, 'https://t.me/my_channel');
  assert.equal(firstUser.links.adTagActive, true);
  assert.match(firstUser.links.note, /Ad Tag/);
  assert.equal(firstUser.links.secret, secret1);
  assert.equal(firstRes.data.inbound.state.status, 'running');
  assert.ok(firstRes.data.inbound.state.pid > 0);
  assert.deepEqual(firstRes.data.inbound.userCounts, { total: 1, enabled: 1, blocked: 0 });
  assert.equal(firstRes.data.inbound.share.tg, undefined, 'container share stays credential-free');
  const pidAfterFirst = firstRes.data.inbound.state.pid;

  assert.equal(fs.existsSync(configPath), true);
  const toml1 = fs.readFileSync(configPath, 'utf8');
  assert.match(toml1, new RegExp(`ad_tag = "${AD_TAG}"`));
  assert.match(toml1, /tls = true/);
  assert.match(toml1, /tls_domain = "example\.com"/);
  assert.match(toml1, new RegExp(`\\[access\\.users\\]\\n"proxygate" = "${secret1}"`));
  assert.match(toml1, new RegExp(`ip = "127\\.0\\.0\\.1"\\nport = ${port}`));
  assert.doesNotMatch(toml1, /\[\[upstreams\]\]/);

  const logs = await owner.api('GET', `/api/inbounds/${inbound.id}/logs`);
  assert.equal(logs.status, 200);
  assert.ok(logs.data.logs.some((line) => line.includes('fake telemt listening')));
  assert.ok(logs.data.logs.some((line) => line.includes('Telemt is listening')));

  // A second proxy user gets its own [access.users] entry and secret; adding it
  // relaunches Telemt with both users.
  const secondRes = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Second', username: 'second_user' },
  });
  assert.equal(secondRes.status, 201, JSON.stringify(secondRes.data));
  const secondUser = secondRes.data.user;
  assert.equal(secondUser.username, 'second_user');
  assert.match(secondUser.secret, /^[0-9a-f]{32}$/);
  const secretB = secondUser.secret;
  assert.notEqual(secretB, secret1);
  assert.equal(secondUser.links.tg.includes(`secret=ee${secretB}`), true);
  assert.equal(secondRes.data.inbound.state.status, 'running');
  assert.notEqual(secondRes.data.inbound.state.pid, pidAfterFirst, 'adding a user relaunches Telemt');
  const pidAfterSecond = secondRes.data.inbound.state.pid;
  const tomlMulti = fs.readFileSync(configPath, 'utf8');
  assert.match(tomlMulti, new RegExp(`\\[access\\.users\\]\\n"proxygate" = "${secret1}"\\n"second_user" = "${secretB}"`));
  assert.match(tomlMulti, new RegExp(`ad_tag = "${AD_TAG}"`));

  // Regenerating one user rotates only that user's secret and relaunches the engine.
  const regenerated = await owner.api('POST', `/api/inbounds/${inbound.id}/users/${firstUser.id}/regenerate`, { body: {} });
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  const secret2 = regenerated.data.user.secret;
  assert.match(secret2, /^[0-9a-f]{32}$/);
  assert.notEqual(secret2, secret1);
  assert.equal(regenerated.data.user.username, 'proxygate');
  assert.equal(regenerated.data.inbound.mtproto.adTag, AD_TAG);
  assert.equal(regenerated.data.inbound.state.status, 'running');
  assert.notEqual(regenerated.data.inbound.state.pid, pidAfterSecond);
  assert.equal(regenerated.data.user.links.tg.includes(`secret=ee${secret2}`), true);
  const tomlRegen = fs.readFileSync(configPath, 'utf8');
  assert.match(tomlRegen, new RegExp(`"proxygate" = "${secret2}"`));
  assert.match(tomlRegen, new RegExp(`"second_user" = "${secretB}"`), 'other users keep their secrets');
  assert.equal(tomlRegen.includes(secret1), false, 'the rotated-out secret is removed from the engine config');
  const pidBefore = regenerated.data.inbound.state.pid;
  assert.equal(pidBefore > 0, true);

  // Switching to tunnel mode adds a SOCKS5 upstream block for Telemt.
  const tunnel = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: {
      mode: 'tunnel',
      upstream: { type: 'socks5', host: '203.0.113.50', port: 1080, username: 'upuser', password: 'uppass' },
    },
  });
  assert.equal(tunnel.status, 200, JSON.stringify(tunnel.data));
  assert.equal(tunnel.data.inbound.mode, 'tunnel');
  assert.equal(tunnel.data.inbound.state.status, 'running');
  const toml2 = fs.readFileSync(configPath, 'utf8');
  assert.match(toml2, /\[\[upstreams\]\]\ntype = "socks5"\naddress = "203\.0\.113\.50:1080"\nusername = "upuser"\npassword = "uppass"/);
  assert.match(toml2, new RegExp(`ad_tag = "${AD_TAG}"`), 'unchanged MTProto fields survive the update');

  // Editing the upstream address later is allowed and rewrites the config.
  const retarget = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { upstream: { type: 'socks5', host: '198.51.100.77', port: 1081, username: '', password: '' } },
  });
  assert.equal(retarget.status, 200);
  const toml3 = fs.readFileSync(configPath, 'utf8');
  assert.match(toml3, /address = "198\.51\.100\.77:1081"/);
  assert.doesNotMatch(toml3, /username = "upuser"/);

  // MTProto tunnels only support SOCKS5 upstreams.
  const httpUpstream = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { upstream: { type: 'http', host: '198.51.100.77', port: 8080 } },
  });
  assert.equal(httpUpstream.status, 400);
  assert.equal(httpUpstream.data.code, 'invalid_upstream');
  assert.match(httpUpstream.data.error, /فقط اوتباند SOCKS5/);

  // Invalid channel / ad tag values are rejected and leave the running engine alone.
  const badChannel = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { mtproto: { channel: 'https://t.me/+privateInvite' } },
  });
  assert.equal(badChannel.status, 400);
  assert.equal(badChannel.data.code, 'invalid_mtproto');
  const badTag = await owner.api('PUT', `/api/inbounds/${inbound.id}`, {
    body: { mtproto: { adTag: '1234' } },
  });
  assert.equal(badTag.status, 400);
  assert.equal(badTag.data.code, 'invalid_mtproto');
  assert.match(badTag.data.error, /Ad Tag/);
  const stillThere = await owner.api('GET', '/api/inbounds');
  assert.equal(stillThere.data.inbounds[0].mtproto.channel, '@my_channel');
  assert.equal(stillThere.data.inbounds[0].state.status, 'running');

  // Creating MTProto with an ad tag but no channel is rejected.
  const tagWithoutChannel = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'Tag only',
      protocol: 'mtproto',
      port: await freePort(),
      listenHost: '127.0.0.1',
      mtproto: { adTag: AD_TAG },
    },
  });
  assert.equal(tagWithoutChannel.status, 400);
  assert.match(tagWithoutChannel.data.error, /کانال/);

  // A valid MTProto container without ad tag starts empty ("no_users"); once a
  // user is added it gets secure-transport links and an informative Ad Tag note.
  const port2 = await freePort();
  const secure = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'MTProto Secure',
      protocol: 'mtproto',
      port: port2,
      listenHost: '127.0.0.1',
      mode: 'direct',
      mtproto: { transport: 'secure', channel: '@promo' },
    },
  });
  assert.equal(secure.status, 201, JSON.stringify(secure.data));
  const secureInbound = secure.data.inbound;
  assert.equal(secureInbound.state.status, 'no_users');
  assert.equal(secureInbound.mtproto.secret, undefined);
  assert.equal(secureInbound.share.available, true);
  assert.equal(secureInbound.share.tg, undefined);
  assert.equal(secureInbound.share.adTagActive, false);
  assert.match(secureInbound.share.note, /@MTProxybot/);
  assert.equal(fs.existsSync(configPathFor(secureInbound.id)), false);

  const secureUserRes = await owner.api('POST', `/api/inbounds/${secureInbound.id}/users`, { body: {} });
  assert.equal(secureUserRes.status, 201, JSON.stringify(secureUserRes.data));
  const secureUser = secureUserRes.data.user;
  assert.equal(secureUser.name, secureUser.username);
  assert.match(secureUser.username, /^pg_[a-z0-9]{8}$/);
  assert.match(secureUser.secret, /^[0-9a-f]{32}$/);
  assert.equal(secureUserRes.data.inbound.state.status, 'running');
  assert.equal(secureUser.links.tg, `tg://proxy?server=203.0.113.10&port=${port2}&secret=dd${secureUser.secret}`);
  assert.equal(secureUser.links.tme, `https://t.me/proxy?server=203.0.113.10&port=${port2}&secret=dd${secureUser.secret}`);
  assert.equal(secureUser.links.adTagActive, false);
  assert.match(secureUser.links.note, /@MTProxybot/);
  const secureToml = fs.readFileSync(configPathFor(secureInbound.id), 'utf8');
  assert.match(secureToml, new RegExp(`\\[access\\.users\\]\\n"${secureUser.username}" = "${secureUser.secret}"`));
  assert.match(secureToml, /secure = true\n.*tls = false/);

  // Stop / start / delete the first container.
  const stopped = await owner.api('POST', `/api/inbounds/${inbound.id}/stop`, { body: {} });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.data.inbound.state.status, 'stopped');
  const started = await owner.api('POST', `/api/inbounds/${inbound.id}/start`, { body: {} });
  assert.equal(started.status, 200);
  assert.equal(started.data.inbound.state.status, 'running');
  assert.equal(started.data.inbound.users.length, 2);
  const deleted = await owner.api('DELETE', `/api/inbounds/${inbound.id}`);
  assert.equal(deleted.status, 200);
  assert.equal(env.app.state.inbounds.length, 1);
  assert.equal(env.app.runtime.getStatus(inbound.id).status, 'stopped');

  // A container on an occupied port can still be created (no engine runs while
  // it has no users), but adding the first user fails with 502 and is rolled
  // back: the failed user is not kept and no created audit entry is written.
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => blocker.close(() => resolve())));
  const busyPort = blocker.address().port;
  const clash = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Clash', protocol: 'mtproto', port: busyPort, listenHost: '127.0.0.1', mode: 'direct', mtproto: { transport: 'tls' } },
  });
  assert.equal(clash.status, 201, JSON.stringify(clash.data));
  assert.equal(clash.data.inbound.state.status, 'no_users');
  const clashUser = await owner.api('POST', `/api/inbounds/${clash.data.inbound.id}/users`, { body: {} });
  assert.equal(clashUser.status, 502, JSON.stringify(clashUser.data));
  assert.equal(clashUser.data.code, 'engine_start_failed');
  const clashState = env.app.state.inbounds.find((item) => item.id === clash.data.inbound.id);
  assert.ok(clashState, 'the container itself remains after a failed user start');
  assert.deepEqual(clashState.users, [], 'the failed user is rolled back');
  assert.equal(env.app.runtime.getStatus(clash.data.inbound.id).status, 'no_users');
  const clashAudit = env.app.state.audit.filter((a) => a.action === 'proxy_user.created' && String(a.details || '').includes('Clash'));
  assert.equal(clashAudit.length, 0, 'the failed mutation is not audited as created');
  assert.equal(env.app.state.inbounds.length, 2);
  assert.equal((await owner.api('DELETE', `/api/inbounds/${clash.data.inbound.id}`)).status, 200);
  assert.equal(env.app.state.inbounds.length, 1);
});

test('api: MTProto limits are written to Telemt config; usage file drives display and reset', async (t) => {
  const env = await startTestApp({
    appOptions: {
      telemtCommand: [process.execPath, FAKE_TELEMT, 'run'],
      readyTimeoutMs: 6000,
    },
  });
  t.after(() => env.close());
  const owner = await loginClient(env);
  const port = await freePort();
  const created = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'MT Limits', protocol: 'mtproto', port, listenHost: '127.0.0.1', mode: 'direct', mtproto: { transport: 'tls' },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const inbound = created.data.inbound;
  const dir = path.join(env.app.config.enginesDir, 'mtproto', inbound.id);
  const configPath = path.join(dir, 'telemt.toml');
  const limitPath = path.join(dir, 'telemt.limit.json');

  const GIB = 1024 ** 3;
  const added = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, {
    body: { name: 'Limited', username: 'limited_user', dataLimitGB: 5, expiresAt: '2030-01-02T03:04:05Z', maxUsers: 2 },
  });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const user = added.data.user;
  assert.equal(user.dataLimitBytes, 5 * GIB);
  assert.equal(user.expiresAt, '2030-01-02T03:04:05.000Z');
  assert.equal(user.maxUsers, 2);
  assert.equal(user.usedBytes, 0);
  assert.equal(user.blocked, false);
  assert.equal(added.data.inbound.state.status, 'running');

  // Telemt receives the native per-user limit tables plus the durable quota state path.
  const toml = fs.readFileSync(configPath, 'utf8');
  assert.match(toml, /quota_state_path = "telemt\.limit\.json"/);
  assert.match(toml, /\[access\.users\]\n"limited_user" = "[0-9a-f]{32}"/);
  assert.match(toml, /\[access\.user_expirations\]\n"limited_user" = "2030-01-02T03:04:05\.000Z"/);
  assert.match(toml, new RegExp(`\\[access\\.user_data_quota\\]\\n"limited_user" = ${5 * GIB}`));
  assert.match(toml, /\[access\.user_max_unique_ips\]\n"limited_user" = 2/);

  // Simulate Telemt's durable quota state: usage above quota marks the user blocked in the API.
  fs.writeFileSync(limitPath, JSON.stringify({
    last_reset_epoch_secs: 1700000000,
    users: {
      limited_user: { used_bytes: 5 * GIB + 10, last_reset_epoch_secs: 1700000000, custom_field: 'keep-me' },
      someone_else: { used_bytes: 42 },
    },
  }), { mode: 0o600 });
  const list = await owner.api('GET', '/api/inbounds');
  const view = list.data.inbounds.find((i) => i.id === inbound.id);
  assert.equal(view.users[0].usedBytes, 5 * GIB + 10);
  assert.equal(view.users[0].remainingBytes, 0);
  assert.equal(view.users[0].blocked, true);
  assert.equal(view.users[0].blockReason, 'quota');
  assert.deepEqual(view.userCounts, { total: 1, enabled: 1, blocked: 1 });

  // Usage is matched by the user's own Telemt username; other entries never leak into it.
  const plain = await owner.api('POST', `/api/inbounds/${inbound.id}/users`, { body: { name: 'Plain', username: 'other_user' } });
  assert.equal(plain.status, 201, JSON.stringify(plain.data));
  assert.equal(plain.data.user.usedBytes, 0);
  assert.equal(plain.data.user.blocked, false);

  // Reset usage: Telemt's limit-file entry is zeroed (other fields kept) and the engine restarts.
  const reset = await owner.api('POST', `/api/inbounds/${inbound.id}/users/${user.id}/reset-usage`, { body: {} });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.user.usedBytes, 0);
  assert.equal(reset.data.user.remainingBytes, 5 * GIB);
  assert.equal(reset.data.user.blocked, false);
  assert.equal(reset.data.inbound.state.status, 'running');
  const state = JSON.parse(fs.readFileSync(limitPath, 'utf8'));
  assert.equal(state.users.limited_user.used_bytes, 0);
  assert.equal(state.users.limited_user.custom_field, 'keep-me', 'unknown Telemt fields are preserved');
  assert.ok(state.users.limited_user.last_reset_epoch_secs > 1700000000);
  assert.ok(state.last_reset_epoch_secs > 1700000000);
  assert.equal(state.users.someone_else.used_bytes, 42, 'other users keep their counters');
  assert.equal(env.app.state.audit.some((a) => a.action === 'proxy_user.usage_reset'), true);

  // PATCH clearing the limits removes the Telemt limit tables again (quota_path stays).
  const patched = await owner.api('PATCH', `/api/inbounds/${inbound.id}/users/${user.id}`, {
    body: { dataLimitGB: 0, expiresAt: null, maxUsers: 0 },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  assert.deepEqual([patched.data.user.dataLimitBytes, patched.data.user.expiresAt, patched.data.user.maxUsers], [0, null, 0]);
  assert.equal(patched.data.inbound.state.status, 'running');
  const tomlCleared = fs.readFileSync(configPath, 'utf8');
  assert.doesNotMatch(tomlCleared, /\[access\.user_(expirations|data_quota|max_unique_ips)\]/);
  assert.match(tomlCleared, /"limited_user" = "[0-9a-f]{32}"/);

  // Reset when no Telemt state file exists is a harmless no-op.
  fs.rmSync(limitPath, { force: true });
  const resetAgain = await owner.api('POST', `/api/inbounds/${inbound.id}/users/${user.id}/reset-usage`, { body: {} });
  assert.equal(resetAgain.status, 200, JSON.stringify(resetAgain.data));
  assert.equal(fs.existsSync(limitPath), false);
  assert.equal(resetAgain.data.inbound.state.status, 'running');
});

test('api: encrypted backups — create, download, prune and full restore', async (t) => {
  const sslCalls = [];
  const env = await startTestApp({
    init: { internalPanelPort: 18099 },
    sslRunner: async (args) => {
      sslCalls.push(args);
      return { ok: true, output: 'stub' };
    },
  });
  t.after(() => env.close());
  let owner = await loginClient(env);
  const echo = await startEchoServer();
  t.after(() => echo.close());
  const backupsDir = env.app.config.backupsDir;

  // Seed state: a sub-user and a running SOCKS5 inbound with known credentials.
  const aliceRes = await owner.api('POST', '/api/users', { body: { username: 'alice', password: 'AlicePass123', role: 'admin' } });
  assert.equal(aliceRes.status, 201);
  const socksPort = await freePort();
  const inboundRes = await owner.api('POST', '/api/inbounds', {
    body: {
      name: 'Backup Socks',
      protocol: 'socks5',
      port: socksPort,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
  });
  assert.equal(inboundRes.status, 201, JSON.stringify(inboundRes.data));
  const inboundId = inboundRes.data.inbound.id;
  // The container starts empty; the proxy user below holds the credentials.
  assert.equal(inboundRes.data.inbound.state.status, 'no_users');
  const backupUserRes = await owner.api('POST', `/api/inbounds/${inboundId}/users`, {
    body: { name: 'Ali', username: 'alice', password: 'BackupSocks1' },
  });
  assert.equal(backupUserRes.status, 201, JSON.stringify(backupUserRes.data));
  assert.equal(await socks5Echo({ proxyPort: socksPort, username: 'alice', password: 'BackupSocks1', targetPort: echo.port }, 'before-backup'), 'before-backup');

  // Domain/access settings that should be preserved by a restore (not taken from the backup).
  const access1 = await owner.api('PUT', '/api/settings/access', { body: { domain: 'panel.example.com', sslEnabled: false } });
  assert.equal(access1.status, 200, JSON.stringify(access1.data));
  assert.equal(access1.data.access.domain, 'panel.example.com');
  assert.equal(access1.data.access.sslEnabled, false);
  assert.equal(sslCalls.length, 0);

  // Backup #1 (the one we will later restore after it has been pruned from disk).
  const b1 = await owner.api('POST', '/api/backups', { body: { sendToTelegram: true } });
  assert.equal(b1.status, 201, JSON.stringify(b1.data));
  assert.equal(b1.data.backup.kind, 'manual');
  assert.equal(b1.data.backup.encrypted, 'aes-256-gcm');
  assert.equal(b1.data.backup.createdBy, 'admin');
  assert.equal(b1.data.telegram.ok, false);
  assert.match(b1.data.telegram.error, /ربات تلگرام فعال نیست/);
  assert.equal(env.app.state.audit.some((a) => a.action === 'backup.created'), true);

  // The passphrase API is gone: backups use the server-internal key only.
  assert.equal((await owner.api('GET', '/api/backups/passphrase')).status, 404);
  assert.equal('backupPassphrase' in env.app.state.settings, false);
  const backupKey = env.app.state.settings.backupKey;
  assert.equal(typeof backupKey, 'string');
  assert.ok(backupKey.length >= 8);
  assert.equal(JSON.stringify(b1.data).includes('passphrase'), false);
  assert.equal(env.app.state.audit.some((a) => a.action === 'backup.passphrase_viewed'), false);

  // Download backup #1 and verify the encrypted blob.
  const download = await owner.raw('GET', `${env.basePath}/api/backups/${b1.data.backup.id}/download`);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type'), /application\/octet-stream/);
  assert.match(download.headers.get('content-disposition'), new RegExp(`attachment; filename="${b1.data.backup.file}"`));
  const bytes1 = Buffer.from(await download.arrayBuffer());
  assert.equal(bytes1.length, b1.data.backup.size);
  assert.equal(bytes1.subarray(0, 5).toString('ascii'), 'PGBK1');
  assert.equal(bytes1.toString('latin1').includes(backupKey), false);
  assert.equal(bytes1.toString('latin1').includes('BackupSocks1'), false);
  const payload = decryptBackup(bytes1, backupKey);
  assert.equal(payload.state.inbounds.length, 1);
  assert.equal(payload.state.inbounds[0].users.length, 1);
  assert.equal(payload.state.inbounds[0].users[0].username, 'alice');
  assert.equal(payload.state.inbounds[0].users[0].password, 'BackupSocks1');
  assert.deepEqual(payload.state.inbounds[0].socks5, { auth: true }, 'container-level credentials are never stored or backed up');
  assert.equal(payload.state.users[0].username, 'alice');
  assert.equal(payload.state.users[0].role, 'admin');
  assert.deepEqual(payload.state.sessions, []);
  assert.deepEqual(payload.state.backups, []);
  assert.equal(payload.state.settings.domain, 'panel.example.com', 'the backup keeps the access settings of the moment it was made');
  assert.equal(env.app.state.audit.some((a) => a.action === 'backup.downloaded'), true);

  // Settings validation and retention pruning.
  assert.equal((await owner.api('PUT', '/api/backups/settings', { body: { intervalHours: 0 } })).status, 400);
  assert.equal((await owner.api('PUT', '/api/backups/settings', { body: { retention: 101 } })).status, 400);
  const savedSettings = await owner.api('PUT', '/api/backups/settings', { body: { enabled: true, intervalHours: 6, retention: 2 } });
  assert.equal(savedSettings.status, 200);
  assert.equal(savedSettings.data.settings.intervalHours, 6);
  assert.equal(savedSettings.data.settings.retention, 2);
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await owner.api('POST', '/api/backups', { body: {} })).status, 201);
  }
  const list = await owner.api('GET', '/api/backups');
  assert.equal(list.status, 200);
  assert.equal(list.data.backups.length, 2);
  assert.equal(list.data.backups.every((b) => b.exists), true);
  assert.equal(list.data.canManage, true);
  assert.equal(list.data.settings.retention, 2);
  assert.equal('passphrase' in list.data, false, 'backup list never exposes a passphrase');
  assert.equal('passphrase' in list.data.settings, false);
  assert.equal(JSON.stringify(list.data).includes(backupKey), false, 'the internal backup key is never sent to clients');
  const filesOnDisk = fs.readdirSync(backupsDir).filter((name) => name.endsWith('.pgbackup'));
  assert.equal(filesOnDisk.length, 2, 'pruned backup files must be removed from disk');
  assert.equal(filesOnDisk.includes(b1.data.backup.file), false);
  assert.equal(fs.existsSync(path.join(backupsDir, b1.data.backup.file)), false);
  const prunedId = await owner.api('GET', `/api/backups/${b1.data.backup.id}/download`);
  assert.equal(prunedId.status, 404);

  // Diverge the live state after backup #1: new user, new access settings, new inbound.
  assert.equal((await owner.api('POST', '/api/users', { body: { username: 'bob', password: 'BobPass1234', role: 'admin' } })).status, 201);
  const access2 = await owner.api('PUT', '/api/settings/access', { body: { domain: 'live.example.com', sslEnabled: false, httpsPort: 9443 } });
  assert.equal(access2.status, 200);
  assert.equal(sslCalls.length, 0, 'a legacy httpsPort field is ignored and never invokes the SSL helper');
  assert.equal(access2.data.access.domain, 'live.example.com');
  assert.equal(access2.data.access.sslEnabled, false);
  assert.equal('httpsPort' in access2.data.access, false, 'the separate HTTPS port field is gone');
  assert.equal(access2.data.access.panelPort, 8080);
  assert.equal(env.app.state.settings.panelPort, 8080, 'the unified public panel port is unchanged by httpsPort');
  assert.equal(env.app.state.inbounds.length, 1);

  // Restore error handling.
  assert.equal((await owner.api('POST', '/api/backups/restore', { body: {} })).data.code, 'backup_data_missing');
  assert.equal((await owner.api('POST', '/api/backups/restore', { body: { data: '!!!not-base64!!!' } })).data.code, 'invalid_backup');
  assert.equal((await owner.api('POST', '/api/backups/restore', { body: { data: Buffer.from('garbage bytes here').toString('base64') } })).data.code, 'invalid_backup');
  // A tampered backup file fails decryption; a supplied passphrase field is ignored.
  const tampered = Buffer.from(bytes1);
  tampered[tampered.length - 20] ^= 0xff;
  const tamperedRes = await owner.api('POST', '/api/backups/restore', {
    body: { data: tampered.toString('base64'), passphrase: 'WrongPassphrase!' },
  });
  assert.equal(tamperedRes.status, 400);
  assert.equal(tamperedRes.data.code, 'backup_decrypt_failed');
  assert.match(tamperedRes.data.error, /سازگار نیست یا فایل آسیب دیده/);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'failed restore must not invalidate the session');
  assert.equal(env.app.state.users.some((u) => u.username === 'bob'), true);

  // Successful restore (data URL form) from the downloaded buffer of backup #1 — no passphrase needed.
  const restored = await owner.api('POST', '/api/backups/restore', {
    body: { data: `data:application/octet-stream;base64,${bytes1.toString('base64')}` },
  });
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.ok, true);
  assert.equal(restored.data.summary.inbounds, 1);
  assert.equal(restored.data.summary.users, 1);
  assert.equal(restored.data.summary.proxyUsers, 1);
  assert.equal(restored.data.summary.restoredAt !== undefined, true);
  assert.deepEqual(restored.data.summary.warnings, []);
  assert.equal(owner.cookie, '', 'the restoring session cookie is cleared');

  // Every existing session is invalidated by a restore.
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 401);
  owner = await loginClient(env);
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.data.user.role, 'owner');

  const usersAfter = await owner.api('GET', '/api/users');
  assert.deepEqual(usersAfter.data.users.map((u) => u.username), ['admin', 'alice']);
  const inboundsAfter = await owner.api('GET', '/api/inbounds');
  assert.equal(inboundsAfter.data.inbounds.length, 1);
  assert.equal(inboundsAfter.data.inbounds[0].id, inboundId);
  assert.equal(inboundsAfter.data.inbounds[0].name, 'Backup Socks');
  assert.equal(inboundsAfter.data.inbounds[0].state.status, 'running', 'restored inbounds are started automatically');
  assert.equal(inboundsAfter.data.inbounds[0].users.length, 1);
  assert.equal(inboundsAfter.data.inbounds[0].users[0].username, 'alice');
  assert.equal(inboundsAfter.data.inbounds[0].users[0].password, 'BackupSocks1');
  assert.deepEqual(inboundsAfter.data.inbounds[0].userCounts, { total: 1, enabled: 1, blocked: 0 });

  // Deployment access settings stay with the live server, not the backup.
  const accessAfter = await owner.api('GET', '/api/settings/access');
  assert.equal(accessAfter.data.access.domain, 'live.example.com');
  assert.equal(accessAfter.data.access.publicIp, '203.0.113.10');
  assert.equal(accessAfter.data.access.sslEnabled, false);
  assert.equal('httpsPort' in accessAfter.data.access, false, 'the legacy HTTPS port field is not exposed');
  assert.equal(accessAfter.data.access.basePath, '/pg-testpanel');
  assert.equal(accessAfter.data.access.panelPort, 8080);
  assert.equal(env.app.state.settings.internalPanelPort, 18099, 'the internal loopback port stays local to this server');
  assert.equal(env.app.state.settings.httpsPort, 8080, 'the compatibility HTTPS port mirrors the unified panel port');

  // Backup history for files that still exist is kept; a pre-restore safety copy was written.
  const backupsAfter = await owner.api('GET', '/api/backups');
  assert.equal(backupsAfter.data.backups.length, 2);
  assert.equal(backupsAfter.data.backups.every((b) => b.exists), true);
  const allFiles = fs.readdirSync(backupsDir);
  assert.equal(allFiles.some((name) => name.includes('-pre-restore-')), true, 'a safety backup is written before restoring');
  assert.equal(env.app.state.audit.some((a) => a.action === 'backup.restored' && a.actor === 'admin'), true);

  // The restored inbound actually proxies traffic with the credentials from the backup.
  assert.equal(
    await socks5Echo({ proxyPort: socksPort, username: 'alice', password: 'BackupSocks1', targetPort: echo.port }, 'after-restore'),
    'after-restore',
  );
  // The sub-user from the backup can log in again with the backed-up password.
  const alice = await loginClient(env, 'AlicePass123', 'alice');
  assert.equal((await alice.api('GET', '/api/inbounds')).data.inbounds[0].share.available, true);
});

test('api: Telegram bot settings, connection test and access/SSL configuration', async (t) => {
  const sslCalls = [];
  let failSsl = false;
  const publicPort = await freePort();
  const internalPort = await freePort();
  const env = await startTestApp({
    portOverride: publicPort,
    init: { panelPort: publicPort, internalPanelPort: internalPort },
    sslRunner: async (args) => {
      sslCalls.push(args);
      if (failSsl) throw new HttpError(502, 'اعمال تنظیمات SSL ناموفق بود: شبیه‌سازی خطای Caddy', 'ssl_helper_failed');
      return { ok: true, output: 'stub' };
    },
    appOptions: {
      telegramFetch: async (url) => {
        const method = String(url).split('/').pop();
        if (method === 'getUpdates') return jsonResponse({ ok: true, result: [] });
        if (method === 'getMe') return jsonResponse({ ok: true, result: { id: 1, username: 'pg_test_bot' } });
        if (method === 'sendMessage') return jsonResponse({ ok: true, result: { message_id: 7 } });
        return jsonResponse({ ok: true, result: true });
      },
    },
  });
  t.after(() => env.close());
  const owner = new RawClient(env.baseUrl, env.basePath);
  const ownerLogin = await owner.login(PASSWORD);
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.data));
  const internalBaseUrl = `http://127.0.0.1:${internalPort}`;
  const publicBaseUrl = `http://127.0.0.1:${publicPort}`;

  // --- Telegram settings validation.
  const initial = await owner.api('GET', '/api/telegram');
  assert.equal(initial.status, 200);
  assert.equal(initial.data.telegram.enabled, false);
  assert.equal(initial.data.telegram.status, 'disabled');
  assert.equal(initial.data.telegram.botToken, '');
  assert.deepEqual(initial.data.telegram.adminChatIds, []);

  const badToken = await owner.api('PUT', '/api/telegram', { body: { enabled: true, botToken: 'not-a-token' } });
  assert.equal(badToken.status, 400);
  assert.equal(badToken.data.code, 'invalid_bot_token');
  const missingToken = await owner.api('PUT', '/api/telegram', { body: { enabled: true, botToken: '', adminChatIds: ['123456789'] } });
  assert.equal(missingToken.status, 400);
  const badChats = await owner.api('PUT', '/api/telegram', { body: { enabled: false, botToken: TG_TOKEN, adminChatIds: ['abc', '123456789'] } });
  assert.equal(badChats.status, 400);
  assert.equal(badChats.data.code, 'invalid_chat_ids');
  assert.match(badChats.data.error, /abc/);

  const saved = await owner.api('PUT', '/api/telegram', {
    body: { enabled: false, botToken: TG_TOKEN, adminChatIds: '123456789, -1001234567890 123456789' },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.telegram.enabled, false);
  assert.equal(saved.data.telegram.status, 'disabled');
  assert.equal(saved.data.telegram.botToken, TG_TOKEN);
  assert.deepEqual(saved.data.telegram.adminChatIds, ['123456789', '-1001234567890']);
  assert.equal(env.app.state.audit.some((a) => a.action === 'telegram.updated'), true);

  // Test message goes to every admin chat via the Telegram API.
  const tested = await owner.api('POST', '/api/telegram/test', { body: {} });
  assert.equal(tested.status, 200, JSON.stringify(tested.data));
  assert.equal(tested.data.result.ok, true);
  assert.equal(tested.data.result.sent, 2);
  assert.deepEqual(tested.data.result.failed, []);

  // Enable -> polling starts; disable -> loop stops.
  const enabled = await owner.api('PUT', '/api/telegram', { body: { enabled: true } });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  assert.equal(enabled.data.telegram.enabled, true);
  assert.equal(['starting', 'running'].includes(enabled.data.telegram.status), true);
  assert.equal((await owner.api('GET', '/api/meta')).status, 200, 'server stays responsive while the bot polls');
  const disabled = await owner.api('PUT', '/api/telegram', { body: { enabled: false } });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.data.telegram.enabled, false);
  assert.equal(disabled.data.telegram.status, 'disabled');
  assert.equal(disabled.data.telegram.botToken, TG_TOKEN, 'token is preserved when disabling');

  // --- Access settings: initial view. One unified public port serves domain and IP.
  const socksPort = await freePort();
  const shareHostRes = await owner.api('POST', '/api/inbounds', {
    body: { name: 'Share Host', protocol: 'socks5', port: socksPort, listenHost: '127.0.0.1', mode: 'direct' },
  });
  assert.equal(shareHostRes.status, 201, JSON.stringify(shareHostRes.data));
  const shareUserRes = await owner.api('POST', `/api/inbounds/${shareHostRes.data.inbound.id}/users`, {
    body: { name: 'Share User', username: 'shareuser', password: 'share-pass-123' },
  });
  assert.equal(shareUserRes.status, 201, JSON.stringify(shareUserRes.data));
  const initialAccess = await owner.api('GET', '/api/settings/access');
  assert.equal(initialAccess.status, 200);
  assert.equal(initialAccess.data.access.basePath, '/pg-testpanel');
  assert.equal(initialAccess.data.access.panelPort, publicPort);
  assert.equal('httpsPort' in initialAccess.data.access, false, 'there is no separate HTTPS port field');
  assert.equal(initialAccess.data.access.publicIp, '203.0.113.10');
  assert.equal(initialAccess.data.access.domain, '');
  assert.equal(initialAccess.data.access.sslEnabled, false);
  assert.equal(initialAccess.data.access.loginMode, 'both');
  assert.equal(initialAccess.data.access.sslHelperAvailable, true);
  assert.equal(initialAccess.data.access.shareHost, '203.0.113.10');
  assert.deepEqual(initialAccess.data.access.loginUrls.map((u) => u.url), [`http://203.0.113.10:${publicPort}/pg-testpanel/`]);

  // --- Enable automatic HTTPS for a domain. The public panel port is shared with
  // Caddy (it takes over the unified port) while Node moves to a loopback port.
  const withSsl = await owner.api('PUT', '/api/settings/access', { body: { domain: 'Panel.Example.com', sslEnabled: true, loginMode: 'both' } });
  assert.equal(withSsl.status, 200, JSON.stringify(withSsl.data));
  assert.deepEqual(sslCalls, [['apply', 'panel.example.com', String(internalPort), String(publicPort)]]);
  assert.equal(withSsl.data.access.domain, 'panel.example.com');
  assert.equal(withSsl.data.access.sslEnabled, true);
  assert.equal(withSsl.data.access.loginMode, 'domain', 'HTTPS forces domain-only login even when both was requested');
  assert.equal('httpsPort' in withSsl.data.access, false);
  assert.equal(withSsl.data.access.panelPort, publicPort);
  assert.equal(withSsl.data.access.publicIp, '203.0.113.10', 'omitted fields keep their previous value');
  assert.deepEqual(withSsl.data.access.loginUrls.map((u) => u.url), [
    `https://panel.example.com:${publicPort}/pg-testpanel/`,
  ], 'with HTTPS active there is no IP login link; the domain link uses the unified panel port');
  assert.equal(env.app.state.settings.panelPort, publicPort);
  assert.equal(env.app.state.settings.httpsPort, publicPort, 'the compatibility port mirrors the unified public port');
  assert.equal(env.app.state.settings.internalPanelPort, internalPort);
  assert.equal(env.app.state.settings.sslApplied, true);
  assert.equal(env.app.state.settings.loginMode, 'domain');

  // Node now serves the panel on the internal loopback port only.
  owner.baseUrl = internalBaseUrl;
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'existing sessions keep working on the loopback listener');

  // IP and loopback host logins are rejected; only the domain host may sign in.
  const ipLogin = new RawClient(internalBaseUrl, env.basePath, { hostHeader: `203.0.113.10:${publicPort}` });
  const ipLoginRes = await ipLogin.login(PASSWORD);
  assert.equal(ipLoginRes.status, 403, JSON.stringify(ipLoginRes.data));
  assert.equal(ipLoginRes.data.code, 'login_host_not_allowed');
  const loopbackLogin = new RawClient(internalBaseUrl, env.basePath, { hostHeader: `127.0.0.1:${internalPort}` });
  const loopbackLoginRes = await loopbackLogin.login(PASSWORD);
  assert.equal(loopbackLoginRes.status, 403, JSON.stringify(loopbackLoginRes.data));
  assert.equal(loopbackLoginRes.data.code, 'login_host_not_allowed');
  const domainLogin = new RawClient(internalBaseUrl, env.basePath, { hostHeader: `panel.example.com:${publicPort}` });
  const domainLoginRes = await domainLogin.login(PASSWORD);
  assert.equal(domainLoginRes.status, 200, JSON.stringify(domainLoginRes.data));
  assert.equal(domainLoginRes.data.user.role, 'owner');

  // The meta endpoint also reports the forced domain-only mode.
  const metaWithSsl = await new RawClient(internalBaseUrl, env.basePath, { hostHeader: `panel.example.com:${publicPort}` }).api('GET', '/api/meta');
  assert.equal(metaWithSsl.status, 200);
  assert.equal(metaWithSsl.data.loginMode, 'domain');

  // Share links now prefer the domain: the container reports the host only,
  // while every proxy user's links are rebuilt from the new public host.
  const inboundAfter = await owner.api('GET', '/api/inbounds');
  assert.equal(inboundAfter.data.inbounds[0].effectivePublicHost, 'panel.example.com');
  assert.equal(inboundAfter.data.inbounds[0].share.host, 'panel.example.com');
  assert.equal(inboundAfter.data.inbounds[0].share.tg, undefined, 'containers never expose credential links');
  assert.equal(inboundAfter.data.inbounds[0].users[0].links.host, 'panel.example.com');
  assert.equal(inboundAfter.data.inbounds[0].users[0].links.tg, `tg://socks?server=panel.example.com&port=${socksPort}&user=shareuser&pass=share-pass-123`);
  assert.equal(inboundAfter.data.inbounds[0].users[0].links.uri, `socks5://shareuser:share-pass-123@panel.example.com:${socksPort}#Share%20User`);

  // --- Disable SSL: helper is called once; Node moves back to the public port;
  // the unified panel port is used for both domain and IP links over HTTP.
  const noSsl = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: false, loginMode: 'both' } });
  assert.equal(noSsl.status, 200, JSON.stringify(noSsl.data));
  assert.deepEqual(sslCalls, [
    ['apply', 'panel.example.com', String(internalPort), String(publicPort)],
    ['disable'],
  ]);
  assert.equal(noSsl.data.access.sslEnabled, false);
  assert.equal(noSsl.data.access.loginMode, 'both');
  assert.equal(noSsl.data.access.panelPort, publicPort);
  assert.deepEqual(noSsl.data.access.loginUrls.map((u) => u.url), [
    `http://panel.example.com:${publicPort}/pg-testpanel/`,
    `http://203.0.113.10:${publicPort}/pg-testpanel/`,
  ], 'without HTTPS, domain and IP share the same unified panel port');
  owner.baseUrl = publicBaseUrl;
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'the session survives the listener moving back to the public port');
  const again = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: false } });
  assert.equal(again.status, 200);
  assert.equal(sslCalls.length, 2, 'repeating disable does not call the helper again');

  // --- Validation failures never touch the helper or the state.
  const noDomain = await owner.api('PUT', '/api/settings/access', { body: { domain: '', sslEnabled: true } });
  assert.equal(noDomain.status, 400);
  assert.equal(noDomain.data.code, 'domain_required');
  const badDomain = await owner.api('PUT', '/api/settings/access', { body: { domain: 'https://bad domain/path', sslEnabled: true } });
  assert.equal(badDomain.status, 400);
  assert.equal(badDomain.data.code, 'invalid_domain');
  const badIp = await owner.api('PUT', '/api/settings/access', { body: { publicIp: '999.999.999.999' } });
  assert.equal(badIp.status, 400);
  assert.equal(badIp.data.code, 'invalid_public_ip');
  const badMode = await owner.api('PUT', '/api/settings/access', { body: { loginMode: 'magic' } });
  assert.equal(badMode.status, 400);
  assert.equal(badMode.data.code, 'invalid_login_mode');
  const domainWithoutDomain = await owner.api('PUT', '/api/settings/access', { body: { domain: '', sslEnabled: false, loginMode: 'domain' } });
  assert.equal(domainWithoutDomain.status, 400);
  assert.equal(domainWithoutDomain.data.code, 'login_mode_unavailable');
  const ipWithoutIp = await owner.api('PUT', '/api/settings/access', { body: { publicIp: '', sslEnabled: false, loginMode: 'ip' } });
  assert.equal(ipWithoutIp.status, 400);
  assert.equal(ipWithoutIp.data.code, 'login_mode_unavailable');
  assert.equal(sslCalls.length, 2);

  // --- Helper failure keeps the previous access settings intact and restores
  // the HTTP listener on the public panel port.
  failSsl = true;
  const failed = await owner.api('PUT', '/api/settings/access', { body: { domain: 'panel2.example.com', sslEnabled: true } });
  assert.equal(failed.status, 502, JSON.stringify(failed.data));
  assert.equal(failed.data.code, 'ssl_helper_failed');
  assert.deepEqual(sslCalls[2], ['apply', 'panel2.example.com', String(internalPort), String(publicPort)]);
  const afterFailure = await owner.api('GET', '/api/settings/access');
  assert.equal(afterFailure.data.access.domain, 'panel.example.com');
  assert.equal(afterFailure.data.access.sslEnabled, false);
  assert.equal(afterFailure.data.access.loginMode, 'both');
  assert.equal(afterFailure.data.access.panelPort, publicPort);
  assert.equal(env.app.state.settings.sslApplied, false);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'the public listener is restored after a helper failure');

  failSsl = false;
  const success = await owner.api('PUT', '/api/settings/access', { body: { domain: 'panel2.example.com', sslEnabled: true, publicIp: '203.0.113.20', loginMode: 'ip' } });
  assert.equal(success.status, 200, JSON.stringify(success.data));
  assert.deepEqual(sslCalls[3], ['apply', 'panel2.example.com', String(internalPort), String(publicPort)]);
  assert.equal(success.data.access.domain, 'panel2.example.com');
  assert.equal(success.data.access.publicIp, '203.0.113.20');
  assert.equal(success.data.access.sslEnabled, true);
  assert.equal(success.data.access.loginMode, 'domain', 'IP-only login is overridden to domain-only while HTTPS is active');
  assert.equal(success.data.access.panelPort, publicPort);
  assert.deepEqual(success.data.access.loginUrls.map((u) => u.url), [
    `https://panel2.example.com:${publicPort}/pg-testpanel/`,
  ]);
  owner.baseUrl = internalBaseUrl;
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);

  // --- A legacy httpsPort in the body or state is ignored: the unified public
  // panel port stays the same and the helper always receives internal + public.
  const keepPort = await owner.api('PUT', '/api/settings/access', { body: { publicIp: '203.0.113.21', httpsPort: 9443 } });
  assert.equal(keepPort.status, 200, JSON.stringify(keepPort.data));
  assert.equal(keepPort.data.access.publicIp, '203.0.113.21');
  assert.equal(keepPort.data.access.panelPort, publicPort);
  assert.equal('httpsPort' in keepPort.data.access, false);
  assert.equal(env.app.state.settings.panelPort, publicPort);
  assert.equal(env.app.state.settings.httpsPort, publicPort);
  assert.deepEqual(sslCalls[4], ['apply', 'panel2.example.com', String(internalPort), String(publicPort)]);
  assert.deepEqual(keepPort.data.access.loginUrls.map((u) => u.url), [
    `https://panel2.example.com:${publicPort}/pg-testpanel/`,
  ]);
  assert.equal(env.app.state.audit.some((a) => a.action === 'access.updated' && a.details.includes(`port=${publicPort}`) && a.details.includes('login=domain')), true, 'audit logs the unified public port and domain-only login');
  const badLegacyPort = await owner.api('PUT', '/api/settings/access', { body: { httpsPort: 0 } });
  assert.equal(badLegacyPort.status, 200, 'a legacy httpsPort value is ignored, not validated');
  assert.equal(badLegacyPort.data.access.panelPort, publicPort);
  assert.deepEqual(sslCalls[5], ['apply', 'panel2.example.com', String(internalPort), String(publicPort)]);

  // Disabling keeps the unified port; IP-only is allowed again over HTTP on it.
  const disabledFinal = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: false, loginMode: 'ip' } });
  assert.equal(disabledFinal.status, 200, JSON.stringify(disabledFinal.data));
  assert.deepEqual(sslCalls[6], ['disable']);
  assert.equal(disabledFinal.data.access.sslEnabled, false);
  assert.equal(disabledFinal.data.access.loginMode, 'ip');
  assert.equal(disabledFinal.data.access.panelPort, publicPort);
  assert.deepEqual(disabledFinal.data.access.loginUrls.map((u) => u.url), [
    `http://203.0.113.21:${publicPort}/pg-testpanel/`,
  ]);
  owner.baseUrl = publicBaseUrl;
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);

  // Re-enabling forces domain-only again and reuses the internal loopback port.
  const reenabled = await owner.api('PUT', '/api/settings/access', { body: { sslEnabled: true, loginMode: 'ip' } });
  assert.equal(reenabled.status, 200, JSON.stringify(reenabled.data));
  assert.deepEqual(sslCalls[7], ['apply', 'panel2.example.com', String(internalPort), String(publicPort)]);
  assert.equal(reenabled.data.access.loginMode, 'domain');
  assert.deepEqual(reenabled.data.access.loginUrls.map((u) => u.url), [
    `https://panel2.example.com:${publicPort}/pg-testpanel/`,
  ]);
  owner.baseUrl = internalBaseUrl;
  assert.equal((await owner.request('GET', `${env.basePath}/api/meta`)).status, 200, 'base path does not change when the domain changes');
});
