'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

const {
  hashPassword,
  verifyPassword,
  validatePassword,
  validateOwnerUsernameInput,
  ownerUsername,
  ownerPrincipal,
  LoginLimiter,
  createSubuser,
  can,
  SUBUSER_ROLES,
  ROLE_LABELS,
} = require('../src/auth');
const {
  createInitialState, normalizeImportedState, ensureStateShape, normalizeAdminChatIds,
  defaultThemeSettings, normalizeTheme, THEME_DEFAULTS, THEME_OPTIONS,
} = require('../src/state');
const {
  normalizeDomain,
  normalizeTelegramChannel,
  normalizeAdTag,
  generateMtprotoSecret,
  mtprotoPublicSecret,
  mtprotoLinks,
  buildTelemtConfig,
} = require('../src/mtproto');
const {
  MAX_PROXY_USERS,
  DEFAULT_MAX_PROXY_USERS,
  MAX_INBOUND_PROXY_USERS,
  MAX_USER_DEVICES,
  MAX_DATA_LIMIT_BYTES,
  validateMaxProxyUsers,
  normalizeDataLimitBytes,
  normalizeDataLimitGb,
  normalizeExpiresAt,
  normalizeMaxUserDevices,
  proxyUserBlockReason,
  proxyUserDisplayName,
  resetProxyUserUsage,
  normalizeInbound,
  migrateInbound,
  createProxyUser,
  updateProxyUser,
  regenerateProxyUser,
  deleteProxyUser,
  activeProxyUsers,
  proxyUserCounts,
  assertNoPortConflict,
  effectivePublicHost,
  buildInboundShare,
  buildProxyUserLinks,
  serializeInbound,
  serializeProxyUser,
} = require('../src/inbounds');
const { encodeAddress } = require('../src/socks5');
const { encryptBackup, decryptBackup, prepareStateForBackup, MAGIC } = require('../src/backup');
const {
  normalizeAccessInput,
  buildLoginUrls,
  effectiveLoginMode,
  sslActive,
  DEFAULT_INTERNAL_PANEL_PORT,
} = require('../src/ssl');

const AD_TAG = '1234567890abcdef1234567890abcdef';

test('mtproto: domain validation and normalization', () => {
  assert.equal(normalizeDomain('Panel.Example.COM'), 'panel.example.com');
  assert.equal(normalizeDomain('panel.example.com.'), 'panel.example.com');
  assert.equal(normalizeDomain('', {}), '');
  assert.throws(() => normalizeDomain('http://panel.example.com'));
  assert.throws(() => normalizeDomain('panel.example.com/path'));
  assert.throws(() => normalizeDomain('panel.example.com:8443'));
  assert.throws(() => normalizeDomain('localhost'));
  assert.throws(() => normalizeDomain('-bad.example.com'));
  assert.throws(() => normalizeDomain('bad-.example.com'));
});

test('mtproto: telegram channel input formats and private-link rejection', () => {
  assert.equal(normalizeTelegramChannel('@My_Channel'), '@my_channel');
  assert.equal(normalizeTelegramChannel('https://t.me/My_Channel'), '@my_channel');
  assert.equal(normalizeTelegramChannel('t.me/My_Channel?single'), '@my_channel');
  assert.equal(normalizeTelegramChannel('telegram.me/My_Channel/'), '@my_channel');
  assert.equal(normalizeTelegramChannel('t.me/s/My_Channel'), '@my_channel');
  assert.equal(normalizeTelegramChannel(''), '');
  assert.throws(() => normalizeTelegramChannel('https://t.me/+AbCdEf123'));
  assert.throws(() => normalizeTelegramChannel('https://t.me/joinchat/AbCdEf123'));
  assert.throws(() => normalizeTelegramChannel('https://t.me/c/123456/78'));
  assert.throws(() => normalizeTelegramChannel('ab'));
  // Channel usernames cannot start with a digit.
  assert.throws(() => normalizeTelegramChannel('@123channel'));
});

test('mtproto: ad tag validation', () => {
  assert.equal(normalizeAdTag(AD_TAG.toUpperCase()), AD_TAG);
  assert.equal(normalizeAdTag(''), '');
  assert.throws(() => normalizeAdTag('1234'));
  assert.throws(() => normalizeAdTag('0'.repeat(32)));
  assert.throws(() => normalizeAdTag('z'.repeat(32)));
});

test('mtproto: secrets and public links for each transport', () => {
  const secret = generateMtprotoSecret();
  assert.match(secret, /^[0-9a-f]{32}$/);
  const base = {
    id: 'inb_1',
    protocol: 'mtproto',
    listenHost: '0.0.0.0',
    port: 4443,
    publicHost: '',
    mode: 'direct',
    upstream: null,
    mtproto: { secret, transport: 'tls', fakeTlsDomain: 'example.com', channel: '', adTag: '', preferIp: 'ipv4' },
  };
  const tlsSecret = mtprotoPublicSecret(base);
  assert.equal(tlsSecret, `ee${secret}${Buffer.from('example.com').toString('hex')}`);
  const secure = mtprotoPublicSecret({ ...base, mtproto: { ...base.mtproto, transport: 'secure' } });
  assert.equal(secure, `dd${secret}`);
  const classic = mtprotoPublicSecret({ ...base, mtproto: { ...base.mtproto, transport: 'classic' } });
  assert.equal(classic, secret);

  const links = mtprotoLinks(base, '203.0.113.10');
  assert.equal(links.tg, `tg://proxy?server=203.0.113.10&port=4443&secret=${tlsSecret}`);
  assert.equal(links.tme, `https://t.me/proxy?server=203.0.113.10&port=4443&secret=${tlsSecret}`);

  const override = mtprotoLinks({ ...base, publicHost: 'proxy.example.com' }, '203.0.113.10');
  assert.match(override.tg, /server=proxy\.example\.com/);
  assert.deepEqual(mtprotoLinks({ ...base, publicHost: '' }, ''), { tg: '', tme: '' });

  // Per-user secret override is what each proxy user's link is built from.
  const otherSecret = 'd'.repeat(32);
  const perUser = mtprotoLinks(base, '203.0.113.10', otherSecret);
  assert.match(perUser.tg, new RegExp(`secret=ee${otherSecret}6578616d706c652e636f6d$`));
  assert.match(mtprotoPublicSecret(base.mtproto, otherSecret), new RegExp(`^ee${otherSecret}`));
});

test('mtproto: Telemt config content for direct and tunnel mode', () => {
  const inbound = normalizeInbound({
    name: 'MT Direct',
    protocol: 'mtproto',
    port: 4443,
    publicHost: 'proxy.example.com',
    mode: 'direct',
    mtproto: {
      // Legacy single-user input is ignored: credentials live on proxy users.
      secret: 'f'.repeat(32),
      transport: 'tls',
      fakeTlsDomain: 'example.com',
      channel: '@promo_channel',
      adTag: AD_TAG,
      preferIp: 'ipv6',
    },
  });
  assert.equal(inbound.mtproto.secret, undefined);
  assert.deepEqual(inbound.users, []);
  // Inbounds are containers: Telemt cannot be built without an active proxy user.
  assert.throws(() => buildTelemtConfig(inbound), /کاربر فعال/);

  const first = createProxyUser(inbound, { username: 'proxygate', secret: 'a'.repeat(32) });
  assert.equal(first.enabled, true);
  assert.equal(inbound.mtproto.secret, undefined, 'creating a user never stores its secret on the container');
  const toml = buildTelemtConfig(inbound);
  assert.match(toml, /use_middle_proxy = true/);
  assert.match(toml, new RegExp(`ad_tag = "${AD_TAG}"`));
  assert.match(toml, /tls = true/);
  assert.match(toml, /classic = false/);
  assert.match(toml, /secure = false/);
  assert.match(toml, /public_host = "proxy\.example\.com"/);
  assert.match(toml, /public_port = 4443/);
  assert.match(toml, /\[server\]\nport = 4443/);
  assert.match(toml, /\[\[server\.listeners\]\]\nip = "0\.0\.0\.0"\nport = 4443/);
  assert.match(toml, /\[server\.api\]\nenabled = false/);
  assert.match(toml, /tls_domain = "example\.com"/);
  assert.match(toml, /tls_emulation = true/);
  assert.match(toml, /\[network\]\nipv4 = true\nipv6 = true\nprefer = 6/);
  assert.match(toml, /\[access\.users\]\n"proxygate" = "a{32}"/);
  assert.doesNotMatch(toml, /f{32}/, 'legacy container secret must never reach the engine config');
  assert.doesNotMatch(toml, /\[\[upstreams\]\]/);
  // Channel usernames are never written as Telemt config keys; only the ad tag is.
  assert.doesNotMatch(toml, /promo_channel/);

  // Multiple proxy users become multiple [access.users] entries; disabled users are excluded.
  const second = createProxyUser(inbound, { name: 'Second', username: 'second_user', secret: 'b'.repeat(32) });
  const third = createProxyUser(inbound, { name: 'Off', username: 'off_user', secret: 'c'.repeat(32), enabled: false });
  assert.ok(second.id.startsWith('pru_'));
  assert.ok(third.id.startsWith('pru_'));
  const multiToml = buildTelemtConfig(inbound);
  assert.match(multiToml, /\[access\.users\]\n"proxygate" = "a{32}"\n"second_user" = "b{32}"/);
  assert.doesNotMatch(multiToml, /off_user/);
  assert.doesNotMatch(multiToml, /c{32}/);
  // Duplicate usernames are never emitted twice (defensive even if state was hand-edited).
  const dupes = buildTelemtConfig({ ...inbound, users: [...inbound.users, { ...second, id: 'pru_dupe', secret: 'e'.repeat(32) }] });
  assert.equal((dupes.match(/"second_user"/g) || []).length, 1);
  assert.doesNotMatch(dupes, /e{32}/);

  const tunnel = normalizeInbound(
    {
      mode: 'tunnel',
      listenHost: '127.0.0.1',
      upstream: { type: 'socks5', host: '203.0.113.50', port: 1080, username: 'upuser', password: 'up"pass' },
      mtproto: { preferIp: 'ipv4' },
    },
    { existing: inbound },
  );
  const tunnelToml = buildTelemtConfig(tunnel);
  assert.match(tunnelToml, /\[\[upstreams\]\]\ntype = "socks5"\naddress = "203\.0\.113\.50:1080"\nusername = "upuser"\npassword = "up\\"pass"/);
  assert.match(tunnelToml, /ip = "127\.0\.0\.1"/);
  assert.match(tunnelToml, /prefer = 4/);
  assert.match(tunnelToml, /ipv6 = false/);
});

test('inbounds: normalization, validation and immutability', () => {
  const socks = normalizeInbound({
    name: '  Socks Main  ',
    protocol: 'socks5',
    port: '1080',
    listenHost: '0.0.0.0',
    mode: 'direct',
    socks5: { auth: true, username: 'alice', password: 'secret-pass' },
  });
  assert.match(socks.id, /^inb_/);
  assert.equal(socks.name, 'Socks Main');
  assert.equal(socks.port, 1080);
  assert.equal(socks.enabled, true);
  assert.equal(socks.upstream, null);
  // Inbounds are containers: container-level credentials are ignored completely.
  assert.deepEqual(socks.socks5, { auth: true });
  assert.deepEqual(socks.users, []);
  assert.equal(socks.socks5.username, undefined);
  assert.equal(socks.socks5.password, undefined);

  // SOCKS5 can never be created unauthenticated; clients always authenticate as proxy users.
  const open = normalizeInbound({ name: 'Open', protocol: 'socks5', port: 1082, socks5: { auth: false, username: 'x', password: 'y' } });
  assert.deepEqual(open.socks5, { auth: true });
  assert.deepEqual(open.users, []);

  assert.throws(() => normalizeInbound({ name: 'x', protocol: 'http', port: 1083 }), /پروتکل/);
  assert.throws(() => normalizeInbound({ name: '', protocol: 'socks5', port: 1083 }), /نام اینباند/);
  assert.throws(() => normalizeInbound({ name: 'x', protocol: 'socks5', port: 70000 }), /پورت/);
  assert.throws(() => normalizeInbound({ name: 'x', protocol: 'socks5', port: 1083, listenHost: 'not-an-ip' }), /آدرس شنود/);
  assert.throws(() => normalizeInbound({ name: 'x', protocol: 'socks5', port: 1083, mode: 'tunnel' }), /تانل/);
  assert.throws(
    () => normalizeInbound({ name: 'x', protocol: 'socks5', port: 1083, mode: 'tunnel', upstream: { type: 'ftp', host: '1.2.3.4', port: 21 } }),
    /socks5 یا http/,
  );
  assert.throws(
    () => normalizeInbound({ name: 'x', protocol: 'mtproto', port: 1083, mode: 'tunnel', upstream: { type: 'http', host: '1.2.3.4', port: 8080 } }),
    /فقط اوتباند SOCKS5/,
  );
  // Changing the protocol of an existing inbound is forbidden.
  assert.throws(
    () => normalizeInbound({ name: 'Socks Main', protocol: 'mtproto', port: 1080 }, { existing: socks }),
    /قابل تغییر نیست/,
  );
  // Editing an inbound keeps its container settings and carries its proxy users over untouched.
  createProxyUser(socks, { name: 'Ali', username: 'alice', password: 'secret-pass' });
  const updated = normalizeInbound({ name: 'Socks Main', port: 1080, mode: 'tunnel', upstream: { type: 'http', host: 'proxy.example.com', port: 3128 } }, { existing: socks });
  assert.deepEqual(updated.socks5, { auth: true });
  assert.equal(updated.users.length, 1);
  assert.equal(updated.users[0].username, 'alice');
  assert.equal(updated.users[0].password, 'secret-pass');
  assert.notEqual(updated.users[0], socks.users[0], 'users are copied so edits cannot mutate live state');
  assert.equal(updated.upstream.type, 'http');
  assert.equal(updated.upstream.host, 'proxy.example.com');

  // MTProto: channel is needed to activate an ad tag, ad tag must be 32 hex.
  assert.throws(
    () => normalizeInbound({ name: 'mt', protocol: 'mtproto', port: 4443, mtproto: { adTag: AD_TAG } }),
    /کانال/,
  );
  assert.throws(
    () => normalizeInbound({ name: 'mt', protocol: 'mtproto', port: 4443, mtproto: { adTag: 'xyz' } }),
    /Ad Tag/,
  );
  const mt = normalizeInbound({
    name: 'mt',
    protocol: 'mtproto',
    port: 4443,
    mtproto: { channel: '@chan', adTag: AD_TAG, transport: 'tls', fakeTlsDomain: 'example.com', preferIp: 'ipv4' },
  });
  assert.equal(mt.mtproto.channel, '@chan');
  assert.equal(mt.mtproto.adTag, AD_TAG);
  assert.equal(mt.mtproto.secret, undefined, 'MTProto secrets belong to proxy users, never the container');
  assert.deepEqual(mt.users, []);

  // Port conflicts
  assert.throws(() => assertNoPortConflict([socks], 8080, { ...socks, id: 'inb_other', port: 8080 }), /رزرو/);
  assert.throws(() => assertNoPortConflict([socks], 8080, { ...socks, id: 'inb_other' }), /قبلاً/);
  assert.doesNotThrow(() => assertNoPortConflict([socks], 8080, { ...socks }));
});

test('inbounds: container share info and per-user links', () => {
  const settings = { domain: 'panel.example.com', publicIp: '203.0.113.10' };
  const socks = normalizeInbound({ name: 'Socks', protocol: 'socks5', port: 1080 });
  const alice = createProxyUser(socks, { name: 'Ali', username: 'alice', password: 'p@ss word' });
  assert.equal(effectivePublicHost(socks, settings), 'panel.example.com');

  // The container-level share never carries credentials; each user owns its links.
  const container = buildInboundShare(socks, settings);
  assert.equal(container.available, true);
  assert.equal(container.host, 'panel.example.com');
  assert.equal(container.auth, true);
  assert.equal(container.tg, undefined);
  assert.equal(container.uri, undefined);

  const share = buildProxyUserLinks(socks, alice, settings);
  assert.equal(share.available, true);
  assert.equal(share.host, 'panel.example.com');
  assert.equal(share.tg, 'tg://socks?server=panel.example.com&port=1080&user=alice&pass=p%40ss%20word');
  assert.equal(share.uri, 'socks5://alice:p%40ss%20word@panel.example.com:1080#Ali');
  assert.equal(buildProxyUserLinks(socks, alice, { domain: '', publicIp: '' }).available, false);
  assert.equal(buildInboundShare(socks, { domain: '', publicIp: '' }).available, false);

  // IP fallback.
  const ipShare = buildProxyUserLinks(socks, alice, { domain: '', publicIp: '203.0.113.10' });
  assert.equal(ipShare.uri, 'socks5://alice:p%40ss%20word@203.0.113.10:1080#Ali');

  // IPv6 hosts: bare host in tg:// query, bracketed host in the URI.
  const ipv6 = normalizeInbound({ name: 'v6', protocol: 'socks5', port: 1085, listenHost: '::' });
  assert.equal(ipv6.listenHost, '::');
  const bob = createProxyUser(ipv6, { username: 'bob', password: 'pw' });
  const v6Share = buildProxyUserLinks(ipv6, bob, { domain: '', publicIp: '2001:db8::1' });
  assert.equal(v6Share.tg, 'tg://socks?server=2001:db8::1&port=1085&user=bob&pass=pw');
  assert.ok(v6Share.uri.startsWith('socks5://bob:pw@[2001:db8::1]:1085#'));

  const mt = normalizeInbound({
    name: 'MT',
    protocol: 'mtproto',
    port: 4443,
    publicHost: 'proxy.example.com',
    mtproto: { transport: 'tls', fakeTlsDomain: 'example.com', channel: '@chan', adTag: AD_TAG },
  });
  const mtUser = createProxyUser(mt, { name: 'Telegram', username: 'proxygate', secret: 'a'.repeat(32) });
  const mtShare = buildProxyUserLinks(mt, mtUser, settings);
  assert.equal(mtShare.host, 'proxy.example.com');
  assert.match(mtShare.tg, /^tg:\/\/proxy\?server=proxy\.example\.com&port=4443&secret=eea{32}6578616d706c652e636f6d$/);
  assert.equal(mtShare.tme.split('secret=')[1], mtShare.tg.split('secret=')[1]);
  assert.equal(mtShare.channelUrl, 'https://t.me/chan');
  assert.equal(mtShare.adTagActive, true);
  assert.equal(mtShare.secret, 'a'.repeat(32));
  const mtContainer = buildInboundShare(mt, settings);
  assert.equal(mtContainer.available, true);
  assert.equal(mtContainer.tg, undefined);
  assert.match(mtContainer.note, /Ad Tag/);
});

test('inbounds: proxy users — create, update, regenerate, delete and limits', () => {
  const inbound = normalizeInbound({ name: 'Users', protocol: 'socks5', port: 1080 });

  // Auto-generated credentials: the display name defaults to the generated username.
  const auto = createProxyUser(inbound);
  assert.match(auto.id, /^pru_/);
  assert.equal(auto.name, auto.username);
  assert.equal(auto.enabled, true);
  assert.match(auto.username, /^pg[a-z0-9]{7}$/);
  assert.ok(auto.password.length >= 16);
  assert.equal(auto.secret, undefined);

  // Custom credentials; an explicit display name is kept.
  const custom = createProxyUser(inbound, { name: 'Ali', username: 'alice', password: 'secret-pass-1' });
  assert.equal(custom.name, 'Ali');
  assert.equal(custom.username, 'alice');
  assert.equal(custom.password, 'secret-pass-1');
  const third = createProxyUser(inbound);
  assert.equal(third.name, third.username);
  assert.equal(new Set(inbound.users.map((u) => u.username)).size, 3, 'generated usernames are unique');

  // A custom username without a display name uses the username as the display name;
  // legacy «کاربر N» labels fall back to the username in display helpers.
  const namedInbound = normalizeInbound({ name: 'Named', protocol: 'socks5', port: 1082 });
  const byUsername = createProxyUser(namedInbound, { username: 'bob', password: 'bob-pass-123' });
  assert.equal(byUsername.name, 'bob');
  assert.equal(proxyUserDisplayName(byUsername), 'bob');
  assert.equal(proxyUserDisplayName(custom), 'Ali');
  assert.equal(proxyUserDisplayName({ name: 'کاربر 1', username: 'legacy_user' }), 'legacy_user');
  assert.equal(proxyUserDisplayName({ name: 'کاربر ۱۲', username: 'legacy_user' }), 'legacy_user');
  assert.equal(proxyUserDisplayName({ name: 'نام دلخواه', username: 'legacy_user' }), 'نام دلخواه');
  assert.equal(proxyUserDisplayName({ name: '', username: 'only_user' }), 'only_user');
  assert.equal(buildProxyUserLinks(namedInbound, { ...byUsername, name: 'کاربر 1' }, { domain: 'panel.example.com', publicIp: '' }).uri.endsWith('#bob'), true, 'legacy auto labels fall back to the username in links');

  // Validation and conflicts.
  assert.throws(() => createProxyUser(inbound, { username: 'alice', password: 'x' }), /قبلاً/);
  assert.throws(() => createProxyUser(inbound, { username: 'bad user', password: 'x' }), /نام کاربری SOCKS5/);
  assert.throws(() => createProxyUser(inbound, { password: 'x', username: 'x'.repeat(65) }), /نام کاربری SOCKS5/);
  assert.throws(() => createProxyUser(inbound, { username: 'okname', password: 'x'.repeat(129) }), /حداکثر/);
  assert.throws(() => createProxyUser(inbound, { username: 'okname', password: 'bad\npass' }), /غیرمجاز/);

  // Update: label, enabled flag and SOCKS5 credentials (unique username enforced).
  const renamed = updateProxyUser(inbound, custom.id, { name: 'Ali Reza', enabled: false, password: 'new-secret-2' });
  assert.equal(renamed.name, 'Ali Reza');
  assert.equal(renamed.enabled, false);
  assert.equal(renamed.password, 'new-secret-2');
  assert.equal(renamed.username, 'alice');
  assert.throws(() => updateProxyUser(inbound, custom.id, { username: auto.username }), /قبلاً/);
  const clearedName = updateProxyUser(inbound, custom.id, { name: '' });
  assert.equal(clearedName.name, clearedName.username, 'empty display name falls back to the username');
  updateProxyUser(inbound, custom.id, { username: 'alice', name: '' });
  assert.throws(() => updateProxyUser(inbound, custom.id, { username: 'bad user' }), /نام کاربری SOCKS5/);
  assert.throws(() => updateProxyUser(inbound, 'pru_missing', { name: 'x' }), /پیدا نشد/);

  // Regenerate rotates only the password and re-enables nothing implicitly.
  const rotated = regenerateProxyUser(inbound, custom.id);
  assert.notEqual(rotated.password, 'new-secret-2');
  assert.equal(rotated.username, 'alice');
  assert.equal(rotated.enabled, false);
  assert.equal(rotated.id, custom.id);

  // Active users drive the engine; counts reflect the enabled ones.
  assert.equal(activeProxyUsers(inbound).length, 2);
  assert.deepEqual(proxyUserCounts(inbound), { total: 3, enabled: 2, blocked: 0 });
  updateProxyUser(inbound, custom.id, { enabled: true });
  assert.equal(activeProxyUsers(inbound).length, 3);
  assert.deepEqual(proxyUserCounts(inbound), { total: 3, enabled: 3, blocked: 0 });

  // Deletion.
  const removed = deleteProxyUser(inbound, third.id);
  assert.equal(removed.id, third.id);
  assert.equal(inbound.users.length, 2);
  assert.throws(() => deleteProxyUser(inbound, third.id), /پیدا نشد/);

  // MTProto users get unique 32-hex secrets and Telemt-safe usernames.
  const mt = normalizeInbound({ name: 'MT', protocol: 'mtproto', port: 4443 });
  const m1 = createProxyUser(mt);
  const m2 = createProxyUser(mt, { name: 'Custom', username: 'custom.user-1', secret: 'b'.repeat(32) });
  assert.equal(m1.name, m1.username, 'MTProto auto display name is the username');
  assert.match(m1.username, /^pg_[a-z0-9]{8}$/);
  assert.match(m1.secret, /^[0-9a-f]{32}$/);
  assert.notEqual(m1.secret, m2.secret);
  assert.equal(m2.username, 'custom.user-1');
  assert.equal(m2.secret, 'b'.repeat(32));
  assert.equal(m1.password, undefined);
  assert.throws(() => createProxyUser(mt, { username: 'custom.user-1' }), /قبلاً/);
  assert.throws(() => createProxyUser(mt, { secret: 'b'.repeat(32) }), /قبلاً/);
  assert.throws(() => createProxyUser(mt, { username: 'bad user' }), /شناسهٔ کاربر MTProto/);
  assert.throws(() => createProxyUser(mt, { secret: 'xyz' }), /۳۲ کاراکتر هگز/);
  const mRot = regenerateProxyUser(mt, m1.id);
  assert.notEqual(mRot.secret, m1.secret);
  assert.equal(mRot.username, m1.username);
  // MTProto updates never rotate the secret directly; regenerate does.
  const mUpd = updateProxyUser(mt, m2.id, { name: 'Renamed', enabled: false });
  assert.equal(mUpd.secret, 'b'.repeat(32));
  assert.equal(mUpd.enabled, false);

  // Per-inbound limit.
  const capped = normalizeInbound({ name: 'Cap', protocol: 'socks5', port: 1081 });
  for (let i = 0; i < MAX_PROXY_USERS; i += 1) createProxyUser(capped);
  assert.throws(() => createProxyUser(capped), /حداکثر/);
});

test('inbounds: legacy state migration moves single-user credentials into inbound.users', () => {
  const legacySocks = {
    id: 'inb_legacy1',
    name: 'Legacy SOCKS',
    protocol: 'socks5',
    enabled: true,
    listenHost: '0.0.0.0',
    port: 1080,
    publicHost: '',
    mode: 'direct',
    upstream: null,
    socks5: { auth: true, username: 'olduser', password: 'oldpass' },
    mtproto: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  };
  const migratedSocks = migrateInbound(JSON.parse(JSON.stringify(legacySocks)));
  assert.deepEqual(migratedSocks.socks5, { auth: true });
  assert.equal(migratedSocks.users.length, 1);
  assert.match(migratedSocks.users[0].id, /^pru_/);
  assert.equal(migratedSocks.users[0].name, 'کاربر اصلی');
  assert.equal(migratedSocks.users[0].enabled, true);
  assert.equal(migratedSocks.users[0].username, 'olduser');
  assert.equal(migratedSocks.users[0].password, 'oldpass');
  // Idempotent: a second pass keeps ids and credentials intact.
  const again = migrateInbound(JSON.parse(JSON.stringify(migratedSocks)));
  assert.deepEqual(again.users, migratedSocks.users);
  assert.deepEqual(again.socks5, { auth: true });

  // Legacy no-auth SOCKS5 inbounds migrate with zero users (engine will wait for one).
  const legacyOpen = migrateInbound({
    ...JSON.parse(JSON.stringify(legacySocks)),
    id: 'inb_legacy2',
    socks5: { auth: false, username: '', password: '' },
  });
  assert.deepEqual(legacyOpen.users, []);
  assert.deepEqual(legacyOpen.socks5, { auth: true });

  const legacyMt = migrateInbound({
    id: 'inb_legacy3',
    name: 'Legacy MT',
    protocol: 'mtproto',
    enabled: true,
    listenHost: '0.0.0.0',
    port: 4443,
    publicHost: '',
    mode: 'direct',
    upstream: null,
    socks5: null,
    mtproto: { secret: 'd'.repeat(32), transport: 'tls', fakeTlsDomain: 'google.com', channel: '', adTag: '', preferIp: 'ipv4' },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  });
  assert.equal(legacyMt.mtproto.secret, undefined);
  assert.equal(legacyMt.users.length, 1);
  assert.equal(legacyMt.users[0].name, 'کاربر اصلی');
  assert.equal(legacyMt.users[0].username, 'proxygate');
  assert.equal(legacyMt.users[0].secret, 'd'.repeat(32));

  // Malformed users are dropped while valid ones survive.
  const messy = migrateInbound({
    ...JSON.parse(JSON.stringify(legacyMt)),
    users: [
      { id: 'pru_ok1', name: 'Valid', enabled: true, username: 'good', secret: 'e'.repeat(32) },
      { id: 'pru_bad1', name: 'Bad', enabled: true, username: 'bad user', secret: 'f'.repeat(32) },
      { id: 'pru_dup1', name: 'Dup', enabled: true, username: 'good', secret: 'a'.repeat(32) },
      'not-an-object',
    ],
  });
  assert.equal(messy.users.length, 1);
  assert.equal(messy.users[0].username, 'good');

  // Serialization: full views include credentials/links, restricted views never do.
  const settings = { domain: '', publicIp: '203.0.113.10' };
  const fullView = serializeInbound(migratedSocks, { principal: { role: 'owner' }, settings });
  assert.equal(fullView.share.host, '203.0.113.10');
  assert.deepEqual(fullView.userCounts, { total: 1, enabled: 1, blocked: 0 });
  assert.equal(fullView.users[0].password, 'oldpass');
  assert.equal(fullView.users[0].links.uri, 'socks5://olduser:oldpass@203.0.113.10:1080#%DA%A9%D8%A7%D8%B1%D8%A8%D8%B1%20%D8%A7%D8%B5%D9%84%DB%8C');
  assert.equal(serializeProxyUser(migratedSocks, migratedSocks.users[0], { full: true, settings }).username, 'olduser');
  const restricted = serializeInbound(migratedSocks, { principal: { role: 'admin' }, settings, canViewSecrets: false });
  assert.equal(restricted.share, null);
  assert.equal(restricted.users[0].username, undefined);
  assert.equal(restricted.users[0].password, undefined);
  assert.equal(restricted.users[0].links, undefined);
  assert.equal(restricted.users[0].name, 'کاربر اصلی');
  assert.deepEqual(restricted.userCounts, { total: 1, enabled: 1, blocked: 0 });
});

test('socks5: address encoding for IPv4, IPv6 and domain targets', () => {
  const v4 = encodeAddress('127.0.0.1', 8080);
  assert.deepEqual([...v4], [1, 127, 0, 0, 1, 0x1f, 0x90]);
  const v6 = encodeAddress('::1', 443);
  assert.equal(v6[0], 4);
  assert.equal(v6.length, 1 + 16 + 2);
  assert.equal(v6.readUInt16BE(v6.length - 2), 443);
  assert.deepEqual([...v6.subarray(1, 17)], [...Buffer.alloc(15), 1]);
  const domain = encodeAddress('example.com', 80);
  assert.equal(domain[0], 3);
  assert.equal(domain[1], 11);
  assert.equal(domain.subarray(2, 13).toString(), 'example.com');
  assert.equal(domain.readUInt16BE(13), 80);
  const mapped = encodeAddress('::ffff:127.0.0.1', 80);
  assert.deepEqual([...mapped.subarray(1, 17)], [...Buffer.alloc(10), 0xff, 0xff, 127, 0, 0, 1]);
});

test('backup: AES-256-GCM round trip, tamper detection and plaintext hygiene', () => {
  const state = createInitialState({
    passwordHash: hashPassword('BackupOwnerPass1!'),
    basePath: '/pg-secret',
    panelPort: 8080,
    publicIp: '203.0.113.10',
    domain: 'panel.example.com',
    sslEnabled: true,
  });
  state.sessions.push({ id: 'ses_x', tokenHash: 'abc', userId: 'owner', expiresAt: new Date(Date.now() + 10000).toISOString() });
  const inbound = normalizeInbound({
    name: 'MT',
    protocol: 'mtproto',
    port: 4443,
  });
  createProxyUser(inbound, { username: 'proxygate', secret: 'b'.repeat(32) });
  state.inbounds.push(inbound);
  assert.equal('backupPassphrase' in state.settings, false, 'legacy backup passphrase is not part of new state');
  assert.equal(typeof state.settings.backupKey, 'string');
  assert.ok(state.settings.backupKey.length >= 32, 'internal backup key is generated per install');
  const backupKey = state.settings.backupKey;
  const buffer = encryptBackup(state, backupKey);
  assert.equal(buffer.subarray(0, MAGIC.length).toString('ascii'), 'PGBK1');
  assert.ok(buffer.length > 100);

  const payload = decryptBackup(buffer, backupKey);
  assert.equal(payload.format, 'proxygate-backup');
  assert.equal(payload.version, 1);
  assert.equal(payload.state.owner.passwordHash, state.owner.passwordHash);
  assert.deepEqual(payload.state.sessions, []);
  assert.equal(payload.state.inbounds[0].users[0].secret, 'b'.repeat(32));
  assert.equal(payload.state.inbounds[0].mtproto.secret, undefined);
  assert.equal(payload.state.settings.basePath, '/pg-secret');

  // Sensitive material must not appear in cleartext in the encrypted blob.
  const text = buffer.toString('latin1');
  assert.equal(text.includes(backupKey), false);
  assert.equal(text.includes('b'.repeat(32)), false);
  assert.equal(text.includes('panel.example.com'), false);

  // Wrong key and tampering both fail without revealing data.
  assert.throws(() => decryptBackup(buffer, 'WrongPassphrase!'), /سازگار نیست یا فایل آسیب دیده/);
  const tampered = Buffer.from(buffer);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBackup(tampered, backupKey), /سازگار نیست یا فایل آسیب دیده/);
  assert.throws(() => decryptBackup(Buffer.from('not a backup'), backupKey), /معتبر نیست/);
  assert.throws(() => decryptBackup(Buffer.from('PGBK1' + 'x'.repeat(80)), backupKey), /معتبر نیست|سازگار نیست/);
  assert.throws(() => encryptBackup(state, 'short'), /حداقل ۸ کاراکتر/);

  const prepared = prepareStateForBackup(state);
  assert.equal(prepared.inbounds.length, 1);
  assert.equal(state.sessions.length, 1); // original is not mutated
});

test('state: imported backups keep deployment access settings and drop sessions', () => {
  const current = createInitialState({
    passwordHash: hashPassword('CurrentPass123!'),
    basePath: '/pg-current',
    panelPort: 9090,
    publicIp: '198.51.100.2',
    domain: 'current.example.com',
    sslEnabled: true,
  });
  current.settings.sslApplied = true;
  current.settings.internalPanelPort = 18077;
  current.settings.telegram.botToken = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij';
  current.settings.telegram.lastUpdateId = 42;
  current.settings.telegram.enabled = true;
  ensureStateShape(current);
  // This server has its own look; a backup carries the theme of the panel that made it.
  current.settings.theme = { accent: 'emerald', snow: 'cyan', snowDensity: 'light', background: 'ocean', radius: 'soft', density: 'compact' };

  const imported = createInitialState({
    passwordHash: hashPassword('OldPass12345!'),
    basePath: '/pg-old',
    panelPort: 8081,
    publicIp: '192.0.2.5',
    domain: 'old.example.com',
    sslEnabled: true,
  });
  imported.sessions.push({ id: 'ses_old', tokenHash: 'x', userId: 'owner', expiresAt: new Date(Date.now() + 100000).toISOString() });
  imported.settings.telegram.enabled = true;
  imported.settings.telegram.botToken = current.settings.telegram.botToken;
  imported.settings.telegram.adminChatIds = ['12345'];
  imported.settings.telegram.status = 'error';
  imported.settings.telegram.lastError = 'old error';
  imported.inbounds.push(normalizeInbound({ name: 'keep me', protocol: 'socks5', port: 1080 }));
  createSubuser(imported, { username: 'alice', password: 'alicepass1', role: 'admin' });
  imported.settings.backupKey = 'imported-key-that-belongs-to-another-server';
  // Owner login and session policy differ between the backup and the local server.
  imported.owner.username = 'backupowner';
  imported.settings.sessionIdleMinutes = 5; // obsolete field from an old backup is dropped
  imported.settings.sessionTtlHours = 2;
  imported.settings.loginMaxFailures = 3;
  imported.settings.loginBlockMinutes = 99;
  imported.settings.theme = { accent: 'rose', snow: 'gold', snowDensity: 'heavy', background: 'violet', radius: 'square', density: 'compact' };
  current.settings.sessionTtlHours = 24;
  current.settings.loginMaxFailures = 12;
  current.settings.loginBlockMinutes = 15;

  const next = normalizeImportedState(imported, current);
  assert.equal(next.owner.username, 'backupowner', 'owner username comes from the backup');
  assert.deepEqual(
    [next.settings.sessionTtlHours, next.settings.loginMaxFailures, next.settings.loginBlockMinutes],
    [24, 12, 15],
    'session and login policy stays local to this server',
  );
  assert.equal('sessionIdleMinutes' in next.settings, false, 'obsolete idle auto-logout setting is dropped from imported backups');
  assert.deepEqual(
    next.settings.theme,
    { accent: 'rose', snow: 'gold', snowDensity: 'heavy', background: 'violet', radius: 'square', density: 'compact' },
    'the panel theme comes from the imported backup',
  );
  assert.equal(next.settings.basePath, '/pg-current');
  assert.equal(next.settings.panelPort, 9090);
  assert.equal(next.settings.publicIp, '198.51.100.2');
  assert.equal(next.settings.domain, 'current.example.com');
  assert.equal(next.settings.sslApplied, true);
  assert.equal(next.settings.httpsPort, 9090, 'the HTTPS alias mirrors the local unified panel port');
  assert.equal(next.settings.panelPort, 9090);
  assert.equal(next.settings.internalPanelPort, 18077, 'the internal loopback port stays local to this server');
  assert.equal(next.settings.loginMode, 'domain', 'imported HTTPS access stays domain-only');
  assert.deepEqual(next.sessions, []);
  assert.equal(next.inbounds[0].name, 'keep me');
  assert.deepEqual(next.inbounds[0].users, []);
  assert.equal(next.users[0].username, 'alice');
  assert.equal(next.users[0].role, 'admin');
  assert.equal(next.settings.backupKey, current.settings.backupKey, 'the local server backup key stays local after importing a backup');
  assert.equal('backupPassphrase' in next.settings, false);
  assert.equal(next.settings.telegram.lastUpdateId, 42);
  assert.equal(next.settings.telegram.status, 'starting');
  assert.equal(next.settings.telegram.lastError, '');
  assert.deepEqual(next.settings.telegram.adminChatIds, ['12345']);
  assert.equal(verifyPassword('OldPass12345!', next.owner.passwordHash), true);

  assert.throws(() => normalizeImportedState({ version: 99 }, current), /سازگار نیست/);
  assert.throws(() => normalizeImportedState({ version: 1, owner: {}, users: [], inbounds: [] }, current), /معتبر نیست/);
  assert.deepEqual(normalizeAdminChatIds(['12345', 'bad', '12345', '-1001234567890']), ['12345', '-1001234567890']);
});

test('state: panel settings defaults, clamping and owner username backfill', () => {
  const state = createInitialState({ passwordHash: hashPassword('x'.repeat(10)), basePath: '/pg-x', panelPort: 8080 });
  assert.equal(state.owner.username, 'admin');
  assert.deepEqual(
    [state.settings.sessionTtlHours, state.settings.loginMaxFailures, state.settings.loginBlockMinutes],
    [168, 8, 10],
  );
  assert.equal('sessionIdleMinutes' in state.settings, false, 'idle auto-logout setting is removed from the defaults');
  assert.deepEqual(state.settings.theme, {
    accent: 'blue', snow: 'white', snowDensity: 'normal', background: 'midnight', radius: 'rounded', density: 'comfortable',
  }, 'panel theme has safe defaults');
  assert.deepEqual(defaultThemeSettings(), THEME_DEFAULTS);
  assert.equal(Object.isFrozen(THEME_DEFAULTS), true);
  assert.equal(Object.isFrozen(THEME_OPTIONS), true);
  for (const [key, def] of Object.entries(THEME_DEFAULTS)) {
    assert.ok(THEME_OPTIONS[key].includes(def), `default ${key} is a valid option`);
    for (const value of THEME_OPTIONS[key]) assert.equal(normalizeTheme({ [key]: value })[key], value);
  }
  // Unknown, missing or wrongly-typed values fall back per field.
  assert.deepEqual(
    normalizeTheme({ accent: 'neon', snow: 'gold', snowDensity: 'extreme', background: 42, radius: 'square', density: 'compact', extra: 'x' }),
    { accent: 'blue', snow: 'gold', snowDensity: 'normal', background: 'midnight', radius: 'square', density: 'compact' },
  );
  assert.deepEqual(normalizeTheme(null), THEME_DEFAULTS);
  assert.deepEqual(normalizeTheme('dark'), THEME_DEFAULTS);
  assert.equal('extra' in normalizeTheme({ extra: 'x' }), false);
  // A custom fallback only accepts valid values too.
  assert.deepEqual(
    normalizeTheme({ accent: 'bogus' }, { accent: 'cyan', snow: 'bogus' }),
    { accent: 'cyan', snow: 'white', snowDensity: 'normal', background: 'midnight', radius: 'rounded', density: 'comfortable' },
  );

  // Older state files had no owner username / panel settings / session activity stamps,
  // and may still carry the removed idle auto-logout value.
  const legacy = createInitialState({ passwordHash: hashPassword('x'.repeat(10)), basePath: '/pg-x', panelPort: 8080 });
  delete legacy.owner.username;
  delete legacy.settings.sessionTtlHours;
  delete legacy.settings.loginMaxFailures;
  delete legacy.settings.loginBlockMinutes;
  legacy.settings.sessionTtlHours = 99999;
  legacy.settings.loginMaxFailures = -5;
  legacy.settings.sessionIdleMinutes = 45;
  legacy.users.push({ id: 'usr_1', username: 'taken', role: 'viewer', passwordHash: hashPassword('password1') });
  legacy.owner.username = 'taken'; // collides with a sub-admin -> falls back to admin
  legacy.settings.backupPassphrase = 'LegacyBackupPass1234567890abcdef';
  delete legacy.settings.backupKey;
  delete legacy.settings.theme;
  delete legacy.settings.httpsPort;
  legacy.sessions.push({ id: 'ses_legacy', tokenHash: 'h', userId: 'owner', createdAt: '2020-01-01T00:00:00.000Z', expiresAt: '2030-01-01T00:00:00.000Z' });
  const before = Date.now();
  ensureStateShape(legacy);
  assert.equal(legacy.owner.username, 'admin', 'collision falls back to admin');
  assert.equal(legacy.users[0].role, 'admin', 'legacy viewer/operator accounts are promoted to admin');
  assert.equal(legacy.settings.backupKey, 'LegacyBackupPass1234567890abcdef', 'legacy backup passphrase becomes the internal backup key so old backups still decrypt');
  assert.equal('backupPassphrase' in legacy.settings, false, 'obsolete backup passphrase is deleted from old state');
  assert.equal('sessionIdleMinutes' in legacy.settings, false, 'obsolete idle auto-logout setting is deleted from old state');
  assert.equal(legacy.settings.sessionTtlHours, 720, 'out-of-range TTL is clamped');
  assert.equal(legacy.settings.loginMaxFailures, 3, 'out-of-range failure cap is clamped');
  assert.equal(legacy.settings.loginBlockMinutes, 10, 'missing block duration uses the default');
  assert.equal(legacy.settings.httpsPort, 8080, 'the compatibility HTTPS port mirrors the unified panel port');
  assert.equal(legacy.settings.panelPort, 8080);
  assert.equal(legacy.settings.internalPanelPort, DEFAULT_INTERNAL_PANEL_PORT, 'legacy states get the default internal loopback port');
  legacy.settings.httpsPort = 80;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.httpsPort, 8080, 'the compatibility HTTPS port cannot drift from the panel port');
  legacy.settings.httpsPort = 9443;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.httpsPort, 8080, 'a leftover split HTTPS port is overwritten by the unified panel port');
  // The internal loopback port can never be 80, 443, the panel port or an inbound port.
  legacy.settings.internalPanelPort = 80;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, DEFAULT_INTERNAL_PANEL_PORT);
  legacy.settings.internalPanelPort = 443;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, DEFAULT_INTERNAL_PANEL_PORT);
  legacy.settings.internalPanelPort = 8080;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, 18080, 'internal port equal to the panel port falls back to the default');
  legacy.inbounds.push(normalizeInbound({ name: 'conflict', protocol: 'socks5', port: 18080 }));
  legacy.settings.internalPanelPort = 18080;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, 18081, 'internal port skips inbound ports');
  legacy.inbounds.pop();
  legacy.settings.panelPort = 18080;
  legacy.settings.internalPanelPort = 18080;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.panelPort, 18080);
  assert.equal(legacy.settings.httpsPort, 18080, 'httpsPort follows a unified panel port change');
  assert.equal(legacy.settings.internalPanelPort, 18081, 'internal port skips the panel port');
  legacy.settings.internalPanelPort = 18085;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, 18085, 'a valid internal loopback port is kept');
  legacy.settings.panelPort = 18085;
  ensureStateShape(legacy);
  assert.equal(legacy.settings.httpsPort, 18085);
  assert.equal(legacy.settings.internalPanelPort, 18080, 'internal port moves away when the panel takes its port');
  legacy.settings.panelPort = 8080;
  ensureStateShape(legacy);
  assert.deepEqual(legacy.settings.theme, THEME_DEFAULTS, 'legacy states get the default theme');
  legacy.settings.theme = { accent: 'neon', snow: 'gold', snowDensity: 'extreme', background: 42, radius: 'square', density: 'compact' };
  ensureStateShape(legacy);
  assert.deepEqual(legacy.settings.theme, {
    accent: 'blue', snow: 'gold', snowDensity: 'normal', background: 'midnight', radius: 'square', density: 'compact',
  }, 'corrupted theme fields are repaired field-by-field');
  const seen = Date.parse(legacy.sessions[0].lastSeenAt);
  assert.ok(seen >= before && seen <= Date.now(), 'legacy sessions get a fresh lastSeenAt for the sessions list');
  assert.equal(legacy.sessions[0].createdAt, '2020-01-01T00:00:00.000Z', 'createdAt is kept');

  for (const [raw, expected] of [['owner', 'admin'], ['Bad Name', 'admin'], ['ab', 'admin'], ['PanelBoss', 'panelboss'], ['my.ops-1', 'my.ops-1']]) {
    const s = createInitialState({ passwordHash: hashPassword('x'.repeat(10)), basePath: '/pg-x', panelPort: 8080 });
    s.owner.username = raw;
    ensureStateShape(s);
    assert.equal(s.owner.username, expected, String(raw));
  }
});

test('state: batch 22 migration unifies the public panel port and disables IP login under HTTPS', () => {
  // Live-like legacy split layout: Node on 18080, Caddy HTTPS on 9443, login both.
  const legacy = createInitialState({
    passwordHash: hashPassword('x'.repeat(10)),
    basePath: '/pg-live',
    panelPort: 18080,
    publicIp: '203.0.113.10',
    domain: 'panel.example.com',
    sslEnabled: true,
  });
  legacy.settings.sslApplied = true;
  legacy.settings.httpsPort = 9443;
  legacy.settings.loginMode = 'both';
  delete legacy.settings.internalPanelPort;
  legacy.inbounds.push(normalizeInbound({ name: 'socks', protocol: 'socks5', port: 2478 }));
  ensureStateShape(legacy);
  assert.equal(legacy.settings.internalPanelPort, 18080, 'the old Node port becomes the loopback internal port');
  assert.equal(legacy.settings.panelPort, 9443, 'the old HTTPS port becomes the unified public panel port');
  assert.equal(legacy.settings.httpsPort, 9443, 'the compatibility alias matches the unified port');
  assert.equal(legacy.settings.loginMode, 'domain', 'existing HTTPS installs switch to domain-only login');
  assert.equal(legacy.settings.sslEnabled, true);
  assert.equal(legacy.settings.sslApplied, true);
  // Running the migration again is idempotent.
  ensureStateShape(legacy);
  assert.deepEqual(
    [legacy.settings.panelPort, legacy.settings.httpsPort, legacy.settings.internalPanelPort, legacy.settings.loginMode],
    [9443, 9443, 18080, 'domain'],
  );

  // HTTP-only legacy layout keeps its public port, gets the default internal port and syncs httpsPort.
  const httpLegacy = createInitialState({
    passwordHash: hashPassword('x'.repeat(10)),
    basePath: '/pg-http',
    panelPort: 8080,
    domain: 'panel.example.com',
    sslEnabled: false,
  });
  delete httpLegacy.settings.internalPanelPort;
  httpLegacy.settings.httpsPort = 9443;
  httpLegacy.settings.loginMode = 'both';
  ensureStateShape(httpLegacy);
  assert.equal(httpLegacy.settings.panelPort, 8080);
  assert.equal(httpLegacy.settings.httpsPort, 8080);
  assert.equal(httpLegacy.settings.internalPanelPort, DEFAULT_INTERNAL_PANEL_PORT);
  assert.equal(httpLegacy.settings.loginMode, 'both');

  // Legacy HTTPS with an unusable old Node port (80) is not promoted; HTTPS still forces domain-only login.
  const badLegacy = createInitialState({
    passwordHash: hashPassword('x'.repeat(10)),
    basePath: '/pg-bad',
    panelPort: 80,
    domain: 'panel.example.com',
    sslEnabled: true,
  });
  badLegacy.settings.httpsPort = 9443;
  badLegacy.settings.loginMode = 'both';
  delete badLegacy.settings.internalPanelPort;
  ensureStateShape(badLegacy);
  assert.equal(badLegacy.settings.panelPort, 80);
  assert.equal(badLegacy.settings.httpsPort, 80);
  assert.equal(badLegacy.settings.internalPanelPort, DEFAULT_INTERNAL_PANEL_PORT);
  assert.equal(badLegacy.settings.loginMode, 'domain');

  // Any stored login mode is overridden to domain-only while automatic HTTPS is enabled.
  const forced = createInitialState({
    passwordHash: hashPassword('x'.repeat(10)),
    basePath: '/pg-forced',
    panelPort: 9443,
    publicIp: '203.0.113.10',
    domain: 'panel.example.com',
    sslEnabled: true,
  });
  forced.settings.loginMode = 'ip';
  ensureStateShape(forced);
  assert.equal(forced.settings.loginMode, 'domain');
});

test('auth: password hashing and validation', () => {
  const hash = hashPassword('CorrectHorse1');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(verifyPassword('CorrectHorse1', hash), true);
  assert.equal(verifyPassword('WrongHorse1', hash), false);
  assert.equal(verifyPassword('anything', 'garbage'), false);
  assert.equal(verifyPassword('CorrectHorse1', null), false);
  assert.notEqual(hashPassword('CorrectHorse1'), hash, 'each hash uses a fresh salt');
  assert.match(validatePassword('short'), /حداقل ۸/);
  assert.equal(validatePassword('LongEnough1'), null);
  assert.match(validatePassword('x'.repeat(300)), /طولانی/);
  assert.match(validatePassword(null), /حداقل ۸/);
});

test('auth: limiter blocks after repeated failures and recovers after block time', async () => {
  const limiter = new LoginLimiter({ windowMs: 40, maxFailures: 3, blockMs: 60 });
  assert.equal(limiter.check('1.2.3.4').allowed, true);
  limiter.recordFailure('1.2.3.4');
  limiter.recordFailure('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4').allowed, true);
  limiter.recordFailure('1.2.3.4');
  const blocked = limiter.check('1.2.3.4');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(limiter.check('5.6.7.8').allowed, true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(limiter.check('1.2.3.4').allowed, true);
  limiter.reset('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4').allowed, true);
});

test('auth: role permissions and usernames', () => {
  assert.equal(can('owner', 'anything.at.all'), true);
  for (const permission of ['dashboard', 'inbounds.read', 'inbounds.write', 'share.read', 'backups.read', 'backups.manage', 'users.read', 'users.manage', 'telegram.read', 'telegram.manage', 'settings.read', 'settings.write', 'audit.read']) {
    assert.equal(can('admin', permission), true, `admin has ${permission}`);
  }
  // Operator and viewer roles are removed: unknown roles carry no permissions.
  assert.deepEqual(SUBUSER_ROLES, ['admin']);
  assert.deepEqual(ROLE_LABELS, { owner: 'مدیر اصلی', admin: 'مدیر' });
  for (const legacyRole of ['operator', 'viewer']) {
    assert.equal(can(legacyRole, 'dashboard'), false);
    assert.equal(can(legacyRole, 'inbounds.read'), false);
    assert.equal(can(legacyRole, 'inbounds.write'), false);
    assert.equal(can(legacyRole, 'settings.read'), false);
  }

  const state = createInitialState({ passwordHash: hashPassword('x'.repeat(10)), basePath: '/pg-x', panelPort: 8080 });
  assert.throws(() => createSubuser(state, { username: 'admin', password: 'password1', role: 'admin' }), /رزرو/);
  assert.throws(() => createSubuser(state, { username: 'owner', password: 'password1', role: 'admin' }), /رزرو/);
  assert.throws(() => createSubuser(state, { username: 'ab', password: 'password1', role: 'admin' }), /نام کاربری/);
  assert.throws(() => createSubuser(state, { username: 'bob', password: 'short', role: 'admin' }), /حداقل ۸/);
  assert.throws(() => createSubuser(state, { username: 'bob', password: 'password1', role: 'root' }), /تنها نقش مدیر/);
  for (const legacyRole of ['operator', 'viewer']) {
    assert.throws(
      () => createSubuser(state, { username: `legacy_${legacyRole}`, password: 'password1', role: legacyRole }),
      /تنها نقش مدیر \(admin\) پشتیبانی می‌شود/,
      `${legacyRole} is rejected`,
    );
  }
  assert.equal(state.users.length, 0, 'rejected roles never create accounts');
  const bob = createSubuser(state, { username: 'Bob', password: 'password1' });
  assert.equal(bob.username, 'bob');
  assert.equal(bob.role, 'admin', 'role defaults to admin');
  assert.equal(state.users.length, 1);
  assert.throws(() => createSubuser(state, { username: 'bob', password: 'password1', role: 'viewer' }), /قبلاً/);

  // Customizable owner username: default admin, reserved sub-admin names and validation.
  assert.equal(ownerUsername(state), 'admin');
  assert.equal(ownerPrincipal(state).username, 'admin');
  assert.equal(validateOwnerUsernameInput(state, '  PanelBoss ').username, 'panelboss');
  assert.equal(validateOwnerUsernameInput(state, 'PanelBoss').error, null);
  assert.match(validateOwnerUsernameInput(state, 'owner').error, /رزرو/);
  assert.equal(validateOwnerUsernameInput(state, 'admin').error, null, 'the owner may use the default admin name');
  assert.match(validateOwnerUsernameInput(state, 'bob').error, /مدیر فرعی/);
  assert.match(validateOwnerUsernameInput(state, 'ab').error, /نام کاربری/);
  assert.match(validateOwnerUsernameInput(state, 'bad name').error, /نام کاربری/);
  state.owner.username = 'PanelBoss';
  assert.equal(ownerUsername(state), 'panelboss');
  assert.equal(ownerPrincipal(state).username, 'panelboss');
  assert.throws(() => createSubuser(state, { username: 'panelboss', password: 'password1', role: 'admin' }), /رزرو/);
  assert.throws(() => createSubuser(state, { username: 'admin', password: 'password1', role: 'admin' }), /رزرو/, 'admin stays reserved after the rename');
  assert.equal(can('admin', 'settings.read'), true);
  assert.equal(can('admin', 'settings.write'), true);
});

test('ssl: access validation, unified panel port and login URL builder', () => {
  // HTTPS always forces domain-only login and ignores any legacy httpsPort field.
  assert.deepEqual(normalizeAccessInput({ domain: 'Panel.Example.com', publicIp: '203.0.113.7', sslEnabled: true }), {
    domain: 'panel.example.com',
    publicIp: '203.0.113.7',
    sslEnabled: true,
    loginMode: 'domain',
  });
  assert.deepEqual(
    normalizeAccessInput({ domain: 'panel.example.com', publicIp: '', sslEnabled: true, httpsPort: '9443', loginMode: 'both' }, { panelPort: 8080 }),
    { domain: 'panel.example.com', publicIp: '', sslEnabled: true, loginMode: 'domain' },
    'a legacy httpsPort is ignored and login mode is forced to domain under HTTPS',
  );
  assert.deepEqual(
    normalizeAccessInput({ domain: 'panel.example.com', publicIp: '203.0.113.7', sslEnabled: false, loginMode: 'both' }),
    { domain: 'panel.example.com', publicIp: '203.0.113.7', sslEnabled: false, loginMode: 'both' },
  );
  assert.equal(normalizeAccessInput({ domain: '', publicIp: '203.0.113.7', sslEnabled: false, loginMode: 'ip' }).loginMode, 'ip');
  assert.equal(normalizeAccessInput({ domain: 'panel.example.com', publicIp: '', sslEnabled: false, loginMode: 'domain' }).loginMode, 'domain');
  assert.equal(normalizeAccessInput({ domain: '', publicIp: '203.0.113.7', sslEnabled: false }).loginMode, 'both');

  assert.throws(() => normalizeAccessInput({ domain: '', sslEnabled: true }), /دامنه/);
  assert.throws(() => normalizeAccessInput({ domain: 'bad domain', sslEnabled: false }), /دامنه/);
  assert.throws(() => normalizeAccessInput({ publicIp: '999.1.1.1' }), /آی‌پی/);
  assert.throws(() => normalizeAccessInput({ loginMode: 'magic' }), (err) => err.code === 'invalid_login_mode');
  assert.throws(
    () => normalizeAccessInput({ domain: '', sslEnabled: false, loginMode: 'domain' }),
    (err) => err.code === 'login_mode_unavailable' && /دامنه/.test(err.message),
  );
  assert.throws(
    () => normalizeAccessInput({ publicIp: '', sslEnabled: false, loginMode: 'ip' }),
    (err) => err.code === 'login_mode_unavailable' && /آی‌پی/.test(err.message),
  );

  // sslActive / effectiveLoginMode helpers.
  assert.equal(sslActive({ domain: 'panel.example.com', sslEnabled: true }), true);
  assert.equal(sslActive({ domain: '', sslEnabled: true }), false);
  assert.equal(sslActive({ domain: 'panel.example.com', sslEnabled: false }), false);
  assert.equal(sslActive(null), false);
  assert.equal(effectiveLoginMode({ domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true, loginMode: 'both' }), 'domain');
  assert.equal(effectiveLoginMode({ domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true, loginMode: 'ip' }), 'domain');
  assert.equal(effectiveLoginMode({ domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'both' }), 'both');
  assert.equal(effectiveLoginMode({ domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'ip' }), 'ip');
  assert.equal(effectiveLoginMode({ domain: '', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'domain' }), 'both');
  assert.equal(effectiveLoginMode({ domain: 'panel.example.com', publicIp: '', sslEnabled: false, loginMode: 'ip' }), 'both');

  // Automatic HTTPS: only the domain link, on the unified public panel port.
  const withSsl = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true, loginMode: 'both' });
  assert.deepEqual(withSsl.map((u) => u.url), ['https://panel.example.com:8080/pg-abc/']);
  assert.deepEqual(withSsl.map((u) => u.type), ['domain']);
  const legacyHttpsPort = buildLoginUrls({ basePath: '/pg-abc', panelPort: 9443, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true, loginMode: 'ip', httpsPort: 443 });
  assert.deepEqual(legacyHttpsPort.map((u) => u.url), ['https://panel.example.com:9443/pg-abc/'], 'a stale httpsPort field never creates a second port');
  const ssl443 = buildLoginUrls({ basePath: '/pg-abc', panelPort: 443, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true });
  assert.deepEqual(ssl443.map((u) => u.url), ['https://panel.example.com/pg-abc/']);
  assert.equal(effectiveLoginMode({ basePath: '/pg-abc', panelPort: 443, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: true, loginMode: 'ip' }), 'domain');

  // No HTTPS: domain and IP share the same unified panel port.
  const noSsl = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'both' });
  assert.deepEqual(noSsl.map((u) => u.url), ['http://panel.example.com:8080/pg-abc/', 'http://203.0.113.10:8080/pg-abc/']);
  const domainOnly = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'domain' });
  assert.deepEqual(domainOnly.map((u) => u.url), ['http://panel.example.com:8080/pg-abc/']);
  const ipOnly = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false, loginMode: 'ip' });
  assert.deepEqual(ipOnly.map((u) => u.url), ['http://203.0.113.10:8080/pg-abc/']);
  const noIpDomain = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: 'panel.example.com', publicIp: '', sslEnabled: false });
  assert.deepEqual(noIpDomain.map((u) => u.url), ['http://panel.example.com:8080/pg-abc/']);

  const port80 = buildLoginUrls({ basePath: '/pg-abc', panelPort: 80, domain: 'panel.example.com', publicIp: '203.0.113.10', sslEnabled: false });
  assert.equal(port80[0].url, 'http://panel.example.com/pg-abc/');
  const ipv6 = buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: '', publicIp: '2001:db8::1', sslEnabled: false });
  assert.equal(ipv6[0].url, 'http://[2001:db8::1]:8080/pg-abc/');
  assert.deepEqual(buildLoginUrls({ basePath: '/pg-abc', panelPort: 8080, domain: '', publicIp: '', sslEnabled: false }), []);
});

test('net: sanity — IPv6 loopback is available for proxy tests', async (t) => {
  const server = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '::1', resolve);
    });
    server.close();
  } catch {
    t.skip('IPv6 loopback unavailable on this machine');
  }
});

test('inbounds: volume, expiry and concurrency limit helpers', () => {
  const GIB = 1024 ** 3;

  // Traffic quota in bytes (0 / empty = unlimited).
  assert.equal(normalizeDataLimitBytes(undefined), 0);
  assert.equal(normalizeDataLimitBytes(null), 0);
  assert.equal(normalizeDataLimitBytes(''), 0);
  assert.equal(normalizeDataLimitBytes(0), 0);
  assert.equal(normalizeDataLimitBytes(1024), 1024);
  assert.equal(normalizeDataLimitBytes('2048'), 2048);
  assert.equal(normalizeDataLimitBytes(MAX_DATA_LIMIT_BYTES), MAX_DATA_LIMIT_BYTES);
  for (const bad of [-1, 1.5, 'abc', MAX_DATA_LIMIT_BYTES + 1, true]) {
    assert.throws(() => normalizeDataLimitBytes(bad), (err) => err.code === 'invalid_data_limit', String(bad));
  }

  // Traffic quota in GiB (the panel unit).
  assert.equal(normalizeDataLimitGb(undefined), 0);
  assert.equal(normalizeDataLimitGb(''), 0);
  assert.equal(normalizeDataLimitGb('   '), 0);
  assert.equal(normalizeDataLimitGb(0), 0);
  assert.equal(normalizeDataLimitGb(1), GIB);
  assert.equal(normalizeDataLimitGb('2.5'), Math.round(2.5 * GIB));
  assert.equal(normalizeDataLimitGb(0.1), Math.round(0.1 * GIB));
  assert.equal(normalizeDataLimitGb(0.0000000001), 1, 'tiny positive quotas round up to at least one byte');
  for (const bad of [-1, 'abc', true, Number.MAX_VALUE]) {
    assert.throws(() => normalizeDataLimitGb(bad), (err) => err.code === 'invalid_data_limit', String(bad));
  }

  // Expiry timestamp (stored as ISO-8601 UTC; null clears it).
  assert.equal(normalizeExpiresAt(undefined), null);
  assert.equal(normalizeExpiresAt(''), null);
  assert.equal(normalizeExpiresAt(null), null);
  assert.equal(normalizeExpiresAt('2030-01-02T03:04:05Z'), '2030-01-02T03:04:05.000Z');
  assert.equal(normalizeExpiresAt('2030-01-02T03:04:05+03:30'), '2030-01-01T23:34:05.000Z');
  assert.equal(normalizeExpiresAt(Date.UTC(2031, 4, 6, 7, 8, 9)), '2031-05-06T07:08:09.000Z');
  for (const bad of ['not-a-date', '1999-12-31T23:59:59Z', '2201-01-01T00:00:00Z', true, {}]) {
    assert.throws(() => normalizeExpiresAt(bad), (err) => err.code === 'invalid_expires_at', String(bad));
  }

  // Max concurrent unique client IPs per proxy user.
  assert.equal(normalizeMaxUserDevices(undefined), 0);
  assert.equal(normalizeMaxUserDevices(null), 0);
  assert.equal(normalizeMaxUserDevices(''), 0);
  assert.equal(normalizeMaxUserDevices(0), 0);
  assert.equal(normalizeMaxUserDevices('3'), 3);
  assert.equal(normalizeMaxUserDevices(MAX_USER_DEVICES), MAX_USER_DEVICES);
  for (const bad of [-1, 1.5, MAX_USER_DEVICES + 1, 'abc', true]) {
    assert.throws(() => normalizeMaxUserDevices(bad), (err) => err.code === 'invalid_max_users', String(bad));
  }

  // Per-inbound cap on the number of proxy users.
  assert.equal(DEFAULT_MAX_PROXY_USERS, 200);
  assert.equal(MAX_PROXY_USERS, DEFAULT_MAX_PROXY_USERS);
  assert.equal(MAX_INBOUND_PROXY_USERS, 10000);
  assert.equal(validateMaxProxyUsers(undefined), DEFAULT_MAX_PROXY_USERS);
  assert.equal(validateMaxProxyUsers(null), DEFAULT_MAX_PROXY_USERS);
  assert.equal(validateMaxProxyUsers(''), DEFAULT_MAX_PROXY_USERS);
  assert.equal(validateMaxProxyUsers('5'), 5);
  assert.equal(validateMaxProxyUsers(1), 1);
  assert.equal(validateMaxProxyUsers(MAX_INBOUND_PROXY_USERS), MAX_INBOUND_PROXY_USERS);
  for (const bad of [0, -1, 1.5, MAX_INBOUND_PROXY_USERS + 1, 'abc']) {
    assert.throws(() => validateMaxProxyUsers(bad), (err) => err.code === 'invalid_max_proxy_users', String(bad));
  }
  assert.equal(validateMaxProxyUsers(undefined, { fallback: 7 }), 7);
  assert.equal(validateMaxProxyUsers('', { fallback: 7 }), 7, 'an empty value keeps the existing cap');

  // Block reasons (expiry takes precedence over quota).
  const now = Date.parse('2030-06-01T12:00:00Z');
  assert.equal(proxyUserBlockReason({}, now), '');
  assert.equal(proxyUserBlockReason({ dataLimitBytes: 0, usedBytes: 10 ** 12 }, now), '', 'zero quota means unlimited');
  assert.equal(proxyUserBlockReason({ dataLimitBytes: 1000, usedBytes: 999 }, now), '');
  assert.equal(proxyUserBlockReason({ dataLimitBytes: 1000, usedBytes: 1000 }, now), 'quota');
  assert.equal(proxyUserBlockReason({ dataLimitBytes: 1000, usedBytes: 4000 }, now), 'quota');
  assert.equal(proxyUserBlockReason({ expiresAt: '2030-06-01T12:00:01Z' }, now), '', 'not expired yet');
  assert.equal(proxyUserBlockReason({ expiresAt: '2030-06-01T12:00:00Z' }, now), 'expired', 'expiry is inclusive at the boundary');
  assert.equal(
    proxyUserBlockReason({ expiresAt: '2030-06-01T11:59:59Z', dataLimitBytes: 10, usedBytes: 10 }, now),
    'expired',
    'expiry wins over quota',
  );
  assert.equal(proxyUserBlockReason({ expiresAt: 'not-a-date' }, now), '', 'unparseable stored expiry never blocks');
});

test('inbounds: proxy-user volume, expiry and concurrency limits plus per-inbound cap', () => {
  const GIB = 1024 ** 3;
  const settings = { domain: 'panel.example.com', publicIp: '203.0.113.10' };
  const admin = { role: 'admin' };
  const inbound = normalizeInbound({ name: 'Limited', protocol: 'socks5', port: 1080, maxProxyUsers: 2 });
  assert.equal(inbound.maxProxyUsers, 2);

  // Invalid limit input on create never stores a partial user.
  assert.throws(() => createProxyUser(inbound, { dataLimitGB: -5 }), (err) => err.code === 'invalid_data_limit');
  assert.throws(() => createProxyUser(inbound, { dataLimitBytes: 1.5 }), (err) => err.code === 'invalid_data_limit');
  assert.throws(() => createProxyUser(inbound, { expiresAt: 'soon' }), (err) => err.code === 'invalid_expires_at');
  assert.throws(() => createProxyUser(inbound, { maxUsers: 1001 }), (err) => err.code === 'invalid_max_users');
  assert.equal(inbound.users.length, 0);

  // Create with limits (GiB + ISO expiry + unique-IP count).
  const a = createProxyUser(inbound, {
    username: 'alice', password: 'alice-pass-1', dataLimitGB: 2, expiresAt: '2030-01-02T03:04:05Z', maxUsers: 3,
  });
  assert.equal(a.dataLimitBytes, 2 * GIB);
  assert.equal(a.usedBytes, 0);
  assert.equal(a.expiresAt, '2030-01-02T03:04:05.000Z');
  assert.equal(a.maxUsers, 3);
  const b = createProxyUser(inbound, { username: 'bob', password: 'bob-pass-2' });
  assert.deepEqual([b.dataLimitBytes, b.usedBytes, b.expiresAt, b.maxUsers], [0, 0, null, 0], 'limits default to unlimited');

  // Per-inbound cap: a third user is rejected.
  assert.throws(
    () => createProxyUser(inbound, { username: 'carol', password: 'carol-pass-3' }),
    (err) => err.code === 'proxy_user_limit',
  );
  assert.equal(inbound.users.length, 2);

  // Update: partial updates keep the other limits; failed updates change nothing.
  const changed = updateProxyUser(inbound, b.id, { dataLimitBytes: 5000, maxUsers: 1 });
  assert.deepEqual([changed.dataLimitBytes, changed.usedBytes, changed.expiresAt, changed.maxUsers], [5000, 0, null, 1]);
  const kept = updateProxyUser(inbound, a.id, { name: 'Alice' });
  assert.deepEqual([kept.dataLimitBytes, kept.expiresAt, kept.maxUsers], [2 * GIB, '2030-01-02T03:04:05.000Z', 3]);
  assert.throws(() => updateProxyUser(inbound, a.id, { dataLimitGB: 'many' }), (err) => err.code === 'invalid_data_limit');
  assert.throws(() => updateProxyUser(inbound, a.id, { expiresAt: 'tomorrow-ish' }), (err) => err.code === 'invalid_expires_at');
  assert.throws(() => updateProxyUser(inbound, a.id, { maxUsers: -2 }), (err) => err.code === 'invalid_max_users');
  assert.deepEqual(
    (({ dataLimitBytes, expiresAt, maxUsers }) => [dataLimitBytes, expiresAt, maxUsers])(inbound.users.find((u) => u.id === a.id)),
    [2 * GIB, '2030-01-02T03:04:05.000Z', 3],
    'a failed update leaves the user untouched',
  );

  // Serialization: limits + remaining + blocked state.
  inbound.users.find((u) => u.id === b.id).usedBytes = 5000;
  const beforeExpiry = Date.parse('2030-01-01T00:00:00Z');
  const bView = serializeProxyUser(inbound, inbound.users.find((u) => u.id === b.id), { full: false, settings, nowMs: beforeExpiry });
  assert.equal(bView.blocked, true);
  assert.equal(bView.blockReason, 'quota');
  assert.equal(bView.remainingBytes, 0);
  assert.equal(bView.usedBytes, 5000);
  assert.equal(bView.password, undefined, 'non-full view never exposes credentials');
  const aView = serializeProxyUser(inbound, inbound.users.find((u) => u.id === a.id), { full: true, settings, nowMs: beforeExpiry });
  assert.equal(aView.blocked, false);
  assert.equal(aView.blockReason, '');
  assert.equal(aView.remainingBytes, 2 * GIB);
  assert.equal(aView.maxUsers, 3);
  assert.equal(aView.username, 'alice');
  assert.equal(aView.password, 'alice-pass-1');
  const atExpiry = serializeProxyUser(inbound, inbound.users.find((u) => u.id === a.id), {
    full: false, settings, nowMs: Date.parse('2030-01-02T03:04:05Z'),
  });
  assert.equal(atExpiry.blocked, true);
  assert.equal(atExpiry.blockReason, 'expired');
  const unlimited = serializeProxyUser(inbound, { ...b, dataLimitBytes: 0, usedBytes: 12345 }, { full: false, settings, nowMs: beforeExpiry });
  assert.equal(unlimited.remainingBytes, null);
  assert.equal(unlimited.blocked, false);

  // Counts include blocked users; the inbound view exposes the cap and counts.
  assert.deepEqual(proxyUserCounts(inbound), { total: 2, enabled: 2, blocked: 1 });
  const view = serializeInbound(inbound, {
    principal: admin, settings, runtime: { status: 'running', logs: [], stats: null }, nowMs: beforeExpiry,
  });
  assert.equal(view.maxProxyUsers, 2);
  assert.deepEqual(view.userCounts, { total: 2, enabled: 2, blocked: 1 });
  assert.equal(view.users.find((u) => u.id === b.id).blockReason, 'quota');

  // Resetting usage clears usedBytes and unblocks a quota-blocked user.
  const reset = resetProxyUserUsage(inbound, b.id);
  assert.equal(reset.usedBytes, 0);
  assert.equal(proxyUserBlockReason(reset, beforeExpiry), '');
  assert.deepEqual(proxyUserCounts(inbound), { total: 2, enabled: 2, blocked: 0 });
  assert.throws(() => resetProxyUserUsage(inbound, 'pru_missing'), /پیدا نشد/);
  // Resetting usage never revives an expired user.
  inbound.users.find((u) => u.id === a.id).usedBytes = 99;
  resetProxyUserUsage(inbound, a.id);
  assert.equal(proxyUserBlockReason(inbound.users.find((u) => u.id === a.id), Date.parse('2031-01-01T00:00:00Z')), 'expired');

  // Editing the inbound cap cannot go below the current user count.
  assert.throws(
    () => normalizeInbound({ maxProxyUsers: 1 }, { existing: inbound }),
    (err) => err.code === 'max_proxy_users_too_low',
  );
  assert.throws(
    () => normalizeInbound({ maxProxyUsers: 0 }, { existing: inbound }),
    (err) => err.code === 'invalid_max_proxy_users',
  );
  assert.equal(normalizeInbound({ maxProxyUsers: 2 }, { existing: inbound }).maxProxyUsers, 2);
  assert.equal(normalizeInbound({ name: 'Renamed' }, { existing: inbound }).maxProxyUsers, 2, 'other edits keep the cap');
  const raised = normalizeInbound({ maxProxyUsers: 10 }, { existing: inbound });
  assert.equal(raised.maxProxyUsers, 10);
  createProxyUser(raised, { username: 'carol', password: 'carol-pass-3' });
  assert.equal(raised.users.length, 3);
  assert.throws(
    () => normalizeInbound({ maxProxyUsers: 2 }, { existing: raised }),
    (err) => err.code === 'max_proxy_users_too_low',
  );
});

test('inbounds: migration defaults for limits and Telemt usage counters', () => {
  const GIB = 1024 ** 3;
  const legacy = migrateInbound({
    id: 'inb_lim1', name: 'Legacy', protocol: 'socks5', enabled: true, listenHost: '0.0.0.0', port: 1080,
    publicHost: '', mode: 'direct', upstream: null, socks5: { auth: true }, mtproto: null,
    users: [
      { id: 'pru_a', name: 'A', enabled: true, username: 'alice', password: 'alice-pass-1' },
      {
        id: 'pru_b', name: 'B', enabled: true, username: 'bob', password: 'bob-pass-2',
        dataLimitBytes: 10 * GIB, usedBytes: 123, expiresAt: '2030-05-06T07:08:09Z', maxUsers: 4,
      },
      {
        id: 'pru_c', name: 'C', enabled: true, username: 'carol', password: 'carol-pass-3',
        dataLimitBytes: -1, usedBytes: -5, expiresAt: 'garbage', maxUsers: 99999,
      },
    ],
    createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-02T00:00:00.000Z',
  });
  assert.equal(legacy.maxProxyUsers, DEFAULT_MAX_PROXY_USERS);
  const [a, b, c] = legacy.users;
  assert.deepEqual([a.dataLimitBytes, a.usedBytes, a.expiresAt, a.maxUsers], [0, 0, null, 0]);
  assert.deepEqual([b.dataLimitBytes, b.usedBytes, b.expiresAt, b.maxUsers], [10 * GIB, 123, '2030-05-06T07:08:09.000Z', 4]);
  assert.deepEqual([c.dataLimitBytes, c.usedBytes, c.expiresAt, c.maxUsers], [0, 0, null, 0], 'invalid stored limits are sanitized');

  // A hand-edited / garbage cap falls back to the default; a valid one is kept as-is.
  assert.equal(migrateInbound({ ...legacy, maxProxyUsers: 'x' }).maxProxyUsers, DEFAULT_MAX_PROXY_USERS);
  assert.equal(migrateInbound({ ...legacy, maxProxyUsers: 50000 }).maxProxyUsers, DEFAULT_MAX_PROXY_USERS);
  assert.equal(migrateInbound({ ...legacy, maxProxyUsers: 7 }).maxProxyUsers, 7);
  assert.equal(migrateInbound({ ...legacy, maxProxyUsers: 1 }).maxProxyUsers, 1, 'migration never drops existing users');

  // MTProto: displayed usage comes from Telemt's limit file when present.
  const mt = normalizeInbound({ name: 'MT', protocol: 'mtproto', port: 4443 });
  createProxyUser(mt, { username: 'mtuser', secret: 'a'.repeat(32), dataLimitBytes: 1000, maxUsers: 2 });
  const user = mt.users[0];
  assert.equal(user.usedBytes, 0, 'usedBytes is not client-writable on create');
  user.usedBytes = 50; // as if persisted by an earlier run
  const nowMs = Date.parse('2029-01-01T00:00:00Z');
  const stored = serializeProxyUser(mt, user, { full: false, nowMs });
  assert.equal(stored.usedBytes, 50);
  assert.equal(stored.remainingBytes, 950);
  assert.equal(stored.blocked, false);
  const reported = serializeProxyUser(mt, user, { full: false, mtprotoUsage: { mtuser: { used_bytes: 1200 } }, nowMs });
  assert.equal(reported.usedBytes, 1200, 'Telemt counter overrides the stored value');
  assert.equal(reported.remainingBytes, 0);
  assert.equal(reported.blocked, true);
  assert.equal(reported.blockReason, 'quota');
  // Other users' entries or malformed entries leave the stored usage untouched.
  assert.equal(serializeProxyUser(mt, user, { full: false, mtprotoUsage: { someone_else: { used_bytes: 9999 } }, nowMs }).usedBytes, 50);
  assert.equal(serializeProxyUser(mt, user, { full: false, mtprotoUsage: { mtuser: 'bad' }, nowMs }).usedBytes, 50);
  // SOCKS5 ignores any MTProto usage map.
  const socks = normalizeInbound({ name: 'S', protocol: 'socks5', port: 1080 });
  const su = createProxyUser(socks, { username: 'alice', password: 'alice-pass-1', dataLimitBytes: 1000 });
  su.usedBytes = 10;
  assert.equal(serializeProxyUser(socks, su, { full: false, mtprotoUsage: { alice: { used_bytes: 999 } }, nowMs }).usedBytes, 10);
});

test('mtproto: Telemt config emits per-user quota, expiry and unique-IP tables', () => {
  const GIB = 1024 ** 3;
  const inbound = normalizeInbound({ name: 'MT Limits', protocol: 'mtproto', port: 4443, mode: 'direct' });
  createProxyUser(inbound, {
    username: 'all_limits', secret: 'a'.repeat(32), dataLimitBytes: 5 * GIB, expiresAt: '2030-01-02T03:04:05Z', maxUsers: 2,
  });
  createProxyUser(inbound, { username: 'quota_only', secret: 'b'.repeat(32), dataLimitBytes: 1000 });
  createProxyUser(inbound, { username: 'ip_only', secret: 'c'.repeat(32), maxUsers: 3 });
  createProxyUser(inbound, { username: 'unlimited', secret: 'd'.repeat(32) });
  createProxyUser(inbound, {
    username: 'disabled_limited', secret: 'e'.repeat(32), enabled: false, dataLimitBytes: 10, maxUsers: 1, expiresAt: '2030-01-01T00:00:00Z',
  });
  const toml = buildTelemtConfig(inbound);

  // Durable quota state lives next to telemt.toml in the engine working directory.
  assert.match(toml, /\[general\]\nuse_middle_proxy = true\nlog_level = "normal"\nquota_state_path = "telemt\.limit\.json"\n/);
  assert.match(toml, /\[access\.user_expirations\]\n"all_limits" = "2030-01-02T03:04:05\.000Z"\n\n/);
  assert.match(toml, new RegExp(`\\[access\\.user_data_quota\\]\\n"all_limits" = ${5 * GIB}\\n"quota_only" = 1000\\n\\n`));
  assert.match(toml, /\[access\.user_max_unique_ips\]\n"all_limits" = 2\n"ip_only" = 3\n$/);

  // Users without the matching limit (and disabled users) are absent from the limit tables.
  const quotasBlock = toml.split('[access.user_data_quota]')[1].split('\n\n')[0];
  assert.doesNotMatch(quotasBlock, /ip_only|unlimited|disabled_limited/);
  const ipsBlock = toml.split('[access.user_max_unique_ips]')[1].split('\n\n')[0];
  assert.doesNotMatch(ipsBlock, /quota_only|unlimited|disabled_limited/);
  const expBlock = toml.split('[access.user_expirations]')[1].split('\n\n')[0];
  assert.doesNotMatch(expBlock, /quota_only|ip_only|unlimited|disabled_limited/);
  assert.doesNotMatch(toml, /disabled_limited/);
  // Telemt requires every limit-table key to be a real user in [access.users].
  assert.match(toml, /\[access\.users\]\n"all_limits" = "a{32}"\n"quota_only" = "b{32}"\n"ip_only" = "c{32}"\n"unlimited" = "d{32}"\n\n/);
  assert.equal((toml.match(/"quota_only"/g) || []).length, 2, 'appears in [access.users] and the quota table only');

  // Without any limits, no limit tables are emitted at all (quota_state_path is always present).
  const plain = normalizeInbound({ name: 'MT Plain', protocol: 'mtproto', port: 4444, mode: 'direct' });
  createProxyUser(plain, { username: 'plain_user', secret: 'f'.repeat(32) });
  const plainToml = buildTelemtConfig(plain);
  assert.match(plainToml, /quota_state_path = "telemt\.limit\.json"/);
  assert.doesNotMatch(plainToml, /\[access\.user_(expirations|data_quota|max_unique_ips)\]/);
});

test('i18n: bilingual translator covers Persian UI text, placeholders and language switching', () => {
  const i18n = require('../src/static/i18n.js');

  assert.equal(i18n.TITLE_FA, 'ProxyGate — پنل مدیریت پروکسی');
  assert.equal(i18n.TITLE_EN, 'ProxyGate — Proxy Management Panel');
  assert.equal(i18n.STORAGE_KEY, 'proxygate.lang');
  assert.ok(Object.keys(i18n.dictionary).length > 650, 'exact dictionary is populated');
  assert.ok(i18n.patterns.length > 100, 'placeholder patterns are populated');

  // Persian is the default; translate() itself is pure and always maps fa -> en.
  assert.equal(i18n.getLang(), 'fa');
  assert.equal(i18n.isEn(), false);
  assert.equal(i18n.translate('داشبورد'), 'Dashboard');

  assert.equal(i18n.setLang('en'), true);
  assert.equal(i18n.getLang(), 'en');
  assert.equal(i18n.isEn(), true);
  assert.equal(i18n.setLang('en'), false, 'switching to the active language is a no-op');

  // Exact dictionary entries: navigation, login (username + owner hint) and the users tab.
  const exact = {
    'داشبورد': 'Dashboard',
    'اینباندها': 'Inbounds',
    'کاربران': 'Users',
    'مدیران': 'Admins',
    'ورود به پنل مدیریت': 'Sign in to the admin panel',
    'نام کاربری': 'Username',
    'رمز عبور': 'Password',
    'نام کاربری را وارد کنید.': 'Enter the username.',
    'دامنه با HTTPS خودکار': 'Domain with automatic HTTPS',
    'دامنه (بدون SSL)': 'Domain (no SSL)',
    'تغییر پورت یا مسیر پنل': 'Panel port or path changed',
    'پورت پنل': 'Panel port',
    'ساخت مسیر رندوم': 'Generate random path',
    'ذخیرهٔ پورت و مسیر پنل': 'Save panel port and path',
    '۳ تا ۳۲ کاراکتر شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط. برای ورود باید همین نام کاربری را در کادر نام کاربری وارد کنید.': '3 to 32 characters: lowercase English letters, digits, dot, hyphen and underscore. To sign in, enter this same username in the username field.',
    'تنظیمات': 'Settings',
    'تنظیمات پنل': 'Panel settings',
    'تنظیمات پنل ذخیره شد.': 'Panel settings saved.',
    'امنیت نشست و ورود': 'Session and sign-in security',
    'امنیت نشست و ورود، و حساب مدیر اصلی': 'Session and sign-in security, and owner account',
    'مدت اعتبار نشست، محدودیت تلاش‌های ورود و اطلاعات ورود مدیر اصلی.': 'Session lifetime, sign-in attempt limits and owner sign-in details.',
    'مدت اعتبار نشست و محدودیت تلاش‌های ورود': 'Session lifetime and sign-in attempt limits',
    'ساخت رمز رندوم': 'Generate random password',
    'مصرف منابع سرور': 'Server resource usage',
    'مصرف لحظه‌ای پردازنده، حافظه و دیسک': 'Live processor, memory and disk usage',
    'پردازنده (CPU)': 'Processor (CPU)',
    'حافظه (RAM)': 'Memory (RAM)',
    'دیسک': 'Disk',
    'آمار': 'Stats',
    'آمار مصرف ترافیک': 'Traffic usage stats',
    'مصرف ترافیک روزانه و هفتگی اینباندها': 'Daily and weekly traffic usage of inbounds',
    'امروز': 'Today',
    '۷ روز اخیر': 'Last 7 days',
    '۳۰ روز اخیر': 'Last 30 days',
    'کل دوره': 'All time',
    'مصرف روزانه': 'Daily usage',
    'مصرف هفتگی': 'Weekly usage',
    'آپلینک': 'Upload',
    'دانلینک': 'Download',
    'نمودار مصرف ترافیک': 'Traffic usage chart',
    'ثبت آمار از': 'Tracking since',
    'هنوز آماری ثبت نشده است.': 'No traffic recorded yet.',
    'روزها و هفته‌ها بر اساس ساعت هماهنگ جهانی (UTC) محاسبه می‌شوند و هفته‌ها از دوشنبه شروع می‌شوند. آمار ترافیک برای موتور MTProto در دسترس نیست و این بخش فقط ترافیک اینباندهای SOCKS5 را نشان می‌دهد.': 'Days and weeks are calculated in Coordinated Universal Time (UTC) and weeks start on Monday. Traffic statistics are not available for the MTProto engine, so this section only shows SOCKS5 inbound traffic.',
    'راهنمای استفاده از ربات': 'Bot usage guide',
    'همهٔ کارها با دکمه‌های شیشه‌ای انجام می‌شود؛ نیازی به حفظ‌کردن دستور نیست': 'Everything is done with inline buttons; there is no need to memorize commands',
    'در چت ربات دکمهٔ «منو» را بزنید یا هر پیامی بفرستید تا منوی دکمه‌های شیشه‌ای باز شود؛ فقط چت‌های مدیر مجاز به ربات دسترسی دارند.': 'In the bot chat, tap the Menu button or send any message to open the inline-button menu; only authorized admin chats can use the bot.',
    '«وضعیت سامانه»:': '"System status":',
    'وضعیت پنل، اینباندها و مدیران را همراه با مصرف لحظه‌ای پردازنده (CPU)، حافظه (RAM) و دیسک سرور نشان می‌دهد.': 'Shows the panel, inbounds and admins along with live server processor (CPU), memory (RAM) and disk usage.',
    '«ساخت کاربر پروکسی»:': '"Create proxy user":',
    'اینباند، نام نمایشی، نام کاربری، رمز عبور، محدودیت حجم، تاریخ انقضا و تعداد دستگاه را مرحله‌به‌مرحله می‌پرسد و لینک اتصال را تحویل می‌دهد.': 'Asks for the inbound, display name, username, password, data limit, expiry date and device limit step by step, and returns the connection link.',
    '«ساخت مدیر پنل»:': '"Create panel admin":',
    'مدیر جدید را با نام کاربری و رمز عبور دلخواه یا رمز رندوم می‌سازد؛ نقش همهٔ مدیران «مدیر» است. «مدیران پنل» فهرست مدیران را نشان می‌دهد.': 'Creates a new admin with a custom username and password or a random password; every admin has the "Admin" role. "Panel admins" shows the admin list.',
    'حداقل ۸ کاراکتر. با دکمهٔ بالا یک رمز رندوم ۸ کاراکتری ساخته و در هر دو کادر رمز جدید و تکرار آن گذاشته می‌شود. اگر نمی‌خواهید رمز عبور تغییر کند، این کادر را خالی بگذارید.': 'At least 8 characters. The button above generates a random 8-character password and fills both the new password and confirmation fields. Leave this field empty if you do not want to change the password.',
    'رمز جدید باید حداقل ۸ کاراکتر و شامل حروف و اعداد باشد. با دکمهٔ «ساخت رمز رندوم» می‌توانید یک رمز تصادفی ۸ کاراکتری بسازید که در هر دو کادر رمز جدید و تکرار آن قرار می‌گیرد. پس از تغییر رمز، سایر نشست‌های فعال شما خارج می‌شوند و نشست فعلی باقی می‌ماند.': 'The new password must be at least 8 characters and include letters and numbers. Use the "Generate random password" button to create a random 8-character password and fill both the new password and confirmation fields. After changing the password, your other active sessions are signed out and the current session stays signed in.',
    'ربات تلگرام با روش Long Polling کار می‌کند و به سرور یا Webhook اضافه نیاز ندارد. فقط شناسه‌های چت تعریف‌شده در فهرست مدیران اجازهٔ استفاده از ربات و دکمه‌های شیشه‌ای آن را دارند؛ پیام سایر افراد با نمایش Chat ID آن‌ها رد می‌شود.': 'The Telegram bot uses long polling and needs no extra server or webhook. Only chat IDs listed in the admins list may use the bot and its inline buttons; messages from anyone else are rejected with their Chat ID shown.',
    'نیازی به وارد کردن عبارت عبور نیست؛ فایل بکاپ با کلید داخلی همین سرور رمزگشایی می‌شود. فایل‌هایی که با سرور دیگری ساخته شده باشند قابل بازیابی نیستند.': "No passphrase is needed; the backup file is decrypted with this server's internal key. Files created by another server cannot be restored.",
    'فایل بکاپ با کلید رمزنگاری این سرور سازگار نیست یا فایل آسیب دیده است.': "The backup file is not compatible with this server's encryption key or the file is corrupted.",
    'مدت اعتبار نشست (ساعت)': 'Session lifetime (hours)',
    'حداکثر تلاش ناموفق ورود': 'Maximum failed sign-in attempts',
    'مدت قفل‌شدن ورود (دقیقه)': 'Sign-in lockout duration (minutes)',
    'نام کاربری فعلی مدیر اصلی': 'Current owner username',
    'رمز عبور فعلی (برای تأیید تغییر)': 'Current password (to confirm the change)',
    'رمز عبور جدید (اختیاری)': 'New password (optional)',
    'تکرار رمز عبور جدید': 'Repeat new password',
    'ذخیرهٔ تنظیمات': 'Save settings',
    'ذخیرهٔ نام کاربری و رمز عبور': 'Save username and password',
    'نشست‌های فعال شما': 'Your active sessions',
    'خروج از سایر نشست‌ها': 'Sign out of other sessions',
    'نشست فعلی': 'Current session',
    'مخصوص مدیر اصلی': 'Owner only',
    'تغییر تنظیمات پنل': 'Panel settings changed',
    'تغییر نام کاربری مدیر اصلی': 'Owner username changed',
    'کاربر جدید': 'New user',
    'کاربران پروکسی': 'Proxy users',
    'جستجو': 'Search',
    'همهٔ اینباندها': 'All inbounds',
    'همهٔ وضعیت‌ها': 'All statuses',
    'پاک‌کردن فیلترها': 'Clear filters',
    'کاربری با این فیلترها پیدا نشد.': 'No users match these filters.',
    'هنوز کاربر پروکسی ساخته نشده است': 'No proxy users have been created yet',
    'افزودن کاربر پروکسی': 'Add proxy user',
    'نام نمایشی کاربر': 'User display name',
    'خالی = نمایش نام کاربری': 'Empty = show username',
    'اگر خالی بماند، نام کاربری به‌عنوان نام نمایشی در پنل و برچسب لینک اتصال نمایش داده می‌شود.': 'If left empty, the username is shown as the display name in the panel and connection link label.',
    'نام کاربری SOCKS5': 'SOCKS5 username',
    'تولید مجدد اعتبارنامه': 'Regenerate credentials',
    'صفرکردن مصرف': 'Reset usage',
    'لاگ‌ها': 'Logs',
    'لاگ‌های پنل': 'Panel logs',
    'آخرین لاگ‌ها': 'Recent logs',
    'همهٔ لاگ‌ها': 'All logs',
    'هنوز لاگی ثبت نشده است.': 'No logs have been recorded yet.',
    'در این دسته لاگی ثبت نشده است.': 'No logs have been recorded in this category.',
    'لاگ': 'Log',
    'جدیدترین لاگ‌ها در بالا نمایش داده می‌شوند': 'Newest logs are shown first',
    'لاگ‌های مدیریتی و امنیتی پنل (حداکثر ۲۰۰ مورد آخر نمایش داده می‌شود). ورودهای ناموفق، تغییرات اینباندها، بکاپ‌ها و تنظیمات همگی ثبت می‌شوند.': 'Administrative and security logs of the panel (the latest 200 entries are shown). Failed logins and changes to inbounds, backups and settings are all recorded.',
    'راهنمای ساخت و اتصال دامنه': 'Domain setup and connection guide',
    'پس از ذخیره، ورود به پنل را از این لینک آزمایش کنید:': 'After saving, test signing in to the panel via this link:',
    'کمی صبر کنید تا رکورد DNS منتشر شود (معمولاً چند دقیقه تا چند ساعت طول می‌کشد).': 'Wait a little for the DNS record to propagate (usually a few minutes to a few hours).',
    'در فرم روبه‌رو، دامنه را در کادر «دامنهٔ پنل» وارد کنید، در صورت تمایل HTTPS خودکار را فعال کنید و ذخیره بزنید.': 'In the form, enter the domain in the "Panel domain" field, enable automatic HTTPS if you want, and save.',
    'دامنه باید به IP سرور اشاره کند. اعمال تنظیمات SSL ممکن است چند ثانیه طول بکشد. با فعال‌بودن SSL، ورود با IP غیرفعال می‌شود، پنل فقط از طریق دامنه روی همین پورت پنل در دسترس است و لینک‌های اتصال اینباندها هم از دامنه استفاده می‌کنند.': 'The domain must point to the server IP. Applying SSL settings may take a few seconds. With SSL enabled, IP sign-in is disabled, the panel is only available through the domain on this same panel port, and inbound connection links also use the domain.',
    '— گواهی Let\'s Encrypt به‌صورت خودکار صادر و تمدید می‌شود و پنل از طریق HTTPS روی پورت پنل در دسترس قرار می‌گیرد.': '— a Let\'s Encrypt certificate is issued and renewed automatically and the panel becomes available over HTTPS on the panel port.',
    'برای لینک ورود با IP (وقتی HTTPS خودکار غیرفعال است) و لینک‌های اتصال اینباندها (وقتی دامنه تنظیم نشده) استفاده می‌شود. IPv4 یا IPv6 معتبر وارد کنید.': 'Used for the IP login link (when automatic HTTPS is disabled) and inbound connection links (when no domain is set). Enter a valid IPv4 or IPv6.',
    'با فعال‌بودن HTTPS خودکار، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.': 'With automatic HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.',
    'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.': 'Panel port must be a number between 1 and 65535 (excluding 80).',
    'پورت پنل نمی‌تواند با پورت داخلی شنود پنل یکسان باشد.': 'The panel port cannot be the same as the internal panel listen port.',
    'عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰). با فعال‌بودن HTTPS خودکار، پنل روی همین پورت از طریق دامنه با HTTPS سرو می‌شود و نباید با پورت اینباندها یکی باشد.': 'A number between 1 and 65535 (excluding 80). While automatic HTTPS is active, the panel is served over HTTPS through the domain on this same port, and it must not match any inbound port.',
    'عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳). این پورت برای دسترسی با دامنه و IP (HTTP) یکسان است و نباید با پورت اینباندها یکی باشد.': 'A number between 1 and 65535 (excluding 80 and 443). The same port is used for domain and IP access over HTTP, and it must not match any inbound port.',
    'این پورت برای دامنه و IP یکسان است. با فعال‌بودن HTTPS خودکار، پیکربندی Caddy هم به‌روزرسانی می‌شود، ورود با IP غیرفعال است و پنل فقط از طریق دامنه روی همین پورت در دسترس خواهد بود. اگر پنل را از طریق دامنه باز کرده‌اید، پس از ذخیره به نشانی جدید هدایت می‌شوید.': 'This port is shared by domain and IP access. While automatic HTTPS is active, the Caddy configuration is updated too, IP sign-in is disabled and the panel is only available through the domain on this same port. If you opened the panel through the domain, you are redirected to the new address after saving.',
    'برای غیرفعال‌سازی HTTPS خودکار، ابتدا پورت پنل را در بخش تنظیمات به پورتی غیر از ۸۰ و ۴۴۳ تغییر دهید.': 'To disable automatic HTTPS, first change the panel port in Settings to a port other than 80 or 443.',
  };
  for (const [fa, en] of Object.entries(exact)) {
    assert.equal(i18n.translate(fa), en, fa);
  }
  assert.equal(i18n.translate('https://دامنه:9443/مسیر-محرمانه/'), 'https://domain:9443/secret-path/');
  assert.equal(i18n.translate('https://دامنه/مسیر-محرمانه/'), 'https://domain/secret-path/');
  // The domain guide text (with the server IP interpolated) translates as one pattern-free fragment plus the IP.
  assert.equal(
    i18n.translate('در سرویس‌دهندهٔ دامنه (DNS) خود، برای دامنه یا زیردامنهٔ دلخواه یک رکورد A (برای IPv4) یا AAAA (برای IPv6) بسازید که به IP عمومی همین سرور اشاره کند؛ مثلاً'),
    "At your domain (DNS) provider, create an A (for IPv4) or AAAA (for IPv6) record for your domain or subdomain pointing to this server's public IP; e.g.",
  );

  // Static shell: sidebar tab order, Logs naming and the domain-only access guide.
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'static', 'app.js'), 'utf8');
  const tabsMatch = appSource.match(/const TABS = \[([\s\S]*?)\n  \];/);
  assert.ok(tabsMatch, 'TABS definition is present');
  assert.deepEqual([...tabsMatch[1].matchAll(/id: '([^']+)'/g)].map((m) => m[1]),
    ['dashboard', 'stats', 'proxy-users', 'inbounds', 'users', 'telegram', 'backups', 'access', 'settings', 'audit']);
  assert.ok(tabsMatch[1].includes("{ id: 'stats', label: 'آمار', icon: 'chart', perm: 'dashboard', title: 'آمار مصرف ترافیک'"), 'stats tab definition');
  assert.ok(appSource.includes("async stats() {\n      const data = await api('GET', '/api/stats/traffic?days=14&weeks=12');"), 'stats loader requests daily and weekly traffic');
  assert.ok(appSource.includes('function renderStats(data)') && appSource.includes('function trafficChartHtml('), 'stats page renderer and charts exist');
  assert.ok(appSource.includes("state.tab !== 'stats'"), 'stats page is included in polling');
  assert.ok(appSource.includes("stats: renderStats"), 'stats renderer is registered');
  const snowStart = appSource.indexOf('function initSnow()');
  const snowEnd = appSource.indexOf('// -------------------------------------------------------------------- boot', snowStart);
  assert.ok(snowStart > 0 && snowEnd > snowStart, 'snowfall initializer exists');
  const snowSource = appSource.slice(snowStart, snowEnd);
  assert.equal(snowSource.includes('prefers-reduced-motion'), false, 'snowfall is always shown, never skipped for reduced motion');
  assert.ok(snowSource.includes("document.getElementById('snow')") && snowSource.includes('snowflake'), 'snowfall creates flakes inside the snow layer');
  assert.ok(appSource.indexOf('initSnow();') > 0 && appSource.indexOf('initSnow();') < appSource.indexOf('async function boot()') + 80, 'snowfall starts at boot');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'static', 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<div id="snow" class="snow-layer" aria-hidden="true"></div>'), 'snow overlay layer is in the shell');
  const stylesSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'static', 'styles.css'), 'utf8');
  assert.ok(stylesSource.includes('.snow-layer') && stylesSource.includes('pointer-events: none') && stylesSource.includes('@keyframes snow-fall'), 'snow styling exists and never blocks clicks');
  const reducedStart = stylesSource.indexOf('@media (prefers-reduced-motion: reduce)');
  const reducedSource = stylesSource.slice(reducedStart);
  assert.ok(reducedStart > 0 && !reducedSource.includes('display: none') && reducedSource.includes('.snowflake {\n    animation-duration: var(--dur, 12s) !important;'), 'reduced motion keeps the snowfall visible and animated');
  // Static assets are cache-busted so browsers pick up new UI files after an upgrade.
  assert.ok(indexHtml.includes('assets/styles.css?v=') && indexHtml.includes('assets/i18n.js?v=') && indexHtml.includes('assets/app.js?v='), 'index cache-busts its styles and scripts');
  assert.ok(stylesSource.includes('.chart-bar') && stylesSource.includes('.chart-seg.up') && stylesSource.includes('.stats-grid'), 'traffic chart styling exists');
  assert.ok(tabsMatch[1].includes("label: 'لاگ‌ها'") && tabsMatch[1].includes("title: 'لاگ‌های پنل'"), 'audit tab is labelled as Logs');
  assert.ok(tabsMatch[1].includes("{ id: 'settings', label: 'تنظیمات', icon: 'sliders', perm: 'settings.read', title: 'تنظیمات پنل'"), 'settings tab definition');
  const settingsStart = appSource.indexOf('function renderSettings(');
  const settingsEnd = appSource.indexOf('async function submitSettingsForm(');
  assert.ok(settingsStart > 0 && settingsEnd > settingsStart, 'renderSettings found');
  const settingsSource = appSource.slice(settingsStart, settingsEnd);
  for (const label of ['مدت اعتبار نشست (ساعت)', 'حداکثر تلاش ناموفق ورود', 'مدت قفل‌شدن ورود (دقیقه)', 'نام کاربری فعلی مدیر اصلی', 'رمز عبور فعلی (برای تأیید تغییر)', 'رمز عبور جدید (اختیاری)', 'تکرار رمز عبور جدید', 'نشست‌های فعال شما', 'خروج از سایر نشست‌ها', 'مخصوص مدیر اصلی']) {
    assert.ok(settingsSource.includes(label), `settings panel includes: ${label}`);
  }
  assert.ok(settingsSource.includes('data-form="settings"') && settingsSource.includes('data-form="owner-credentials"'), 'settings and owner credentials forms exist');
  assert.ok(settingsSource.includes('data-action="generate-password" data-target="o-new" data-confirm-target="o-confirm" data-length="8"'), 'settings owner card offers an 8-character random-password generator that fills both new-password fields');
  assert.ok(!settingsSource.includes('data-length="12"') && settingsSource.includes('رمز رندوم ۸ کاراکتری') && !settingsSource.includes('۱۲ کاراکتری'), 'settings copy describes the 8-character random password');
  assert.ok(settingsSource.includes('ساخت رمز رندوم'), 'settings generator button is labelled in Persian');
  assert.ok(settingsSource.includes('type="number"'), 'numeric inputs are used for the session limits');
  const cpStart = appSource.indexOf('function openChangePasswordModal(');
  const cpEnd = appSource.indexOf('async function submitChangePassword(');
  assert.ok(cpStart > 0 && cpEnd > cpStart, 'openChangePasswordModal found');
  const cpSource = appSource.slice(cpStart, cpEnd);
  assert.ok(cpSource.includes('data-action="generate-password" data-target="cp-new" data-confirm-target="cp-confirm" data-length="8"'), 'change-password modal offers an 8-character random-password generator that fills both new-password fields');
  assert.ok(cpSource.includes('رمز تصادفی ۸ کاراکتری') && !cpSource.includes('data-length="12"'), 'change-password copy describes the 8-character random password');
  assert.ok(cpSource.includes('id="cp-new"') && cpSource.includes('id="cp-confirm"'), 'change-password modal has new + confirm fields');
  const genStart = appSource.indexOf("case 'generate-password':");
  assert.ok(genStart > 0, 'generate-password click handler exists');
  const genSource = appSource.slice(genStart, genStart + 2200);
  assert.ok(genSource.includes('target.dataset.confirmTarget') && genSource.includes('confirmField'), 'random-password handler fills the confirmation field when configured');
  assert.ok(genSource.includes('در کادر تکرار هم قرار گرفت'), 'random-password toast mentions the confirmation field');
  assert.ok(genSource.indexOf("case 'generate-password':") === 0 && genSource.indexOf('confirmField') < genSource.indexOf("case 'toggle-secret':") || !genSource.includes("case 'toggle-secret':"), 'generator handler stays self-contained before the next click case');
  assert.ok(!/s-idle|sessionIdleMinutes|خروج خودکار|بی‌کاری|عدم فعالیت/.test(settingsSource), 'idle auto-logout is removed from the settings panel');
  assert.ok(!/sessionIdleMinutes|idleMinutes|performIdleLogout|checkIdleTimeout|noteActivity|lastActivityAt|lastHeartbeatAt|heartbeatCheckedAt|idleLogoutLock|idle_timeout|خروج خودکار|عدم فعالیت|بی‌کاری/.test(appSource), 'client idle auto-logout is fully removed');
  assert.ok(settingsSource.includes('settingsSessionHtml') && appSource.includes('آخرین فعالیت:'), 'last activity stays visible in the sessions list');

  // Server: idle auto-logout is gone from the API, middleware and state defaults.
  const serverAppSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const serverStateSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'state.js'), 'utf8');
  assert.ok(!/idle_timeout|sessionIdleMinutes|idleMinutes|idle=/.test(serverAppSource), 'server idle timeout and setting are removed');
  assert.ok(!/sessionIdleMinutes\s*:|sessionIdleMinutes\s*=\s*(?!undefined)|clampInt\(state\.settings\.sessionIdleMinutes/.test(serverStateSource), 'state defaults no longer define the idle setting');
  assert.ok(serverStateSource.includes('delete state.settings.sessionIdleMinutes;'), 'legacy idle setting is dropped when loading old state');

  // Page-level refresh buttons are removed; the topbar refresh and the error retry stay.
  const refreshButtons = [...appSource.matchAll(/data-action="refresh-page"/g)];
  assert.equal(refreshButtons.length, 2, 'only the topbar refresh and the error retry button remain');
  const shellStart = appSource.indexOf('function renderShell(');
  const shellEnd = appSource.indexOf('function updateChrome(');
  assert.ok(shellStart > 0 && shellEnd > shellStart, 'renderShell found');
  const shellSource = appSource.slice(shellStart, shellEnd);
  assert.ok(shellSource.includes('data-action="refresh-page"') && shellSource.includes("icon('refresh')"), 'topbar refresh button is kept');
  for (const fn of ['renderProxyUsers', 'renderInbounds', 'renderBackups', 'renderUsers', 'renderTelegram', 'renderAccess', 'renderSettings', 'renderAudit']) {
    const start = appSource.indexOf(`function ${fn}(`);
    assert.ok(start > 0, `${fn} found`);
    const next = appSource.slice(start + 10).search(/\n  (async )?function /);
    const fnSource = next < 0 ? appSource.slice(start) : appSource.slice(start, start + 10 + next);
    assert.ok(!fnSource.includes('data-action="refresh-page"'), `${fn} has no page-level refresh button`);
  }
  assert.ok(appSource.includes("case 'refresh-page':") && appSource.includes("case 'inbound-logs-refresh':"), 'topbar refresh and inbound-log refresh handlers stay');
  assert.ok(!appSource.includes("data-action=\"refresh-page\">${icon('refresh')}<span>به‌روزرسانی"), 'inline text refresh buttons are removed');

  // Backups page: the passphrase is gone everywhere; restore takes only the file.
  const backupsStart = appSource.indexOf('function handleRestoreFileSelect(');
  const backupsEnd = appSource.indexOf('function roleBadge(');
  assert.ok(backupsStart > 0 && backupsEnd > backupsStart, 'backup handlers and renderBackups found');
  const backupsSource = appSource.slice(backupsStart, backupsEnd);
  assert.ok(!/passphrase|backup-pass|backupPassphrase|restore-pass|نمایش عبارت عبور بکاپ|عبارت عبور بکاپ \(محرمانه\)|عبارت عبور بکاپ/.test(backupsSource), 'backup passphrase is removed from the backups page and restore flow');
  assert.ok(backupsSource.includes('data-form="backup-restore"') && backupsSource.includes('data-form="backup-settings"'), 'restore and auto-backup forms stay');
  assert.ok(backupsSource.includes('نیازی به وارد کردن عبارت عبور نیست'), 'restore form explains that no passphrase is needed');
  assert.ok(backupsSource.includes('کلید داخلی همین سرور'), 'backup card explains the internal server key');
  const restoreStart = appSource.indexOf('async function submitRestore(');
  const restoreEnd = appSource.indexOf('function renderBackups(');
  assert.ok(restoreStart > 0 && restoreEnd > restoreStart, 'submitRestore found');
  const restoreSource = appSource.slice(restoreStart, restoreEnd);
  assert.ok(!/passphrase/i.test(restoreSource), 'restore request contains no passphrase logic');
  assert.ok(restoreSource.includes('{ data: file.data }'), 'restore request sends only the uploaded file data');
  assert.ok(!/handleBackupPassReveal|backup-pass-reveal|backup-pass-hide|backup-pass|restore-pass/.test(appSource), 'passphrase reveal handlers/fields are removed from the client');
  assert.ok(!/backups: \{ passphrase/.test(appSource), 'no passphrase reveal state is kept');
  assert.ok(!/passphrase|backupPassphrase/i.test(appSource), 'the web client never mentions the backup passphrase');

  // Dashboard: resource-usage panel at the top; the system-status card is fully removed; logs at the end.
  const dashStart = appSource.indexOf('function resourceBarHtml(');
  const dashEnd = appSource.indexOf('// ------------------------------------------------------------------- stats');
  assert.ok(dashStart > 0 && dashEnd > dashStart, 'dashboard helpers and renderDashboard found');
  const dashSource = appSource.slice(dashStart, dashEnd);
  for (const removedLabel of ['اتصالات فعال', 'ترافیک SOCKS5', 'کاربران پروکسی', 'اینباندهای پروکسی', 'کاربران (فعال/کل)', 'مدت اجرا', 'حافظهٔ مصرفی', 'اینباندهای در حال اجرا', 'بکاپ‌های ذخیره‌شده', 'SSL خودکار', 'statCard', 'stats-grid', 'وضعیت سامانه', 'نسخهٔ پنل', 'Node.js', 'سیستم‌عامل', 'accessLine', '<dt>SSL</dt>', 'دسترسی']) {
    assert.ok(!dashSource.includes(removedLabel), `dashboard no longer shows: ${removedLabel}`);
  }
  for (const keptLabel of ['مصرف منابع سرور', 'مصرف لحظه‌ای پردازنده، حافظه و دیسک', 'پردازنده (CPU)', 'حافظه (RAM)', 'دیسک', 'آخرین لاگ‌ها', 'بکاپ خودکار', 'ربات تلگرام']) {
    assert.ok(dashSource.includes(keptLabel), `dashboard still shows: ${keptLabel}`);
  }
  assert.ok(dashSource.indexOf('${resourcesCardHtml(sys.resources)}') > 0, 'dashboard renders the resource panel from API data');
  assert.ok(dashSource.indexOf('مصرف منابع سرور') < dashSource.indexOf('بکاپ خودکار'), 'resource panel is at the top of the dashboard');
  // Past-week traffic stats card sits directly below the resource panel and
  // shows the last seven days (today back to last week), not weekly buckets.
  const resourceCallIdx = dashSource.indexOf('${resourcesCardHtml(sys.resources)}');
  const weeklyCallIdx = dashSource.indexOf('${trafficChartCard(');
  const twoColIdx = dashSource.indexOf('<div class="two-col">');
  assert.ok(weeklyCallIdx > resourceCallIdx && weeklyCallIdx < twoColIdx, 'past-week traffic chart card is placed right below the resource panel');
  assert.ok(dashSource.includes("L('آمار ترافیک هفتهٔ اخیر', 'Past week traffic')") && dashSource.includes('data.traffic') && dashSource.includes("trafficChartCard(L('آمار ترافیک هفتهٔ اخیر', 'Past week traffic'), recentSub, recentDays, 'daily')"), 'dashboard renders the past-week traffic chart from the dashboard payload');
  assert.ok(dashSource.includes("Array.isArray(traffic.daily) ? traffic.daily : []") && !dashSource.includes('traffic.weekly') && !dashSource.includes("'weekly')"), 'dashboard traffic chart uses daily buckets for the last week, not weekly buckets');
  assert.ok(dashSource.includes('از امروز تا هفتهٔ پیش') && dashSource.includes('from today back to last week'), 'dashboard traffic card explains that it covers today back to last week');
  assert.ok(serverAppSource.includes("traffic: buildTrafficStats(state.traffic, { days: 7, weeks: 1 })"), 'dashboard API returns 7 daily buckets for the past week');
  assert.ok(serverAppSource.includes("state.traffic = normalizeTrafficState(state.traffic);\n    this._sampleTraffic();\n    const payload = {") || /_handleDashboard[\s\S]*?_sampleTraffic\(\)[\s\S]*?traffic: buildTrafficStats\(state\.traffic, \{ days: 7, weeks: 1 \}\)/.test(serverAppSource), 'dashboard handler samples traffic before building the past-week stats');
  assert.ok(dashSource.includes('<div class="two-col">\n        <div class="card">\n          <div class="card-head"><div class="card-title">${icon(\'archive\')} بکاپ خودکار</div></div>'), 'backup card is a direct child of the two-column row after removing the system-status card');
  const logsIdx = dashSource.indexOf('آخرین لاگ‌ها');
  const tgCardIdx = dashSource.indexOf('ربات تلگرام');
  assert.ok(logsIdx > tgCardIdx && tgCardIdx > 0, 'recent logs card comes after the Telegram card at the end of the dashboard');
  assert.ok(appSource.includes('function resourceItemHtml(') && appSource.includes('function resourcesCardHtml('), 'resource dashboard helpers exist');
  assert.ok(appSource.includes('role="progressbar"') && appSource.includes('resource-fill'), 'resource meters render accessible progress bars');
  assert.ok(!/رویداد/.test(appSource), 'user-facing event wording is fully replaced with logs');

  // Inbounds and users are fully separated: the inbounds section never lists
  // users (only aggregate counters) and all user management lives in the
  // users section, which shows overall stats with «اتمام حجم»/«تاریخ تمام شده».
  const inboundCardStart = appSource.indexOf('function proxyUserStateCounts(');
  const inboundCardEnd = appSource.indexOf('const AUTO_PROXY_USER_NAME', inboundCardStart);
  assert.ok(inboundCardStart > 0 && inboundCardEnd > inboundCardStart, 'inbound card renderer found');
  const inboundCardSource = appSource.slice(inboundCardStart, inboundCardEnd);
  assert.ok(!inboundCardSource.includes('proxyUserRowHtml') && !inboundCardSource.includes('users.map(') && !inboundCardSource.includes('ib.users.map'), 'inbounds cards never render user rows');
  assert.ok(!inboundCardSource.includes('proxy-user-add') && !inboundCardSource.includes('data-action="proxy-user-share"') && !inboundCardSource.includes('data-action="proxy-user-edit"') && !inboundCardSource.includes('data-action="proxy-user-delete"'), 'inbounds cards expose no per-user actions');
  assert.ok(inboundCardSource.includes('function proxyUserStateCounts(inbound)') && inboundCardSource.includes('counts.quota += 1') && inboundCardSource.includes('counts.expired += 1'), 'inbound summary separates data-exhausted and expired users');
  assert.ok(inboundCardSource.includes('اتمام حجم') && inboundCardSource.includes('تاریخ تمام شده'), 'inbound summary uses the «اتمام حجم» and «تاریخ تمام شده» labels');
  assert.ok(inboundCardSource.includes('data-action="inbound-view-users"') && inboundCardSource.includes('inbound-users-summary'), 'inbounds only link to the users section');
  const inboundsPageStart = appSource.indexOf('function renderInbounds(');
  const inboundsPageEnd = appSource.indexOf('function findInbound(');
  assert.ok(inboundsPageStart > inboundCardEnd && inboundsPageEnd > inboundsPageStart, 'inbounds page renderer found');
  const inboundsPageSource = appSource.slice(inboundsPageStart, inboundsPageEnd);
  assert.ok(!inboundsPageSource.includes('proxy-users-list') && !inboundsPageSource.includes('add-user') && !inboundsPageSource.includes('data-action="proxy-user-add"'), 'inbounds page has no inline user list or add-user action');
  assert.ok(!inboundsPageSource.includes('هر اینباند فقط برای پورت') && !inboundsPageSource.includes('Inbounds are only for ports'), 'inbounds page description paragraph is removed');
  assert.ok(!appSource.includes('هر اینباند فقط برای پورت، پروتکل و تانل است') && !appSource.includes('Inbounds are only for ports, protocols and tunnels'), 'removed inbounds page copy is gone from the client');
  assert.ok(!appSource.includes('function proxyUserRowHtml(') && !appSource.includes('proxy-users-list'), 'inline per-user rows inside inbounds are removed');
  const usersSummaryStart = appSource.indexOf('function proxyUsersOverallCounts(');
  const usersSummaryEnd = appSource.indexOf('function allProxyUsers(');
  assert.ok(usersSummaryStart > 0 && usersSummaryEnd > usersSummaryStart, 'users overall stats helpers found');
  const usersSummarySource = appSource.slice(usersSummaryStart, usersSummaryEnd);
  for (const part of ["L('اتمام حجم', 'Data exhausted')", "L('تاریخ تمام شده', 'Date expired')", 'proxy-users-quick-filter', 'c.quota', 'c.expired']) {
    assert.ok(usersSummarySource.includes(part), `users overall stats include ${part}`);
  }
  assert.ok(appSource.includes("case 'inbound-view-users':") && appSource.includes("case 'proxy-users-quick-filter':"), 'users-section navigation and quick filters are wired');
  assert.ok(appSource.includes("['quota', L('اتمام حجم', 'Data exhausted')]") && appSource.includes("['expired', L('تاریخ تمام شده', 'Date expired')]"), 'users status filter offers «اتمام حجم» and «تاریخ تمام شده»');
  assert.ok(appSource.includes("return user.blockReason === 'expired' ? L('تاریخ تمام شده', 'Date expired') : L('اتمام حجم', 'Data exhausted');"), 'blocked users are labelled «تاریخ تمام شده» or «اتمام حجم»');
  assert.ok(appSource.includes('matchesProxyUserStatus(user, filters.status)') && appSource.includes("if (status === 'quota') return Boolean(user.blocked) && user.blockReason !== 'expired';"), 'user status filtering separates quota and expiry blocks');
  assert.ok(!appSource.includes('کاربران را از کارت همین اینباند مدیریت کنید') && !appSource.includes('از کارت آن کاربر پروکسی اضافه کنید') && !appSource.includes('هر اینباند فقط برای پورت، پروتکل و تانل است'), 'inbounds page description is removed and no legacy inline-user copy remains');
  assert.ok(appSource.includes('این اینباند فقط نقش کانتینر و تانل را دارد'), 'the inbound modal note is kept');
  assert.ok(stylesSource.includes('.inbound-users-summary') && stylesSource.includes('.stat-card-btn') && !stylesSource.includes('.proxy-users-list') && !stylesSource.includes('.proxy-user-row'), 'styles cover the inbound summary and clickable overall user cards, with old inline user rows removed');

  // Users whose expiry date has passed are highlighted in vivid purple so they
  // never get mixed up with quota-exhausted (red) or disabled (gray) users.
  assert.ok(appSource.includes('function proxyUserIsExpired(user)') && appSource.includes("return Boolean(user && user.blocked && user.blockReason === 'expired');"), 'expired-state helper exists');
  assert.ok(inboundCardSource.includes('class="badge badge-purple">${esc(L(`${fmtNum(counts.expired)} تاریخ تمام شده`'), 'inbound summary shows the date-expired count with the vivid purple badge');
  assert.ok(usersSummarySource.includes("card('expired', 'clock', 'purple', c.expired"), 'users overall stats highlight the date-expired card in purple');
  const tableRowStart = appSource.indexOf('function proxyUserTableRowHtml(');
  const tableRowEnd = appSource.indexOf('function proxyUsersTbodyHtml(');
  assert.ok(tableRowStart > 0 && tableRowEnd > tableRowStart, 'users table row renderer found');
  const tableRowSource = appSource.slice(tableRowStart, tableRowEnd);
  assert.ok(tableRowSource.includes('const expired = proxyUserIsExpired(user);') && tableRowSource.includes("<tr${expired ? ' class=\"row-expired\"' : ''}>") && tableRowSource.includes("expired ? 'badge-purple' : 'badge-red'") && tableRowSource.includes('class="expired-meta"'), 'users table highlights expired users with the row-expired class, purple badge and purple expiry line');
  assert.ok(appSource.includes("blockedExpired ? 'expired' : 'warn'") && appSource.includes("proxyUserIsExpired(user) ? 'expired' : 'warn'"), 'edit/share modals use the purple note for expired users');
  for (const marker of ['.badge-purple', '.stat-icon.purple', '--purple:', '.note.expired', 'tr.row-expired td', 'tr.row-expired:hover td', 'tr.row-expired td:first-child', 'tr.row-expired .expired-meta']) {
    assert.ok(stylesSource.includes(marker), `styles define the vivid purple expired styling (${marker})`);
  }

  // Admins: only the admin role exists; operator/viewer are gone from the UI.
  assert.ok(!/operator|viewer|اپراتور|مشاهده‌گر/.test(appSource), 'operator/viewer roles are removed from the web client');
  const usersStart = appSource.indexOf('function roleBadge(');
  const usersEnd = appSource.indexOf('function tgStatusBadge(');
  assert.ok(usersStart > 0 && usersEnd > usersStart, 'admins section found');
  const usersSource = appSource.slice(usersStart, usersEnd);
  assert.ok(usersSource.includes('همهٔ مدیران فرعی نقش «مدیر» دارند'), 'admins page explains the single admin role');
  assert.ok(usersSource.includes('نقش‌های قدیمی') === false, 'admins page does not mention removed roles');
  assert.ok(!usersSource.includes('u-display') && !usersSource.includes('u-role'), 'admin modal has no display-name or role-picker fields');
  assert.ok(!usersSource.includes('نام نمایشی') && !usersSource.includes('نقش و سطح دسترسی'), 'admin modal/table omit display name and role selection');
  assert.ok(!/ROLE_OPTIONS|ROLE_EN|roleOptionLabel|roleOptionDesc|roleEl/.test(appSource), 'role-picker helpers and submit logic are removed');
  assert.ok(usersSource.includes('body = { username, password };'), 'creating an admin submits only username and password (role is implicit)');
  assert.ok(usersSource.includes('body = {};') && usersSource.includes('body.disabled = Boolean(form.querySelector'), 'editing an admin submits only disabled/password changes');
  assert.ok(usersSource.includes("const name = u.username || '';"), 'admins table uses the username as the row title');
  assert.ok(usersSource.includes("مدیر «${user.username}» برای همیشه حذف شود؟"), 'delete confirmation mentions only the username');
  assert.ok(!usersSource.includes('u.displayName'), 'admins section does not reference displayName at all');
  const accessStart = appSource.indexOf('function renderAccess(');
  const accessEnd = appSource.indexOf('async function submitAccessForm(');
  assert.ok(accessStart > 0 && accessEnd > accessStart, 'renderAccess found');
  const accessSource = appSource.slice(accessStart, accessEnd);
  assert.ok(accessSource.includes('راهنمای ساخت و اتصال دامنه'), 'domain guide card exists');
  assert.ok(accessSource.includes('رکورد A (برای IPv4)') && accessSource.includes('AAAA (برای IPv6)'), 'domain guide explains DNS records');
  assert.ok(!/فایروال|ufw|Cloudflare|CDN|پورت‌های/.test(accessSource), 'domain section does not teach firewall/CDN/port instructions');
  const tgStart = appSource.indexOf('function renderTelegram(');
  const tgEnd = appSource.indexOf('async function submitTelegramForm(');
  assert.ok(tgStart > 0 && tgEnd > tgStart, 'renderTelegram found');
  const tgSource = appSource.slice(tgStart, tgEnd);
  assert.ok(!tgSource.includes('راه‌اندازی گام‌به‌گام'), 'step-by-step bot activation section is removed');
  assert.ok(tgSource.includes('وضعیت ربات') && tgSource.includes('تنظیمات ربات'), 'remaining Telegram sections stay');
  assert.ok(!tgSource.includes('دستورهای ربات') && !tgSource.includes('cmd-list') && !/const commands = \[/.test(tgSource), 'Telegram command table is fully removed');
  assert.equal(/['"]\/[a-z]+/.test(tgSource), false, 'Telegram tab lists no slash commands');
  assert.ok(tgSource.includes('راهنمای استفاده از ربات') && tgSource.includes('help-list'), 'Telegram tab shows a general usage guide instead');
  for (const guide of ['«وضعیت سامانه»:', 'پردازنده (CPU)', 'حافظه (RAM)', 'دیسک', '«ساخت کاربر پروکسی»:', '«ساخت مدیر پنل»:', '«ساخت بکاپ»:', '«بازیابی بکاپ»:', '«Chat ID من»:']) {
    assert.ok(tgSource.includes(guide), `Telegram usage guide explains ${guide}`);
  }
  assert.ok(tgSource.includes('دکمه‌های شیشه‌ای'), 'Telegram page mentions the inline buttons');
  assert.ok(tgSource.includes('دکمهٔ «انصراف»') && tgSource.includes('پیام‌های حاوی رمز عبور پس از پردازش حذف می‌شوند'), 'Telegram guide explains cancellation and password-message deletion');
  assert.ok(!/operator|viewer|<عبارت عبور>|عبارت عبور بکاپ/.test(tgSource), 'Telegram page has no operator/viewer roles or backup passphrase');

  // Server: passphrase removed, internal backup key, resource sampler and inline bot.
  assert.ok(!/passphrase/i.test(serverAppSource), 'server API has no backup passphrase routes or fields');
  assert.ok(serverAppSource.includes('ResourceSampler') && serverAppSource.includes('resources.sample()'), 'dashboard API samples live server resources');
  const backupSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'backup.js'), 'utf8');
  assert.ok(!/getPassphrase|backupPassphrase|passphrase/i.test(backupSource), 'backup module no longer knows a user passphrase');
  assert.ok(backupSource.includes('backupKey'), 'backup module uses the internal server key');
  const resourcesSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'resources.js'), 'utf8');
  assert.ok(resourcesSource.includes('class ResourceSampler') && resourcesSource.includes('statfsSync'), 'resource sampler exists');
  const telegramSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'telegram.js'), 'utf8');
  assert.ok(telegramSource.includes('inline_keyboard'), 'bot uses inline (glass) keyboards');
  assert.ok(telegramSource.includes("'callback_query'") && telegramSource.includes('answerCallback'), 'bot handles callback queries');
  assert.ok(telegramSource.includes('allowed_updates'), 'bot subscribes to callback_query updates');
  assert.ok(telegramSource.includes('mainMenuKeyboard') && telegramSource.includes('backupActionsKeyboard'), 'bot exposes main menu and backup action keyboards');
  assert.ok(telegramSource.includes('بازیابی بکاپ') && telegramSource.includes('ساخت کاربر پروکسی') && telegramSource.includes('ساخت مدیر پنل'), 'bot menu includes restore and creation wizards');
  assert.ok(!/getPassphrase|backupPassphrase/i.test(telegramSource), 'bot has no backup passphrase code');
  assert.ok(!telegramSource.includes('menu:inbounds') && !telegramSource.includes("'/inbounds'") && !telegramSource.includes('_inboundsText'), 'bot has no inbounds option or command');
  assert.ok(telegramSource.includes('new ResourceSampler') && telegramSource.includes('مصرف منابع سرور:') && telegramSource.includes('پردازنده (CPU)') && telegramSource.includes('حافظه (RAM)') && telegramSource.includes('دیسک:'), 'bot status includes CPU, RAM and disk usage');
  const helpStart = telegramSource.indexOf('const HELP_TEXT = [');
  const helpEnd = telegramSource.indexOf('].join(\'\\n\');', helpStart);
  assert.ok(helpStart > 0 && helpEnd > helpStart, 'HELP_TEXT constant found');
  const helpSource = telegramSource.slice(helpStart, helpEnd);
  assert.equal(/\/[a-z]/i.test(helpSource), false, 'bot help lists no commands');
  assert.ok(helpSource.includes('دکمه‌های شیشه‌ای') && helpSource.includes('بازیابی بکاپ') && helpSource.includes('پردازنده (CPU)'), 'bot help is a button-based guide with resource usage');

  // Traffic history module: sampling, retention and aggregation.
  const trafficSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'traffic.js'), 'utf8');
  assert.ok(trafficSource.includes('TRAFFIC_RETENTION_DAYS = 180') && trafficSource.includes('recordTrafficSample') && trafficSource.includes('buildTrafficStats'), 'traffic module exposes sampling and stats aggregation');
  assert.ok(serverAppSource.includes("add('GET', '/api/stats/traffic', 'dashboard'") && serverAppSource.includes('_handleTrafficStats') && serverAppSource.includes('_sampleTraffic'), 'server exposes traffic stats API and samples engines');
  assert.ok(serverAppSource.includes('_startTrafficSampler') && serverAppSource.includes('_trafficSampleMs'), 'server samples traffic periodically');
  assert.ok(serverStateSource.includes('traffic: defaultTrafficState()') && serverStateSource.includes('normalizeTrafficState'), 'state persists and migrates traffic history');

  // ---------------------------------------------------------- panel theme (batch 18)
  // Server: whitelisted theme values, validated updates and public theme exposure.
  assert.ok(serverStateSource.includes('const THEME_DEFAULTS = Object.freeze({') && serverStateSource.includes('const THEME_OPTIONS = Object.freeze({'), 'server defines whitelisted theme defaults and options');
  assert.ok(serverStateSource.includes('theme: defaultThemeSettings()') && serverStateSource.includes('state.settings.theme = normalizeTheme(state.settings.theme);'), 'state defaults, backfills and normalizes the theme');
  for (const token of ["accent: Object.freeze(['blue', 'violet', 'emerald', 'rose', 'amber', 'cyan', 'red'])", "snow: Object.freeze(['white', 'gold', 'purple', 'cyan', 'off'])", "snowDensity: Object.freeze(['light', 'normal', 'heavy'])", "background: Object.freeze(['midnight', 'obsidian', 'violet', 'ocean'])", "radius: Object.freeze(['rounded', 'soft', 'square'])", "density: Object.freeze(['comfortable', 'compact'])"]) {
    assert.ok(serverStateSource.includes(token), `server theme options: ${token}`);
  }
  assert.ok(serverAppSource.includes('theme: normalizeTheme(this.state.settings.theme)') || /theme: normalizeTheme\(this\.state\.settings\.theme\)/.test(serverAppSource), 'server defines theme exposure');
  assert.ok(serverAppSource.includes('theme: normalizeTheme(state.settings.theme)'), 'login response includes the theme');
  assert.ok(serverAppSource.includes("'invalid_theme'") && serverAppSource.includes('ساختار تنظیمات تم معتبر نیست.') && serverAppSource.includes('در تنظیمات تم معتبر نیست.'), 'theme updates validate structure and values');
  assert.ok(serverAppSource.includes('s.theme = theme;') && serverAppSource.includes('theme=${theme.accent}/${theme.snow}/${theme.snowDensity}/${theme.background}/${theme.radius}/${theme.density}'), 'theme updates are saved and audited');
  assert.ok(serverAppSource.includes('theme: normalizeTheme(s.theme),'), 'panel settings API returns the theme');

  // Client theme engine + card.
  assert.ok(appSource.includes('const THEME_DEFAULTS = Object.freeze({') && appSource.includes('function normalizeTheme(raw)') && appSource.includes('function applyTheme(theme)') && appSource.includes('function readThemeForm(form)'), 'client theme helpers exist');
  for (const attr of ['data-accent', 'data-bg', 'data-radius', 'data-density', 'data-snow', 'data-snow-density']) {
    assert.ok(appSource.includes(`root.setAttribute('${attr}', clean.`), `applyTheme sets ${attr}`);
  }
  const themeDefsStart = appSource.indexOf('const THEME_OPTIONS = {');
  const themeDefsEnd = appSource.indexOf('function themeInputName(', themeDefsStart);
  assert.ok(themeDefsStart > 0 && themeDefsEnd > themeDefsStart, 'client theme options found');
  const themeDefsSource = appSource.slice(themeDefsStart, themeDefsEnd);
  for (const pair of [
    ['accent', ['blue', 'violet', 'emerald', 'rose', 'amber', 'cyan', 'red']],
    ['snow', ['white', 'gold', 'purple', 'cyan', 'off']],
    ['snowDensity', ['light', 'normal', 'heavy']],
    ['background', ['midnight', 'obsidian', 'violet', 'ocean']],
    ['radius', ['rounded', 'soft', 'square']],
    ['density', ['comfortable', 'compact']],
  ]) {
    const keyStart = themeDefsSource.indexOf(`${pair[0]}: [`);
    assert.ok(keyStart >= 0, `client theme group ${pair[0]} exists`);
    for (const value of pair[1]) {
      assert.ok(themeDefsSource.slice(keyStart).includes(`value: '${value}'`), `client theme ${pair[0]} includes ${value}`);
    }
  }
  assert.ok(appSource.includes('function themeCardHtml(theme, canWrite)') && appSource.includes('id="theme-form" data-form="theme"'), 'theme card and form exist');
  const themeCardStart = appSource.indexOf('const THEME_GROUPS = [');
  const themeCardEnd = appSource.indexOf('function renderSettings(data)', themeCardStart);
  assert.ok(themeCardStart > 0 && themeCardEnd > themeCardStart, 'theme card helpers found');
  const themeCardSource = appSource.slice(themeCardStart, themeCardEnd);
  for (const label of ['رنگ دکمه‌های انتخاب‌شده', 'پس‌زمینهٔ پنل', 'تم برف', 'تراکم برف', 'گردی گوشه‌ها', 'فشردگی نمایش']) {
    assert.ok(themeCardSource.includes(label), `theme group label: ${label}`);
  }
  assert.ok(themeCardSource.includes('تم و شخصی‌سازی پنل') && themeCardSource.includes('پیش‌نمایش زنده') && themeCardSource.includes('ذخیرهٔ تم') && themeCardSource.includes('بازگردانی به پیش‌فرض'), 'theme card has title, live-preview badge, save and reset');
  assert.ok(themeCardSource.includes('فقط مدیران با دسترسی تغییر تنظیمات می‌توانند تم را تغییر دهند.') && themeCardSource.includes('disabled'), 'theme controls are disabled with an explanatory note without settings.write');
  assert.ok(themeCardSource.includes('role="radiogroup"') && themeCardSource.includes('type="radio"') && themeCardSource.includes('theme-swatch') && themeCardSource.includes('theme-radius-preview') && themeCardSource.includes('theme-density-preview'), 'theme card renders accessible radiogroups with visual previews');
  assert.ok(themeCardSource.includes('L(opt.fa, opt.en)') && themeCardSource.includes('L(group.titleFa, group.titleEn)'), 'theme option labels are bilingual via L()');
  assert.ok(appSource.includes('${themeCardHtml(theme, canWrite)}'), 'settings page renders the theme card first');
  assert.ok(appSource.includes("case 'theme': await submitThemeForm(form); break;"), 'theme form submit is wired');
  const submitThemeStart = appSource.indexOf('async function submitThemeForm(form)');
  const submitThemeEnd = appSource.indexOf('async function submitOwnerCredentials(', submitThemeStart);
  assert.ok(submitThemeStart > 0 && submitThemeEnd > submitThemeStart, 'submitThemeForm found');
  const submitThemeSource = appSource.slice(submitThemeStart, submitThemeEnd);
  assert.ok(submitThemeSource.includes("api('PUT', '/api/settings/panel', { body: { theme } })"), 'saving the theme calls the panel settings API');
  assert.ok(submitThemeSource.includes('state.savedTheme = saved') && submitThemeSource.includes('state.previewTheme = null') && submitThemeSource.includes('toast(L(\'تم پنل ذخیره شد.\', \'Panel theme saved.\'), \'success\')'), 'saving updates local state and toasts');
  const resetStart = appSource.indexOf("case 'theme-reset': {");
  const resetEnd = appSource.indexOf("case 'copy':", resetStart);
  assert.ok(resetStart > 0 && resetEnd > resetStart || appSource.slice(resetStart, resetStart + 900).includes("theme-reset"), 'theme reset handler exists');
  const resetSource = appSource.slice(resetStart, resetStart + 1100);
  assert.ok(resetSource.includes('THEME_DEFAULTS') && resetSource.includes('state.previewTheme = applyTheme(readThemeForm(form))') && resetSource.includes('تم پیش‌فرض انتخاب شد؛ برای اعمال، «ذخیرهٔ تم» را بزنید.'), 'reset selects defaults and only live-previews until Save');
  assert.ok(resetSource.includes("can('settings.write')"), 'reset respects the settings permission');
  const changeStart = appSource.indexOf("document.addEventListener('change'");
  const changeSource = appSource.slice(changeStart, changeStart + 700);
  assert.ok(changeSource.includes("target.closest('#theme-form')") && changeSource.includes('state.previewTheme = applyTheme(readThemeForm(themeForm));'), 'theme radios live-preview instantly on change');
  assert.ok(appSource.includes("if (target !== 'settings' && state.previewTheme) {") && appSource.includes('state.previewTheme = null;\n      applyTheme(savedTheme());'), 'leaving settings discards an unsaved preview');
  assert.ok(appSource.includes('state.savedTheme = normalizeTheme(state.meta && state.meta.theme);') && appSource.includes('const loginTheme = normalizeTheme(res.theme || (state.meta && state.meta.theme));'), 'boot and login apply the server theme');
  assert.ok(appSource.includes("const saved = normalizeTheme(data.settings && data.settings.theme);\n      state.savedTheme = saved;"), 'opening settings syncs the saved theme');
  const themeSnowStart = appSource.indexOf('function initSnow()');
  const themeSnowEnd = appSource.indexOf('// -------------------------------------------------------------------- boot', themeSnowStart);
  const themeSnowSource = appSource.slice(themeSnowStart, themeSnowEnd);
  assert.ok(themeSnowStart > 0 && themeSnowEnd > themeSnowStart, 'initSnow found');
  assert.ok(themeSnowSource.includes("if (theme.snow === 'off')") && themeSnowSource.includes("layer.innerHTML = ''") && themeSnowSource.includes("layer.classList.add('snow-off')"), 'snow can be turned off');
  assert.ok(themeSnowSource.includes('light: compact ? 10 : 18') && themeSnowSource.includes('normal: compact ? 18 : 36') && themeSnowSource.includes('heavy: compact ? 36 : 64'), 'snow density controls the flake count on desktop and mobile');
  assert.ok(themeSnowSource.includes('renderKey') && themeSnowSource.includes('currentThemeFromDom()'), 'snow rebuilds when snow color or density changes');

  // CSS: tokens, override blocks, theme card and compact density.
  for (const token of ['--primary-soft-strong', '--accent-border', '--accent-ring', '--accent-focus', '--accent-shadow', '--accent-text', '--accent-on-soft', '--accent-hover-1', '--accent-hover-2', '--surface-1', '--surface-strong-2', '--login-1', '--sidebar-1', '--modal-1', '--body-glow-1', '--btn-hover', '--topbar-bg', '--well', '--radius-modal', '--radius-login', '--radius-brand', '--radius-nav', '--snow-core', '--snow-mid', '--snow-edge', '--snow-glow', '--snow-glyph', '--snow-glyph-glow']) {
    assert.ok(stylesSource.includes(`${token}:`), `theme CSS token defined: ${token}`);
  }
  for (const block of ['html[data-accent="violet"]', 'html[data-accent="emerald"]', 'html[data-accent="rose"]', 'html[data-accent="amber"]', 'html[data-accent="cyan"]', 'html[data-accent="red"]', 'html[data-bg="obsidian"]', 'html[data-bg="violet"]', 'html[data-bg="ocean"]', 'html[data-radius="soft"]', 'html[data-radius="square"]', 'html[data-snow="gold"]', 'html[data-snow="purple"]', 'html[data-snow="cyan"]', 'html[data-snow="off"] .snow-layer', 'html[data-density="compact"]']) {
    assert.ok(stylesSource.includes(block), `theme CSS block exists: ${block}`);
  }
  assert.ok(stylesSource.includes('background: var(--btn-hover);') && stylesSource.includes('border-color: var(--accent-border);') && stylesSource.includes('box-shadow: 0 0 0 3px var(--accent-focus);'), 'buttons, active nav and focused inputs follow the accent tokens');
  assert.ok(stylesSource.includes('.stat-card-btn.active {\n  border-color: var(--accent-ring);') && stylesSource.includes('.nav-item.active {') && stylesSource.includes('background: linear-gradient(135deg, var(--primary-soft-strong), var(--primary-soft));'), 'selected summary cards and nav item use accent borders');
  assert.ok(stylesSource.includes('.theme-card {') && stylesSource.includes('.theme-grid {') && stylesSource.includes('.theme-live-badge {') && stylesSource.includes('.theme-choice-body {'), 'theme card layout styles exist');
  assert.ok(stylesSource.includes('.theme-choice input[type="radio"]') && stylesSource.includes('.theme-choice input:checked + .theme-choice-body {\n  border-color: var(--accent-ring);'), 'theme choices are custom radios with accent-bordered selected state');
  assert.ok(stylesSource.includes('.theme-swatch {') && stylesSource.includes('.theme-swatch-snow.is-off::after') && stylesSource.includes('.theme-radius-preview[data-radius="square"]') && stylesSource.includes('.theme-density-preview[data-density="compact"]') && stylesSource.includes('.theme-density-dots[data-density="light"]'), 'theme choice previews exist for every group');
  assert.ok(stylesSource.includes('.theme-options-radius {\n  display: grid;') && stylesSource.includes('.theme-options-density {\n  display: grid;') && stylesSource.includes('.theme-save-hint {'), 'theme option layouts and save hint exist');
  assert.ok(stylesSource.includes('html[data-density="compact"] .card-body {') && stylesSource.includes('html[data-density="compact"] .table td {') && stylesSource.includes('@media (min-width: 901px) {\n  html[data-density="compact"] .topbar {'), 'compact density tightens spacing without overriding mobile paddings');
  assert.ok(indexHtml.includes('data-accent="blue" data-bg="midnight" data-radius="rounded" data-density="comfortable" data-snow="white" data-snow-density="normal"'), 'html element ships with default theme attributes');
  assert.ok(indexHtml.includes('assets/styles.css?v=19'), 'styles remain cache-busted with their batch 21 version');
  assert.ok(!/\.theme-group[^{]*\{[^}]*background:\s*#[0-9a-f]{3,8}/i.test(stylesSource), 'theme groups use themed surface tokens');

  // Batch 22: one unified public panel port; HTTPS disables IP sign-in completely
  // (its cache-busts are superseded by batch 23 below).
  // Batch 23: login/activation UI + removed inbounds page description.
  assert.ok(indexHtml.includes('assets/styles.css?v=19') && indexHtml.includes('assets/app.js?v=23') && indexHtml.includes('assets/i18n.js?v=21'), 'batch 23 cache-busts app and i18n');
  assert.equal(appSource.includes('id="a-https-port"'), false, 'the separate HTTPS port field is removed from the access form');
  assert.equal(appSource.includes("form.querySelector('#a-https-port')"), false, 'submitAccessForm no longer reads an HTTPS port');
  assert.ok(appSource.includes('httpsExample') && appSource.includes('panelPort !== 443'), 'the access guide example reflects the unified panel port');
  const accessRenderStart = appSource.indexOf('function renderAccess(data)');
  const accessRenderEnd = appSource.indexOf('async function submitAccessForm(form)', accessRenderStart);
  assert.ok(accessRenderStart > 0 && accessRenderEnd > accessRenderStart, 'renderAccess found');
  const accessRenderSource = appSource.slice(accessRenderStart, accessRenderEnd);
  assert.ok(accessRenderSource.includes('id="a-login-mode"') && accessRenderSource.includes('data-role="login-mode-hint"'), 'access form includes the login-mode select and hint');
  assert.ok(accessRenderSource.includes("const loginMode = sslChecked ? 'domain' : (a.loginMode || 'both')") && accessRenderSource.includes('const loginModeDisabled = (!canWrite || sslChecked)'), 'the access form renders domain-only login while HTTPS is checked');
  const syncStart = appSource.indexOf('function syncAccessLoginModeForSsl(form)');
  const syncEnd = appSource.indexOf('function syncAccessSslFromDomain(form)', syncStart);
  const syncSource = appSource.slice(syncStart, syncEnd);
  assert.ok(syncStart > 0 && syncEnd > syncStart && syncSource.includes("loginSelect.value = 'domain'") && syncSource.includes('loginSelect.disabled = true'), 'checking SSL locks login to domain-only');
  assert.ok(syncSource.includes('loginSelect.disabled = false'), 'unchecking SSL unlocks the login mode');
  const accessSubmitStart = appSource.indexOf('async function submitAccessForm(form)');
  const submitAccessSource = appSource.slice(accessSubmitStart, appSource.indexOf('function renderSettings(', accessSubmitStart));
  assert.equal(submitAccessSource.includes('httpsPort'), false, 'submitAccessForm sends no separate HTTPS port');
  assert.equal(submitAccessSource.includes('invalid_https_port'), false);
  assert.ok(submitAccessSource.includes("const loginMode = sslEnabled ? 'domain' :") && submitAccessSource.includes("api('PUT', '/api/settings/access', { body: { domain, publicIp, sslEnabled, loginMode } })"), 'submitAccessForm forces domain-only under SSL and sends the unified access payload');
  const settingsStart2 = appSource.indexOf('function renderSettings(data)');
  const settingsEnd2 = appSource.indexOf('function generateRandomBasePath()', settingsStart2);
  assert.ok(settingsStart2 > 0 && settingsEnd2 > settingsStart2, 'renderSettings found for batch 22');
  const settingsSource2 = appSource.slice(settingsStart2, settingsEnd2);
  assert.ok(settingsSource2.includes('const sslActive = Boolean(data.sslActive);') && settingsSource2.includes('panelPortHint') && settingsSource2.includes('panelAddressNote'), 'Settings tailors the port hint/note to whether HTTPS is active');
  const addrSubmitStart = appSource.indexOf('async function submitPanelAddressForm(form)');
  const addrSubmitEnd = appSource.indexOf('async function submitOwnerCredentials(form)', addrSubmitStart);
  assert.ok(addrSubmitStart > 0 && addrSubmitEnd > addrSubmitStart, 'submitPanelAddressForm found for batch 22');
  const addrSubmitSource = appSource.slice(addrSubmitStart, addrSubmitEnd);
  assert.ok(addrSubmitSource.includes('const sslActive = Boolean(state.page.settings && state.page.settings.sslActive);') && addrSubmitSource.includes('(sslActive || panelPort !== 443)'), '443 is accepted only while HTTPS is active');
  assert.ok(addrSubmitSource.includes('پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.'), 'client message reflects the SSL-active port rule');
  // Server-side: unified port helpers, IP login rejection and the disable guard.
  assert.ok(serverAppSource.includes('_sslProxyActive(settings') && serverAppSource.includes('_extraReservedPorts(settings') && serverAppSource.includes("'login_host_not_allowed'"), 'server gates the listener move and IP login rejection');
  assert.ok(serverAppSource.includes('effectiveLoginMode(this.state.settings)') && serverAppSource.includes('effectiveLoginMode(state.settings)'), 'meta and login host restriction use the effective (SSL-aware) login mode');
  assert.ok(serverAppSource.includes("'panel_port_change_required'") && serverAppSource.includes("'internal_port_unavailable'"), 'server exposes the new HTTPS disable and internal-port errors');
  // SSL helper signature is unchanged; the installer migrates state and applies internal + public port.
  const helperSource = fs.readFileSync(path.join(__dirname, '..', 'bin', 'proxygate-ssl'), 'utf8');
  assert.ok(helperSource.includes('validate_https_port()') && helperSource.includes('raw_https_port="${3:-443}"') && helperSource.includes('https_port ${https_port}') && helperSource.includes('auto_https disable_redirects') && helperSource.includes('redir https://${domain}:${https_port}{uri} permanent'), 'SSL helper renders an alternate-port Caddyfile with an HTTP redirect');
  assert.ok(helperSource.includes('wait_caddy_active()') && helperSource.includes('systemctl reset-failed') && helperSource.includes('systemctl is-failed --quiet'), 'SSL helper verifies Caddy stays active and reports failed starts');
  const installSource = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'install.sh'), 'utf8');
  assert.ok(installSource.includes('migrate_state()') && installSource.includes('mark_ssl_applied()'), 'installer migrates legacy state and records the applied SSL layout');
  assert.ok(installSource.includes('"$HELPER_PATH" apply "$actual_domain" "$actual_internal_port" "$PANEL_PORT"'), 'installer applies HTTPS using the internal loopback port and unified public panel port');
  assert.equal(installSource.includes('actual_https_port="$(state_get "settings.httpsPort")"'), false, 'installer no longer reads a separate HTTPS port from state');

  // Placeholder patterns keep surrounding whitespace and translate captured fragments.
  assert.equal(i18n.translate('  داشبورد \n'), '  Dashboard \n');
  assert.equal(i18n.translate('ویرایش کاربر «علی»'), 'Edit user "علی"');
  assert.equal(i18n.translate('کاربر 5'), 'User 5');
  assert.equal(i18n.translate('افزودن کاربر پروکسی — test'), 'Add proxy user — test');
  assert.equal(i18n.translate('مصرف فعلی: 5 KB از 10 KB (باقی‌مانده 5 KB)'), 'Current usage: 5 KB of 10 KB (remaining 5 KB)');
  assert.equal(i18n.translate('محدودیت‌ها: 10 KB'), 'Limits: 10 KB');
  assert.equal(i18n.translate('هنوز کاربری برای این اینباند ساخته نشده است. برای شروع، «افزودن کاربر» را بزنید.'),
    'No user has been created for this inbound yet. To get started, click "Add user".');
  assert.equal(i18n.translate('2 فعال از 5'), '2 active of 5');
  assert.equal(i18n.translate('رمز 12 حرفی رندوم ساخته شد و در کادر تکرار هم قرار گرفت.'), 'Random 12-character password generated and copied into the confirmation field.');
  assert.equal(i18n.translate('رمز 12 حرفی رندوم ساخته شد.'), 'Random 12-character password generated.');
  assert.equal(
    i18n.translate('مصرف ترافیک کاربر «pgqkb2n8j» صفر شود؟ برای اعمال این تغییر، موتور این اینباند لحظه‌ای متوقف و دوباره اجرا می‌شود و اتصال‌های فعال کاربر قطع می‌شوند.'),
    'Reset the traffic usage of user "pgqkb2n8j"? To apply this change, this inbound\'s engine will be briefly stopped and restarted and the user\'s active connections will be disconnected.',
  );
  assert.equal(
    i18n.translate('کاربر «pgqkb2n8j» برای همیشه از این اینباند حذف شود؟ لینک اتصال او از کار می‌افتد و این عملیات قابل بازگشت نیست.'),
    'Should user "pgqkb2n8j" be permanently deleted from this inbound? Their connection link will stop working and this action cannot be undone.',
  );

  // Text without Persian is returned as-is; unknown Persian text is left untouched.
  assert.equal(i18n.translate('hello 123'), 'hello 123');
  assert.equal(i18n.translate('متن ناشناختهٔ آزمایشی'), 'متن ناشناختهٔ آزمایشی');

  // Switching back restores Persian.
  assert.equal(i18n.setLang('fa'), true);
  assert.equal(i18n.getLang(), 'fa');
  assert.equal(i18n.isEn(), false);
  assert.equal(i18n.lookup('10 کاربر پروکسی'), null);
});
