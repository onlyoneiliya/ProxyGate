'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const { domainToASCII } = require('node:url');

const MTPROTO_TRANSPORTS = ['tls', 'classic', 'secure'];
const DEFAULT_TLS_DOMAIN = 'google.com';
const TELEMT_USERNAME = 'proxygate';

function tomlString(value) {
  return JSON.stringify(String(value));
}

function normalizeDomain(value, { requireDot = true } = {}) {
  let input = String(value ?? '').trim().toLowerCase();
  if (!input) return '';
  if (input.startsWith('http://') || input.startsWith('https://') || input.includes('/') || input.includes(':')) {
    throw new Error('دامنه باید فقط نام دامنه باشد؛ مثلاً panel.example.com');
  }
  input = input.replace(/\.+$/, '');
  if (!input) throw new Error('دامنه معتبر نیست.');
  const ascii = domainToASCII(input);
  if (!ascii || ascii.length > 253) throw new Error('دامنه معتبر نیست.');
  const labels = ascii.split('.');
  if (requireDot && labels.length < 2) throw new Error('دامنه باید کامل باشد؛ مثلاً panel.example.com');
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      throw new Error('دامنه معتبر نیست.');
    }
  }
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) throw new Error('پسوند دامنه معتبر نیست.');
  return ascii;
}

function normalizePublicIp(value) {
  let input = String(value ?? '').trim();
  if (!input) return '';
  if (input.startsWith('[') && input.endsWith(']')) input = input.slice(1, -1);
  const family = net.isIP(input);
  if (!family) throw new Error('آی‌پی عمومی معتبر نیست.');
  return input.toLowerCase();
}

function normalizeHost(value) {
  const input = String(value ?? '').trim();
  if (!input) return '';
  const bare = input.startsWith('[') && input.endsWith(']') ? input.slice(1, -1) : input;
  if (net.isIP(bare)) return bare.toLowerCase();
  return normalizeDomain(bare);
}

function generateMtprotoSecret() {
  return crypto.randomBytes(16).toString('hex');
}

function normalizeSecret(value) {
  const secret = String(value ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(secret)) throw new Error('سکرت MTProto باید دقیقاً ۳۲ کاراکتر هگز باشد.');
  return secret;
}

function normalizeTelegramChannel(value) {
  let input = String(value ?? '').trim();
  if (!input) return '';
  input = input.replace(/^https?:\/\//i, '').replace(/^(?:www\.)?(?:t\.me|telegram\.me)\//i, '');
  input = input.split(/[?#]/)[0].replace(/\/+$/, '');
  if (/^(?:\+|joinchat\/)/i.test(input)) {
    throw new Error('فقط کانال عمومی قابل ثبت است؛ لینک دعوت خصوصی پشتیبانی نمی‌شود.');
  }
  if (/^(?:s|c)\//i.test(input)) {
    if (/^s\//i.test(input)) input = input.slice(2);
    else throw new Error('لینک کانال عمومی مثل t.me/channelname وارد کنید.');
  }
  input = input.replace(/^@/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{2,31}$/.test(input)) {
    throw new Error('شناسه کانال تلگرام معتبر نیست؛ مثلاً @my_channel یا https://t.me/my_channel');
  }
  return `@${input.toLowerCase()}`;
}

function telegramChannelUrl(channel) {
  if (!channel) return '';
  const name = channel.replace(/^@/, '');
  return `https://t.me/${name}`;
}

function normalizeAdTag(value) {
  const tag = String(value ?? '').trim().toLowerCase();
  if (!tag) return '';
  if (!/^[0-9a-f]{32}$/.test(tag)) throw new Error('Ad Tag باید دقیقاً ۳۲ کاراکتر هگز باشد (خروجی ربات @MTProxybot).');
  if (/^0{32}$/.test(tag)) throw new Error('Ad Tag همه‌صفر اثری ندارد؛ مقدار واقعی دریافتی از @MTProxybot را وارد کنید.');
  return tag;
}

/**
 * Telemt expects the raw 32-hex user secret in config.toml and derives the
 * public link prefixes itself (classic raw, secure "dd", FakeTLS "ee"+domain).
 *
 * @param {object} mtprotoOrInbound mtproto settings object (or an inbound that contains one)
 * @param {string} [secretOverride] per-user 32-hex secret; falls back to mtproto.secret
 */
function mtprotoPublicSecret(mtprotoOrInbound, secretOverride) {
  const cfg = mtprotoOrInbound && mtprotoOrInbound.mtproto ? mtprotoOrInbound.mtproto : (mtprotoOrInbound || {});
  const secret = String(secretOverride || cfg.secret || '').trim();
  if (!/^[0-9a-f]{32}$/.test(secret)) throw new Error('سکرت MTProto باید دقیقاً ۳۲ کاراکتر هگز باشد.');
  const transport = cfg.transport || 'tls';
  if (transport === 'classic') return secret;
  if (transport === 'secure') return `dd${secret}`;
  const domain = cfg.fakeTlsDomain || DEFAULT_TLS_DOMAIN;
  return `ee${secret}${Buffer.from(domain, 'ascii').toString('hex')}`;
}

/**
 * Builds the per-user connection links. Each proxy user owns a separate secret,
 * while host, port and transport settings belong to the inbound container.
 */
function mtprotoLinks(inbound, publicHost, secretOverride) {
  const host = String(inbound.publicHost || publicHost || '').trim();
  const cfg = inbound.mtproto || {};
  const secret = String(secretOverride || cfg.secret || '').trim();
  if (!host || !/^[0-9a-f]{32}$/.test(secret)) return { tg: '', tme: '' };
  const port = inbound.port;
  const secretParam = mtprotoPublicSecret({ ...cfg, secret });
  // tg:// links carry the bare host in a query string (IPv6 without brackets,
  // matching Telemt's own link output); the https://t.me form URL-encodes it.
  return {
    tg: `tg://proxy?server=${host}&port=${port}&secret=${secretParam}`,
    tme: `https://t.me/proxy?server=${encodeURIComponent(host)}&port=${port}&secret=${secretParam}`,
  };
}

/**
 * Builds Telemt's config.toml for an MTProto inbound. Every enabled proxy
 * user of the inbound becomes one `[access.users]` entry (username = secret).
 */
function buildTelemtConfig(inbound, { publicHost = '', users = null } = {}) {
  if (!inbound || inbound.protocol !== 'mtproto') throw new Error('inbound is not MTProto');
  const mt = inbound.mtproto;
  const rawUsers = Array.isArray(users) ? users : (Array.isArray(inbound.users) ? inbound.users : []);
  const activeUsers = [];
  const seen = new Set();
  for (const user of rawUsers) {
    if (!user || user.enabled === false) continue;
    const username = String(user.username || '').trim();
    const secret = String(user.secret || '').trim().toLowerCase();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(username) || !/^[0-9a-f]{32}$/.test(secret)) continue;
    if (seen.has(username)) continue;
    seen.add(username);
    const quota = Number(user.dataLimitBytes);
    const dataLimitBytes = Number.isInteger(quota) && quota > 0 ? quota : 0;
    let expiresAt = '';
    if (typeof user.expiresAt === 'string' && user.expiresAt) {
      const ms = Date.parse(user.expiresAt);
      if (Number.isFinite(ms)) expiresAt = new Date(ms).toISOString();
    }
    const maxUnique = Number(user.maxUsers);
    const maxUsers = Number.isInteger(maxUnique) && maxUnique > 0 ? maxUnique : 0;
    activeUsers.push({ username, secret, dataLimitBytes, expiresAt, maxUsers });
  }
  if (activeUsers.length === 0) {
    throw new Error('هیچ کاربر فعال MTProto برای ساخت تنظیمات Telemt وجود ندارد.');
  }
  const transport = mt.transport || 'tls';
  const domain = mt.fakeTlsDomain || DEFAULT_TLS_DOMAIN;
  const prefer = mt.preferIp === 'ipv6' ? 6 : 4;
  const lines = [];
  lines.push('# Generated by ProxyGate. Changes made here are overwritten by the panel.');
  lines.push('[general]');
  lines.push('use_middle_proxy = true');
  if (mt.adTag) lines.push(`ad_tag = ${tomlString(mt.adTag)}`);
  lines.push('log_level = "normal"');
  // Durable per-user quota counters live next to telemt.toml (engine cwd).
  lines.push('quota_state_path = "telemt.limit.json"');
  lines.push('');
  lines.push('[general.modes]');
  lines.push(`classic = ${transport === 'classic' ? 'true' : 'false'}`);
  lines.push(`secure = ${transport === 'secure' ? 'true' : 'false'}`);
  lines.push(`tls = ${transport === 'tls' ? 'true' : 'false'}`);
  lines.push('');
  lines.push('[general.links]');
  lines.push('show = "*"');
  const linkHost = String(inbound.publicHost || publicHost || '').trim();
  if (linkHost) {
    lines.push(`public_host = ${tomlString(linkHost)}`);
    lines.push(`public_port = ${Number(inbound.port)}`);
  }
  lines.push('');
  lines.push('[server]');
  lines.push(`port = ${Number(inbound.port)}`);
  lines.push('');
  // Explicit listener so the panel's chosen listen address (e.g. 0.0.0.0,
  // ::, or a specific interface IP) is honored instead of Telemt's defaults.
  lines.push('[[server.listeners]]');
  lines.push(`ip = ${tomlString(inbound.listenHost || '0.0.0.0')}`);
  lines.push(`port = ${Number(inbound.port)}`);
  lines.push('');
  lines.push('[server.api]');
  lines.push('enabled = false');
  lines.push('');
  lines.push('[censorship]');
  lines.push(`tls_domain = ${tomlString(domain)}`);
  lines.push('mask = true');
  lines.push(`tls_emulation = ${transport === 'tls' ? 'true' : 'false'}`);
  lines.push('tls_front_dir = "tlsfront"');
  lines.push('');
  lines.push('[network]');
  lines.push('ipv4 = true');
  lines.push(`ipv6 = ${prefer === 6 ? 'true' : 'false'}`);
  lines.push(`prefer = ${prefer}`);
  lines.push('');
  lines.push('[access.users]');
  for (const user of activeUsers) {
    lines.push(`${tomlString(user.username)} = ${tomlString(user.secret)}`);
  }
  lines.push('');
  // Per-user limits are enforced natively by Telemt. Tables are emitted only
  // when at least one active user carries the corresponding limit.
  const expirations = activeUsers.filter((user) => user.expiresAt);
  if (expirations.length > 0) {
    lines.push('[access.user_expirations]');
    for (const user of expirations) lines.push(`${tomlString(user.username)} = ${tomlString(user.expiresAt)}`);
    lines.push('');
  }
  const quotas = activeUsers.filter((user) => user.dataLimitBytes > 0);
  if (quotas.length > 0) {
    lines.push('[access.user_data_quota]');
    for (const user of quotas) lines.push(`${tomlString(user.username)} = ${user.dataLimitBytes}`);
    lines.push('');
  }
  const ipLimits = activeUsers.filter((user) => user.maxUsers > 0);
  if (ipLimits.length > 0) {
    lines.push('[access.user_max_unique_ips]');
    for (const user of ipLimits) lines.push(`${tomlString(user.username)} = ${user.maxUsers}`);
    lines.push('');
  }
  if (inbound.mode === 'tunnel' && inbound.upstream) {
    const up = inbound.upstream;
    lines.push('# Outbound tunnel: Telemt routes its outbound connections through this SOCKS5 proxy.');
    lines.push('[[upstreams]]');
    lines.push('type = "socks5"');
    lines.push(`address = ${tomlString(`${up.host.includes(':') ? `[${up.host}]` : up.host}:${up.port}`)}`);
    if (up.username) lines.push(`username = ${tomlString(up.username)}`);
    if (up.password) lines.push(`password = ${tomlString(up.password)}`);
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = {
  MTPROTO_TRANSPORTS,
  DEFAULT_TLS_DOMAIN,
  TELEMT_USERNAME,
  tomlString,
  normalizeDomain,
  normalizePublicIp,
  normalizeHost,
  generateMtprotoSecret,
  normalizeSecret,
  normalizeTelegramChannel,
  telegramChannelUrl,
  normalizeAdTag,
  mtprotoPublicSecret,
  mtprotoLinks,
  buildTelemtConfig,
};
