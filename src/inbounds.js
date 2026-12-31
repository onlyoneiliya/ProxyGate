'use strict';

const net = require('node:net');
const {
  HttpError,
  nowIso,
  generateId,
  generatePassword,
  randomString,
  isPlainObject,
  cleanString,
  toInt,
  bindAddressForUrl,
} = require('./util');
const { can } = require('./auth');
const {
  MTPROTO_TRANSPORTS,
  DEFAULT_TLS_DOMAIN,
  TELEMT_USERNAME,
  normalizeDomain,
  normalizeHost,
  generateMtprotoSecret,
  normalizeSecret,
  normalizeTelegramChannel,
  telegramChannelUrl,
  normalizeAdTag,
  mtprotoLinks,
} = require('./mtproto');

const DEFAULT_MAX_PROXY_USERS = 200;
// Backward-compatible alias for the default per-inbound proxy-user cap.
const MAX_PROXY_USERS = DEFAULT_MAX_PROXY_USERS;
const MAX_INBOUND_PROXY_USERS = 10000;
const MAX_USER_DEVICES = 1000;
const MIN_EXPIRES_YEAR = 2000;
const MAX_EXPIRES_YEAR = 2200;
const GIB = 1024 * 1024 * 1024;
const MAX_DATA_LIMIT_BYTES = 1024 * 1024 * 1024 * 1024 * 1024; // 1 PiB
const SOCKS_USERNAME_RE = /^[A-Za-z0-9._-]{1,64}$/;
const TELEMT_USERNAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const USERNAME_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

function validatePort(value, label = 'پورت') {
  const port = toInt(value, NaN);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new HttpError(400, `${label} باید عددی بین ۱ تا ۶۵۵۳۵ باشد.`, 'invalid_port');
  }
  return port;
}

function validateListenHost(value) {
  let host = String(value ?? '0.0.0.0').trim();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) host = '0.0.0.0';
  if (!net.isIP(host)) {
    throw new HttpError(400, 'آدرس شنود باید یک IP معتبر باشد؛ مثلاً 0.0.0.0 یا ::', 'invalid_listen_host');
  }
  return host.toLowerCase();
}

function hasControlChars(value) {
  return /[\u0000-\u001f\u007f]/.test(value);
}

function sanitizeUpstream(raw, protocol) {
  const input = isPlainObject(raw) ? raw : {};
  const type = String(input.type || 'socks5').toLowerCase();
  if (!['socks5', 'http'].includes(type)) {
    throw new HttpError(400, 'نوع اوتباند باید socks5 یا http باشد.', 'invalid_upstream');
  }
  if (protocol === 'mtproto' && type !== 'socks5') {
    throw new HttpError(400, 'برای تانل MTProto فقط اوتباند SOCKS5 پشتیبانی می‌شود.', 'invalid_upstream');
  }
  let host;
  try {
    host = normalizeHost(input.host);
  } catch {
    host = '';
  }
  if (!host) throw new HttpError(400, 'آدرس اوتباند (تانل) را وارد کنید.', 'invalid_upstream');
  const port = validatePort(input.port, 'پورت اوتباند');
  const username = cleanString(input.username, 128);
  const password = String(input.password ?? '').slice(0, 256);
  if (hasControlChars(username) || hasControlChars(password)) {
    throw new HttpError(400, 'نام کاربری یا رمز اوتباند کاراکتر غیرمجاز دارد.', 'invalid_upstream');
  }
  if (password && !username) {
    throw new HttpError(400, 'برای رمز اوتباند، نام کاربری آن را هم وارد کنید.', 'invalid_upstream');
  }
  return { type, host, port, username, password };
}

// ------------------------------------------------------- limits validation

function validateMaxProxyUsers(value, { fallback = DEFAULT_MAX_PROXY_USERS } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = toInt(value, NaN);
  if (!Number.isInteger(n) || n < 1 || n > MAX_INBOUND_PROXY_USERS) {
    throw new HttpError(
      400,
      `حداکثر تعداد کاربران پروکسی اینباند باید عددی بین ۱ تا ${MAX_INBOUND_PROXY_USERS} باشد.`,
      'invalid_max_proxy_users',
    );
  }
  return n;
}

/** Traffic quota in bytes; 0 (or empty) means unlimited. */
function normalizeDataLimitBytes(value) {
  if (value === undefined || value === null || value === '') return 0;
  const n = toInt(value, NaN);
  if (!Number.isInteger(n) || n < 0 || n > MAX_DATA_LIMIT_BYTES) {
    throw new HttpError(
      400,
      'محدودیت حجم مصرفی باید عدد صحیح و نامنفی بر حسب بایت باشد (۰ = نامحدود).',
      'invalid_data_limit',
    );
  }
  return n;
}

/** Traffic quota expressed in GiB (the panel UI unit); 0 (or empty) means unlimited. */
function normalizeDataLimitGb(value) {
  if (value === undefined || value === null || value === '') return 0;
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '') return 0;
  const gb = typeof raw === 'boolean' ? NaN : Number(raw);
  if (!Number.isFinite(gb) || gb < 0) {
    throw new HttpError(
      400,
      'محدودیت حجم مصرفی باید عددی نامنفی بر حسب گیگابایت باشد (خالی یا ۰ = نامحدود).',
      'invalid_data_limit',
    );
  }
  if (gb > MAX_DATA_LIMIT_BYTES / GIB) {
    throw new HttpError(400, 'محدودیت حجم مصرفی بیش از حد مجاز است.', 'invalid_data_limit');
  }
  if (gb === 0) return 0;
  return Math.min(MAX_DATA_LIMIT_BYTES, Math.max(1, Math.round(gb * GIB)));
}

/** Expiry timestamp; null/empty clears it. Stored as an ISO-8601 UTC string. */
function normalizeExpiresAt(value) {
  if (value === undefined || value === null || value === '') return null;
  let ms;
  if (typeof value === 'number') ms = value;
  else if (typeof value === 'string') ms = Date.parse(value.trim());
  else ms = NaN;
  if (!Number.isFinite(ms)) {
    throw new HttpError(400, 'تاریخ و ساعت انقضای کاربر معتبر نیست.', 'invalid_expires_at');
  }
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  if (!Number.isFinite(year) || year < MIN_EXPIRES_YEAR || year > MAX_EXPIRES_YEAR) {
    throw new HttpError(400, `سال تاریخ انقضا باید بین ${MIN_EXPIRES_YEAR} تا ${MAX_EXPIRES_YEAR} باشد.`, 'invalid_expires_at');
  }
  return date.toISOString();
}

/** Max concurrent unique client IPs per proxy user; 0 (or empty) means unlimited. */
function normalizeMaxUserDevices(value) {
  if (value === undefined || value === null || value === '') return 0;
  const n = toInt(value, NaN);
  if (!Number.isInteger(n) || n < 0 || n > MAX_USER_DEVICES) {
    throw new HttpError(
      400,
      `حداکثر تعداد کاربر همزمان باید عددی بین ۰ تا ${MAX_USER_DEVICES} باشد (۰ = نامحدود).`,
      'invalid_max_users',
    );
  }
  return n;
}

/** Returns 'expired', 'quota' or '' when the proxy user is currently allowed. */
function proxyUserBlockReason(user, nowMs = Date.now()) {
  if (!user || typeof user !== 'object') return '';
  if (user.expiresAt) {
    const expires = Date.parse(String(user.expiresAt));
    if (Number.isFinite(expires) && nowMs >= expires) return 'expired';
  }
  const limit = toInt(user.dataLimitBytes, 0);
  const used = Math.max(0, toInt(user.usedBytes, 0));
  if (Number.isInteger(limit) && limit > 0 && used >= limit) return 'quota';
  return '';
}

/** Copies any provided limit fields from API input onto target. */
function applyProxyUserLimitInput(target, input = {}) {
  if (!isPlainObject(input)) return target;
  if (input.dataLimitBytes !== undefined) {
    target.dataLimitBytes = normalizeDataLimitBytes(input.dataLimitBytes);
  } else if (input.dataLimitGB !== undefined) {
    target.dataLimitBytes = normalizeDataLimitGb(input.dataLimitGB);
  }
  if (input.expiresAt !== undefined) target.expiresAt = normalizeExpiresAt(input.expiresAt);
  if (input.maxUsers !== undefined) target.maxUsers = normalizeMaxUserDevices(input.maxUsers);
  return target;
}

function sanitizeStoredLimit(value) {
  const limit = toInt(value.dataLimitBytes, 0);
  const dataLimitBytes = Number.isInteger(limit) && limit > 0 && limit <= MAX_DATA_LIMIT_BYTES ? limit : 0;
  const used = toInt(value.usedBytes, 0);
  const usedBytes = Number.isInteger(used) && used > 0 ? used : 0;
  let expiresAt = null;
  if (typeof value.expiresAt === 'string' && value.expiresAt) {
    const ms = Date.parse(value.expiresAt);
    if (Number.isFinite(ms)) {
      const date = new Date(ms);
      const year = date.getUTCFullYear();
      if (year >= MIN_EXPIRES_YEAR && year <= MAX_EXPIRES_YEAR) expiresAt = date.toISOString();
    }
  }
  const maxRaw = toInt(value.maxUsers, 0);
  const maxUsers = Number.isInteger(maxRaw) && maxRaw > 0 && maxRaw <= MAX_USER_DEVICES ? maxRaw : 0;
  return { dataLimitBytes, usedBytes, expiresAt, maxUsers };
}

function emptyLimitFields() {
  return { dataLimitBytes: 0, usedBytes: 0, expiresAt: null, maxUsers: 0 };
}

/**
 * MTProto container settings. Inbounds never carry a user secret: each proxy
 * user created under the inbound owns its own secret (see createProxyUser).
 */
function sanitizeMtproto(raw, existing) {
  const input = isPlainObject(raw) ? raw : {};
  const prev = existing && existing.mtproto ? existing.mtproto : {};
  const transport = String(input.transport ?? prev.transport ?? 'tls').toLowerCase();
  if (!MTPROTO_TRANSPORTS.includes(transport)) {
    throw new HttpError(400, 'حالت انتقال MTProto معتبر نیست.', 'invalid_mtproto');
  }
  let fakeTlsDomain;
  try {
    fakeTlsDomain = normalizeDomain(input.fakeTlsDomain ?? prev.fakeTlsDomain ?? DEFAULT_TLS_DOMAIN);
  } catch (err) {
    throw new HttpError(400, `دامنه FakeTLS معتبر نیست: ${err.message}`, 'invalid_mtproto');
  }
  let channel = '';
  try {
    channel = normalizeTelegramChannel(input.channel ?? prev.channel ?? '');
  } catch (err) {
    throw new HttpError(400, err.message, 'invalid_mtproto');
  }
  let adTag = '';
  try {
    adTag = normalizeAdTag(input.adTag ?? prev.adTag ?? '');
  } catch (err) {
    throw new HttpError(400, err.message, 'invalid_mtproto');
  }
  if (adTag && !channel) {
    throw new HttpError(400, 'برای فعال‌سازی Ad Tag، شناسه یا لینک کانال تلگرام را هم وارد کنید.', 'invalid_mtproto');
  }
  const preferIp = (input.preferIp ?? prev.preferIp ?? 'ipv4') === 'ipv6' ? 'ipv6' : 'ipv4';
  return { transport, fakeTlsDomain, channel, adTag, preferIp };
}

/**
 * Normalizes a create/update payload into the stored container shape. Throws
 * HttpError with a user-facing Persian message for every invalid field.
 * Proxy users (credentials) are managed separately via the helpers below and
 * carried over untouched when an inbound is edited.
 */
function normalizeInbound(raw, { existing = null } = {}) {
  const input = isPlainObject(raw) ? raw : {};
  if (existing && input.protocol !== undefined && input.protocol !== existing.protocol) {
    throw new HttpError(400, 'پروتکل اینباند پس از ساخت قابل تغییر نیست؛ یک اینباند جدید بسازید.', 'protocol_immutable');
  }
  const protocol = existing ? existing.protocol : String(input.protocol || '').toLowerCase();
  if (!['socks5', 'mtproto'].includes(protocol)) {
    throw new HttpError(400, 'پروتکل باید socks5 یا mtproto باشد.', 'invalid_protocol');
  }
  const name = cleanString(input.name !== undefined ? input.name : existing ? existing.name : '', 48);
  if (!name) throw new HttpError(400, 'نام اینباند را وارد کنید.', 'invalid_name');

  const listenHost = validateListenHost(input.listenHost !== undefined ? input.listenHost : existing ? existing.listenHost : '0.0.0.0');
  const port = validatePort(input.port !== undefined ? input.port : existing ? existing.port : '', 'پورت اینباند');

  let publicHost = '';
  if (input.publicHost !== undefined) {
    try {
      publicHost = normalizeHost(input.publicHost);
    } catch (err) {
      throw new HttpError(400, `آدرس عمومی اینباند معتبر نیست: ${err.message}`, 'invalid_public_host');
    }
  } else {
    publicHost = existing ? existing.publicHost || '' : '';
  }

  const mode = String(input.mode !== undefined ? input.mode : existing ? existing.mode : 'direct').toLowerCase();
  if (!['direct', 'tunnel'].includes(mode)) {
    throw new HttpError(400, 'حالت اتصال باید direct یا tunnel باشد.', 'invalid_mode');
  }
  const enabled = input.enabled === undefined ? (existing ? Boolean(existing.enabled) : true) : Boolean(input.enabled);

  const upstream = mode === 'tunnel' ? sanitizeUpstream(input.upstream !== undefined ? input.upstream : existing && existing.upstream, protocol) : null;
  // SOCKS5 listeners always authenticate clients against the inbound's proxy users.
  const socks5 = protocol === 'socks5' ? { auth: true } : null;
  const mtproto = protocol === 'mtproto' ? sanitizeMtproto(input.mtproto, existing) : null;
  const users = existing && Array.isArray(existing.users) ? existing.users.map((user) => ({ ...user })) : [];

  const existingMax = existing && existing.maxProxyUsers !== undefined ? existing.maxProxyUsers : undefined;
  let existingMaxValid = DEFAULT_MAX_PROXY_USERS;
  try {
    existingMaxValid = validateMaxProxyUsers(existingMax);
  } catch {
    existingMaxValid = DEFAULT_MAX_PROXY_USERS;
  }
  const maxProxyUsersInput = input.maxProxyUsers !== undefined ? input.maxProxyUsers : existingMax;
  const maxProxyUsers = validateMaxProxyUsers(maxProxyUsersInput, { fallback: existingMaxValid });
  if (maxProxyUsers < users.length) {
    throw new HttpError(
      400,
      `حداکثر تعداد کاربران پروکسی اینباند (${maxProxyUsers}) نمی‌تواند کمتر از تعداد کاربران فعلی (${users.length}) باشد.`,
      'max_proxy_users_too_low',
    );
  }

  const at = nowIso();
  return {
    id: existing ? existing.id : generateId('inb_', 8),
    name,
    protocol,
    enabled,
    listenHost,
    port,
    publicHost,
    mode,
    upstream,
    socks5,
    mtproto,
    users,
    maxProxyUsers,
    createdAt: existing ? existing.createdAt : at,
    updatedAt: at,
  };
}

// ------------------------------------------------------------ proxy users

function validateSocksUsername(value) {
  const username = String(value ?? '').trim();
  if (username.length > 64 || !SOCKS_USERNAME_RE.test(username)) {
    throw new HttpError(400, 'نام کاربری SOCKS5 باید ۱ تا ۶۴ کاراکتر و فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.', 'invalid_proxy_user');
  }
  return username;
}

function validateTelemtUsername(value) {
  const username = String(value ?? '').trim();
  if (username.length > 64 || !TELEMT_USERNAME_RE.test(username)) {
    throw new HttpError(400, 'شناسهٔ کاربر MTProto معتبر نیست.', 'invalid_proxy_user');
  }
  return username;
}

function validateSocksPassword(value) {
  const password = String(value ?? '');
  if (!password) {
    throw new HttpError(400, 'رمز عبور کاربر SOCKS5 نمی‌تواند خالی باشد.', 'invalid_proxy_user');
  }
  if (password.length > 128) {
    throw new HttpError(400, 'رمز عبور کاربر SOCKS5 حداکثر ۱۲۸ کاراکتر می‌تواند باشد.', 'invalid_proxy_user');
  }
  if (hasControlChars(password)) {
    throw new HttpError(400, 'رمز عبور کاربر SOCKS5 کاراکتر غیرمجاز دارد.', 'invalid_proxy_user');
  }
  return password;
}

function userLabel(value) {
  const label = cleanString(value, 48);
  if (hasControlChars(label)) {
    throw new HttpError(400, 'نام کاربر کاراکتر غیرمجاز دارد.', 'invalid_proxy_user');
  }
  return label;
}

/**
 * Display name for a proxy user: the custom name when set, otherwise the
 * username. Legacy auto-generated labels («کاربر N») also fall back to the
 * username so stored data never needs rewriting just for display.
 */
function proxyUserDisplayName(user) {
  const name = String((user && user.name) || '').trim();
  const username = String((user && user.username) || '').trim();
  if (name && !/^کاربر\s+[0-9۰-۹]+$/.test(name)) return name;
  return username || name;
}

function uniqueSocksUsername(inbound) {
  const taken = new Set((inbound.users || []).map((user) => user.username));
  for (let i = 0; i < 100; i += 1) {
    const candidate = `pg${randomString(7, USERNAME_ALPHABET)}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new HttpError(500, 'تولید نام کاربری یکتا ناموفق بود؛ دوباره تلاش کنید.', 'proxy_user_generation_failed');
}

function uniqueTelemtUsername(inbound) {
  const taken = new Set((inbound.users || []).map((user) => user.username));
  for (let i = 0; i < 100; i += 1) {
    const candidate = `pg_${randomString(8, USERNAME_ALPHABET)}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new HttpError(500, 'تولید شناسهٔ کاربر یکتا ناموفق بود؛ دوباره تلاش کنید.', 'proxy_user_generation_failed');
}

function uniqueMtprotoSecret(inbound) {
  const taken = new Set((inbound.users || []).map((user) => user.secret));
  for (let i = 0; i < 20; i += 1) {
    const candidate = generateMtprotoSecret();
    if (!taken.has(candidate)) return candidate;
  }
  throw new HttpError(500, 'تولید سکرت یکتا ناموفق بود؛ دوباره تلاش کنید.', 'proxy_user_generation_failed');
}

function ensureUsersArray(inbound) {
  if (!Array.isArray(inbound.users)) inbound.users = [];
  return inbound.users;
}

function normalizeSecretInput(value) {
  try {
    return normalizeSecret(value);
  } catch (err) {
    throw new HttpError(400, err.message, 'invalid_proxy_user');
  }
}

/**
 * Creates a new proxy user inside an inbound and returns it.
 * SOCKS5 users get their own username/password; MTProto users get a unique
 * Telemt username plus their own 32-hex secret. Empty fields are generated.
 */
function createProxyUser(inbound, raw = {}) {
  if (!inbound || !['socks5', 'mtproto'].includes(inbound.protocol)) {
    throw new HttpError(400, 'اینباند معتبر نیست.', 'invalid_inbound');
  }
  const users = ensureUsersArray(inbound);
  const maxUsers = validateMaxProxyUsers(inbound.maxProxyUsers, { fallback: DEFAULT_MAX_PROXY_USERS });
  if (users.length >= maxUsers) {
    throw new HttpError(400, `حداکثر ${maxUsers} کاربر پروکسی برای هر اینباند مجاز است.`, 'proxy_user_limit');
  }
  const input = isPlainObject(raw) ? raw : {};
  const at = nowIso();
  const labelInput = userLabel(input.name);
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  const limits = applyProxyUserLimitInput(emptyLimitFields(), input);
  let user;
  if (inbound.protocol === 'socks5') {
    let username;
    if (input.username !== undefined && input.username !== null && String(input.username).trim() !== '') {
      username = validateSocksUsername(input.username);
      if (users.some((item) => item.username === username)) {
        throw new HttpError(409, `نام کاربری «${username}» قبلاً در این اینباند استفاده شده است.`, 'proxy_user_conflict');
      }
    } else {
      username = uniqueSocksUsername(inbound);
    }
    const password = input.password !== undefined && input.password !== null && String(input.password) !== ''
      ? validateSocksPassword(input.password)
      : generatePassword(18);
    // When no display name is given, the username itself is shown in the panel.
    const name = labelInput || username;
    user = { id: generateId('pru_', 8), name, enabled, username, password, ...limits, createdAt: at, updatedAt: at };
  } else {
    let username;
    if (input.username !== undefined && input.username !== null && String(input.username).trim() !== '') {
      username = validateTelemtUsername(input.username);
      if (users.some((item) => item.username === username)) {
        throw new HttpError(409, 'این شناسهٔ کاربر MTProto قبلاً استفاده شده است.', 'proxy_user_conflict');
      }
    } else {
      username = uniqueTelemtUsername(inbound);
    }
    let secret;
    if (input.secret !== undefined && input.secret !== null && String(input.secret).trim() !== '') {
      secret = normalizeSecretInput(input.secret);
      if (users.some((item) => item.secret === secret)) {
        throw new HttpError(409, 'این سکرت MTProto قبلاً برای کاربر دیگری استفاده شده است.', 'proxy_user_conflict');
      }
    } else {
      secret = uniqueMtprotoSecret(inbound);
    }
    const name = labelInput || username;
    user = { id: generateId('pru_', 8), name, enabled, username, secret, ...limits, createdAt: at, updatedAt: at };
  }
  users.push(user);
  return user;
}

function findProxyUser(inbound, userId) {
  const users = Array.isArray(inbound.users) ? inbound.users : [];
  const index = users.findIndex((item) => item.id === userId);
  if (index === -1) {
    throw new HttpError(404, 'کاربر پروکسی مورد نظر پیدا نشد.', 'proxy_user_not_found');
  }
  return { index, user: users[index] };
}

/**
 * Updates a proxy user's label / enabled flag and (for SOCKS5) its optional
 * custom credentials. MTProto secrets are rotated via regenerateProxyUser.
 */
function updateProxyUser(inbound, userId, raw = {}) {
  const input = isPlainObject(raw) ? raw : {};
  const { index, user } = findProxyUser(inbound, userId);
  const next = { ...user };
  if (next.dataLimitBytes === undefined) next.dataLimitBytes = 0;
  if (next.usedBytes === undefined) next.usedBytes = 0;
  if (next.expiresAt === undefined) next.expiresAt = null;
  if (next.maxUsers === undefined) next.maxUsers = 0;
  applyProxyUserLimitInput(next, input);
  if (input.name !== undefined) next.name = userLabel(input.name);
  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  const users = inbound.users;
  if (inbound.protocol === 'socks5') {
    if (input.username !== undefined) {
      const username = validateSocksUsername(input.username);
      if (users.some((item) => item.id !== user.id && item.username === username)) {
        throw new HttpError(409, `نام کاربری «${username}» قبلاً در این اینباند استفاده شده است.`, 'proxy_user_conflict');
      }
      next.username = username;
    }
    if (input.password !== undefined && input.password !== null && String(input.password) !== '') {
      next.password = validateSocksPassword(input.password);
    }
  } else if (input.secret !== undefined && input.secret !== null && String(input.secret).trim() !== '') {
    const secret = normalizeSecretInput(input.secret);
    if (users.some((item) => item.id !== user.id && item.secret === secret)) {
      throw new HttpError(409, 'این سکرت MTProto قبلاً برای کاربر دیگری استفاده شده است.', 'proxy_user_conflict');
    }
    next.secret = secret;
  }
  // An empty display name always falls back to the (possibly updated) username.
  if (!next.name) next.name = next.username;
  next.updatedAt = nowIso();
  users[index] = next;
  return next;
}

/** Rotates the credential of one proxy user (SOCKS5 password / MTProto secret). */
function regenerateProxyUser(inbound, userId) {
  const { index, user } = findProxyUser(inbound, userId);
  const next = { ...user, updatedAt: nowIso() };
  if (inbound.protocol === 'socks5') next.password = generatePassword(18);
  else next.secret = uniqueMtprotoSecret(inbound);
  inbound.users[index] = next;
  return next;
}

function deleteProxyUser(inbound, userId) {
  const { index, user } = findProxyUser(inbound, userId);
  inbound.users.splice(index, 1);
  return user;
}

/** Zeroes the consumed-traffic counter of one proxy user (quota reset). */
function resetProxyUserUsage(inbound, userId) {
  const { index, user } = findProxyUser(inbound, userId);
  const next = { ...user, usedBytes: 0, updatedAt: nowIso() };
  inbound.users[index] = next;
  return next;
}

/** Users that are enabled and have complete credentials; drives engines. */
function activeProxyUsers(inbound) {
  if (!inbound || !Array.isArray(inbound.users)) return [];
  return inbound.users.filter((user) => {
    if (!user || user.enabled === false) return false;
    if (inbound.protocol === 'socks5') {
      return Boolean(user.username) && Boolean(user.password);
    }
    return Boolean(user.username) && /^[0-9a-f]{32}$/.test(String(user.secret || ''));
  });
}

/**
 * Effective cumulative usage for a proxy user. MTProto inbounds read the
 * durable counter maintained by Telemt (`telemt.limit.json`) when available;
 * everything else uses the counter stored on the user record.
 */
function effectiveUsageBytes(inbound, user, storedUsedBytes, mtprotoUsage) {
  if (inbound && inbound.protocol === 'mtproto' && isPlainObject(mtprotoUsage) && user) {
    const entry = mtprotoUsage[user.username];
    if (isPlainObject(entry)) {
      const fileUsed = toInt(entry.used_bytes !== undefined ? entry.used_bytes : entry.usedBytes, 0);
      if (Number.isInteger(fileUsed)) return Math.max(0, fileUsed);
    }
  }
  return storedUsedBytes;
}

function proxyUserCounts(inbound, { mtprotoUsage = null } = {}) {
  const users = inbound && Array.isArray(inbound.users) ? inbound.users : [];
  let blocked = 0;
  for (const user of users) {
    if (!isPlainObject(user)) continue;
    const stored = Math.max(0, toInt(user.usedBytes, 0));
    const usedBytes = effectiveUsageBytes(inbound, user, stored, mtprotoUsage);
    if (proxyUserBlockReason({ ...user, usedBytes }) !== '') blocked += 1;
  }
  return { total: users.length, enabled: activeProxyUsers(inbound).length, blocked };
}

/**
 * Upgrades a legacy inbound (credentials stored directly on the inbound) to
 * the container + proxy-users model. Idempotent and safe to call on every
 * load/save; legacy fields are removed afterwards.
 */
function migrateInbound(inbound) {
  if (!isPlainObject(inbound)) return inbound;
  const protocol = inbound.protocol;
  const at = inbound.createdAt || nowIso();
  const updatedAt = inbound.updatedAt || at;
  const maxRaw = toInt(inbound.maxProxyUsers, NaN);
  inbound.maxProxyUsers = Number.isInteger(maxRaw) && maxRaw >= 1 && maxRaw <= MAX_INBOUND_PROXY_USERS
    ? maxRaw
    : DEFAULT_MAX_PROXY_USERS;

  if (!Array.isArray(inbound.users)) {
    const legacyUsers = [];
    if (protocol === 'socks5') {
      const socks = isPlainObject(inbound.socks5) ? inbound.socks5 : {};
      const username = cleanString(socks.username, 64);
      const password = String(socks.password ?? '').slice(0, 128);
      if (socks.auth !== false && SOCKS_USERNAME_RE.test(username)) {
        legacyUsers.push({
          id: generateId('pru_', 8),
          name: 'کاربر اصلی',
          enabled: true,
          username,
          password: password && !hasControlChars(password) ? password : generatePassword(18),
          ...emptyLimitFields(),
          createdAt: at,
          updatedAt,
        });
      }
    } else if (protocol === 'mtproto') {
      const mt = isPlainObject(inbound.mtproto) ? inbound.mtproto : {};
      const secret = String(mt.secret || '').trim().toLowerCase();
      if (/^[0-9a-f]{32}$/.test(secret)) {
        legacyUsers.push({
          id: generateId('pru_', 8),
          name: 'کاربر اصلی',
          enabled: true,
          username: TELEMT_USERNAME,
          secret,
          ...emptyLimitFields(),
          createdAt: at,
          updatedAt,
        });
      }
    }
    inbound.users = legacyUsers;
  }

  const cleanUsers = [];
  const seenIds = new Set();
  const seenUsernames = new Set();
  const seenSecrets = new Set();
  for (const rawUser of inbound.users) {
    if (!isPlainObject(rawUser)) continue;
    let id = String(rawUser.id || '');
    if (!/^pru_[A-Za-z0-9]{4,32}$/.test(id) || seenIds.has(id)) id = generateId('pru_', 8);
    const rawName = cleanString(rawUser.name, 48);
    const name = rawName && !hasControlChars(rawName) ? rawName : 'کاربر';
    const enabled = rawUser.enabled === undefined ? true : Boolean(rawUser.enabled);
    const userCreatedAt = typeof rawUser.createdAt === 'string' && rawUser.createdAt ? rawUser.createdAt : at;
    const userUpdatedAt = typeof rawUser.updatedAt === 'string' && rawUser.updatedAt ? rawUser.updatedAt : userCreatedAt;
    if (protocol === 'socks5') {
      const username = String(rawUser.username ?? '').trim();
      if (username.length > 64 || !SOCKS_USERNAME_RE.test(username) || seenUsernames.has(username)) continue;
      let password = String(rawUser.password ?? '').slice(0, 128);
      if (!password || hasControlChars(password)) password = generatePassword(18);
      seenIds.add(id);
      seenUsernames.add(username);
      cleanUsers.push({ id, name, enabled, username, password, ...sanitizeStoredLimit(rawUser), createdAt: userCreatedAt, updatedAt: userUpdatedAt });
    } else if (protocol === 'mtproto') {
      const username = String(rawUser.username ?? '').trim();
      const secret = String(rawUser.secret || '').trim().toLowerCase();
      if (username.length > 64 || !TELEMT_USERNAME_RE.test(username) || seenUsernames.has(username)) continue;
      if (!/^[0-9a-f]{32}$/.test(secret) || seenSecrets.has(secret)) continue;
      seenIds.add(id);
      seenUsernames.add(username);
      seenSecrets.add(secret);
      cleanUsers.push({ id, name, enabled, username, secret, ...sanitizeStoredLimit(rawUser), createdAt: userCreatedAt, updatedAt: userUpdatedAt });
    }
  }
  inbound.users = cleanUsers;

  // Strip legacy credential fields from the container itself.
  if (protocol === 'socks5') {
    inbound.socks5 = { auth: true };
  } else if (protocol === 'mtproto' && isPlainObject(inbound.mtproto)) {
    delete inbound.mtproto.secret;
  }
  return inbound;
}

// ------------------------------------------------------------- share links

function assertNoPortConflict(inbounds, panelPort, candidate, extraReservedPorts = []) {
  const reserved = [panelPort, ...(Array.isArray(extraReservedPorts) ? extraReservedPorts : [extraReservedPorts])]
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
  if (reserved.includes(Number(candidate.port))) {
    throw new HttpError(409, `پورت ${candidate.port} برای خود پنل رزرو شده است.`, 'port_conflict');
  }
  const clash = inbounds.find((item) => item.id !== candidate.id && Number(item.port) === Number(candidate.port));
  if (clash) {
    throw new HttpError(409, `پورت ${candidate.port} قبلاً توسط اینباند «${clash.name}» استفاده شده است.`, 'port_conflict');
  }
}

function effectivePublicHost(inbound, settings) {
  return String(inbound.publicHost || settings.domain || settings.publicIp || '').trim();
}

const NO_PUBLIC_HOST_MESSAGE = 'آدرس عمومی (دامنه یا IP) هنوز تنظیم نشده است. از بخش «دسترسی و دامنه» آن را مشخص کنید.';
const AD_TAG_ACTIVE_NOTE = 'کانال تبلیغاتی از طریق Ad Tag فعال است.';
const AD_TAG_INACTIVE_NOTE = 'برای نمایش کانال در تلگرام باید Ad Tag را از ربات @MTProxybot بگیرید و در ویرایش اینباند وارد کنید.';

/** Container-level reachability info shared by every user of the inbound. */
function buildInboundShare(inbound, settings) {
  const host = effectivePublicHost(inbound, settings);
  const port = inbound.port;
  if (!host) {
    return { available: false, host: '', port, protocol: inbound.protocol, message: NO_PUBLIC_HOST_MESSAGE };
  }
  if (inbound.protocol === 'socks5') {
    return { available: true, host, port, protocol: 'socks5', auth: true };
  }
  const mt = inbound.mtproto || {};
  return {
    available: true,
    host,
    port,
    protocol: 'mtproto',
    transport: mt.transport,
    fakeTlsDomain: mt.fakeTlsDomain,
    channel: mt.channel || '',
    channelUrl: telegramChannelUrl(mt.channel),
    adTagActive: Boolean(mt.adTag),
    note: mt.adTag ? AD_TAG_ACTIVE_NOTE : AD_TAG_INACTIVE_NOTE,
  };
}

/** Connection details and links for one proxy user (never includes other users' secrets). */
function buildProxyUserLinks(inbound, user, settings) {
  const host = effectivePublicHost(inbound, settings);
  const port = inbound.port;
  if (!host) {
    return { available: false, host: '', port, protocol: inbound.protocol, message: NO_PUBLIC_HOST_MESSAGE };
  }
  const server = bindAddressForUrl(host);
  if (inbound.protocol === 'socks5') {
    const username = String(user.username || '');
    const password = String(user.password || '');
    const encUser = encodeURIComponent(username);
    const encPass = encodeURIComponent(password);
    const label = proxyUserDisplayName(user) || inbound.name;
    return {
      available: true,
      host,
      port,
      protocol: 'socks5',
      username,
      password,
      tg: `tg://socks?server=${host}&port=${port}&user=${encUser}&pass=${encPass}`,
      uri: `socks5://${encUser}:${encPass}@${server}:${port}#${encodeURIComponent(label)}`,
    };
  }
  const mt = inbound.mtproto || {};
  const links = mtprotoLinks(inbound, host, user.secret);
  return {
    available: true,
    host,
    port,
    protocol: 'mtproto',
    transport: mt.transport,
    fakeTlsDomain: mt.fakeTlsDomain,
    secret: user.secret,
    tg: links.tg,
    tme: links.tme,
    channel: mt.channel || '',
    channelUrl: telegramChannelUrl(mt.channel),
    adTagActive: Boolean(mt.adTag),
    note: mt.adTag ? AD_TAG_ACTIVE_NOTE : AD_TAG_INACTIVE_NOTE,
  };
}

function serializeProxyUser(inbound, user, { full = false, settings, mtprotoUsage = null, nowMs = Date.now() } = {}) {
  const limit = sanitizeStoredLimit(user);
  const usedBytes = effectiveUsageBytes(inbound, user, limit.usedBytes, mtprotoUsage);
  const expiresAt = limit.expiresAt;
  const blockReason = proxyUserBlockReason({ expiresAt, dataLimitBytes: limit.dataLimitBytes, usedBytes }, nowMs);
  const base = {
    id: user.id,
    name: user.name,
    enabled: Boolean(user.enabled),
    dataLimitBytes: limit.dataLimitBytes,
    usedBytes,
    remainingBytes: limit.dataLimitBytes > 0 ? Math.max(0, limit.dataLimitBytes - usedBytes) : null,
    expiresAt,
    maxUsers: limit.maxUsers,
    blocked: blockReason !== '',
    blockReason,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
  if (!full) return base;
  base.username = user.username;
  if (inbound.protocol === 'socks5') base.password = user.password;
  else base.secret = user.secret;
  base.links = buildProxyUserLinks(inbound, user, settings);
  return base;
}

function serializeInbound(inbound, { principal, settings, runtime, canViewSecrets = true, mtprotoUsage = null, nowMs = Date.now() }) {
  const full = canViewSecrets && can(principal.role, 'share.read');
  const users = Array.isArray(inbound.users) ? inbound.users : [];
  const maxRaw = toInt(inbound.maxProxyUsers, DEFAULT_MAX_PROXY_USERS);
  const maxProxyUsers = Number.isInteger(maxRaw) && maxRaw >= 1 && maxRaw <= MAX_INBOUND_PROXY_USERS ? maxRaw : DEFAULT_MAX_PROXY_USERS;
  const base = {
    id: inbound.id,
    name: inbound.name,
    protocol: inbound.protocol,
    enabled: Boolean(inbound.enabled),
    listenHost: inbound.listenHost,
    port: inbound.port,
    publicHost: inbound.publicHost || '',
    effectivePublicHost: effectivePublicHost(inbound, settings),
    mode: inbound.mode,
    maxProxyUsers,
    userCounts: proxyUserCounts(inbound, { mtprotoUsage }),
    users: users.map((user) => serializeProxyUser(inbound, user, { full, settings, mtprotoUsage, nowMs })),
    createdAt: inbound.createdAt,
    updatedAt: inbound.updatedAt,
  };
  if (full) {
    base.upstream = inbound.upstream ? { ...inbound.upstream } : null;
    base.socks5 = inbound.socks5 ? { auth: true } : null;
    base.mtproto = inbound.mtproto
      ? {
        ...inbound.mtproto,
        channelUrl: telegramChannelUrl(inbound.mtproto.channel),
        adTagActive: Boolean(inbound.mtproto.adTag),
      }
      : null;
    base.share = buildInboundShare(inbound, settings);
  } else {
    base.upstream = inbound.upstream
      ? { type: inbound.upstream.type, host: inbound.upstream.host, port: inbound.upstream.port, hasAuth: Boolean(inbound.upstream.username) }
      : null;
    base.socks5 = inbound.socks5 ? { auth: true } : null;
    base.mtproto = inbound.mtproto
      ? {
        transport: inbound.mtproto.transport,
        fakeTlsDomain: inbound.mtproto.fakeTlsDomain,
        channel: inbound.mtproto.channel || '',
        channelUrl: telegramChannelUrl(inbound.mtproto.channel),
        adTagActive: Boolean(inbound.mtproto.adTag),
        preferIp: inbound.mtproto.preferIp,
      }
      : null;
    base.share = null;
  }
  base.state = runtime || { status: 'stopped', logs: [], stats: null };
  return base;
}

module.exports = {
  MAX_PROXY_USERS,
  DEFAULT_MAX_PROXY_USERS,
  MAX_INBOUND_PROXY_USERS,
  MAX_USER_DEVICES,
  MAX_DATA_LIMIT_BYTES,
  validatePort,
  validateListenHost,
  validateSocksUsername,
  validateTelemtUsername,
  validateMaxProxyUsers,
  normalizeDataLimitBytes,
  normalizeDataLimitGb,
  normalizeExpiresAt,
  normalizeMaxUserDevices,
  proxyUserBlockReason,
  proxyUserDisplayName,
  applyProxyUserLimitInput,
  resetProxyUserUsage,
  normalizeInbound,
  migrateInbound,
  createProxyUser,
  updateProxyUser,
  regenerateProxyUser,
  deleteProxyUser,
  findProxyUser,
  activeProxyUsers,
  proxyUserCounts,
  serializeProxyUser,
  assertNoPortConflict,
  effectivePublicHost,
  buildInboundShare,
  buildProxyUserLinks,
  serializeInbound,
};
