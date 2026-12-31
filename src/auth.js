'use strict';

const crypto = require('node:crypto');
const { nowIso, randomToken, sha256, safeEqual, isPlainObject } = require('./util');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const DEFAULT_OWNER_USERNAME = 'admin';

const ROLE_PERMISSIONS = {
  owner: ['*'],
  admin: [
    'dashboard',
    'inbounds.read',
    'inbounds.write',
    'share.read',
    'backups.read',
    'backups.manage',
    'users.read',
    'users.manage',
    'telegram.read',
    'telegram.manage',
    'settings.read',
    'settings.write',
    'audit.read',
  ],
};

const ROLE_LABELS = {
  owner: 'مدیر اصلی',
  admin: 'مدیر',
};

const SUBUSER_ROLES = ['admin'];

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

function verifyPassword(password, stored) {
  try {
    if (typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    const actual = crypto.scryptSync(String(password), salt, expected.length, {
      N,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Customizable login username of the owner account (defaults to "admin"). */
function ownerUsername(state) {
  const raw = normalizeUsername(state && state.owner ? state.owner.username : '');
  return raw || DEFAULT_OWNER_USERNAME;
}

function ownerPrincipal(state) {
  return {
    id: 'owner',
    username: ownerUsername(state),
    displayName: 'مدیر اصلی',
    role: 'owner',
    isOwner: true,
    disabled: false,
    createdAt: state.owner && state.owner.createdAt,
  };
}

function principalForSession(state, session) {
  if (!session) return null;
  if (session.userId === 'owner') return ownerPrincipal(state);
  const user = state.users.find((item) => item.id === session.userId);
  if (!user || user.disabled) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    isOwner: false,
    disabled: false,
    createdAt: user.createdAt,
  };
}

function publicPrincipal(principal) {
  if (!principal) return null;
  return {
    id: principal.id,
    username: principal.username,
    displayName: principal.displayName,
    role: principal.role,
    roleLabel: ROLE_LABELS[principal.role] || principal.role,
    isOwner: Boolean(principal.isOwner),
    permissions: permissionsFor(principal.role),
  };
}

function permissionsFor(role) {
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes('*') ? ['*'] : list.slice();
}

function can(role, permission) {
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes('*') || list.includes(permission);
}

function pruneSessions(state) {
  const now = Date.now();
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((session) => Date.parse(session.expiresAt) > now);
  return state.sessions.length !== before;
}

function createSession(state, principal, ttlMs, meta = {}) {
  pruneSessions(state);
  const token = randomToken(32);
  const createdAt = new Date();
  const session = {
    id: `ses_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash: sha256(token),
    userId: principal.id,
    createdAt: createdAt.toISOString(),
    lastSeenAt: createdAt.toISOString(),
    expiresAt: new Date(createdAt.getTime() + ttlMs).toISOString(),
    ip: meta.ip || '',
    userAgent: String(meta.userAgent || '').slice(0, 200),
  };
  state.sessions.push(session);
  // Keep the session table bounded even after many logins.
  if (state.sessions.length > 250) {
    state.sessions.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    state.sessions = state.sessions.slice(0, 250);
  }
  return { token, session };
}

function findSession(state, token) {
  if (!token) return null;
  const hash = sha256(token);
  let matched = null;
  for (const session of state.sessions) {
    if (safeEqual(session.tokenHash, hash)) matched = session;
  }
  if (!matched) return null;
  if (Date.parse(matched.expiresAt) <= Date.now()) {
    state.sessions = state.sessions.filter((item) => item !== matched);
    return null;
  }
  return matched;
}

function removeSession(state, tokenHash) {
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((item) => item.tokenHash !== tokenHash);
  return state.sessions.length !== before;
}

function removeSessionsForUser(state, userId, exceptTokenHash = null) {
  state.sessions = state.sessions.filter((item) => {
    if (item.userId !== userId) return true;
    if (exceptTokenHash && safeEqual(item.tokenHash, exceptTokenHash)) return true;
    return false;
  });
}

function normalizeUsername(value) {
  return String(value ?? '').trim().toLowerCase();
}

function validateUsername(username) {
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) {
    return 'نام کاربری باید ۳ تا ۳۲ کاراکتر و شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.';
  }
  return null;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'رمز عبور باید حداقل ۸ کاراکتر باشد.';
  }
  if (password.length > 256) return 'رمز عبور بیش از حد طولانی است.';
  return null;
}

/**
 * Validates a requested owner username. Returns the normalized value and an
 * error message (or null) so callers can surface a consistent 400 response.
 */
// Unambiguous alphabet for the one-time owner activation code (no 0/O, 1/I).
const ACTIVATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_ACTIVATION_TTL_HOURS = 72;

function generateActivationCode() {
  const chars = [];
  for (let i = 0; i < 12; i += 1) {
    chars.push(ACTIVATION_ALPHABET[crypto.randomInt(ACTIVATION_ALPHABET.length)]);
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

/** Accepts user input with dashes/spaces/lowercase and returns canonical uppercase code. */
function normalizeActivationCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashActivationCode(code) {
  return hashPassword(normalizeActivationCode(code));
}

function verifyActivationCode(code, storedHash) {
  const normalized = normalizeActivationCode(code);
  if (normalized.length < 8) return false;
  return verifyPassword(normalized, storedHash);
}

function ownerHasPassword(owner) {
  return Boolean(owner && typeof owner.passwordHash === 'string' && owner.passwordHash.startsWith('scrypt$'));
}

/** True until the owner picks their username and password with the temporary code. */
function ownerActivationRequired(state) {
  const owner = state && state.owner;
  if (!owner) return false;
  return owner.activated !== true || !ownerHasPassword(owner);
}

/**
 * Issues a fresh temporary activation code for the owner account. Only the
 * scrypt hash is stored; the plaintext code is returned once for display.
 */
function issueOwnerActivation(state, { ttlHours = DEFAULT_ACTIVATION_TTL_HOURS } = {}) {
  const hours = Math.min(720, Math.max(1, Number.parseInt(String(ttlHours), 10) || DEFAULT_ACTIVATION_TTL_HOURS));
  const code = generateActivationCode();
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  if (!isPlainObject(state.owner)) state.owner = {};
  state.owner.passwordHash = '';
  state.owner.activated = false;
  state.owner.activation = {
    codeHash: hashActivationCode(code),
    createdAt,
    expiresAt,
  };
  state.owner.updatedAt = createdAt;
  return { code, createdAt, expiresAt, ttlHours: hours };
}

function validateOwnerUsernameInput(state, value) {
  const normalized = normalizeUsername(value);
  const error = validateUsername(normalized);
  if (error) return { username: normalized, error };
  if (normalized === 'owner') {
    return { username: normalized, error: 'این نام کاربری رزرو شده است.' };
  }
  if (Array.isArray(state && state.users) && state.users.some((user) => user && user.username === normalized)) {
    return { username: normalized, error: 'این نام کاربری قبلاً برای یک مدیر فرعی ثبت شده است.' };
  }
  return { username: normalized, error: null };
}

function createSubuser(state, { username, password, role = 'admin', displayName = '' }) {
  const normalized = normalizeUsername(username);
  const usernameError = validateUsername(normalized);
  if (usernameError) throw new Error(usernameError);
  if (normalized === 'admin' || normalized === 'owner' || normalized === ownerUsername(state)) {
    throw new Error('این نام کاربری رزرو شده است.');
  }
  if (state.users.some((user) => user.username === normalized)) {
    throw new Error('این نام کاربری قبلاً ثبت شده است.');
  }
  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(passwordError);
  const normalizedRole = String(role || 'admin').toLowerCase();
  if (!SUBUSER_ROLES.includes(normalizedRole)) {
    throw new Error('نقش انتخاب‌شده معتبر نیست؛ تنها نقش مدیر (admin) پشتیبانی می‌شود.');
  }
  role = normalizedRole;
  const at = nowIso();
  const user = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    username: normalized,
    displayName: String(displayName || normalized).trim().slice(0, 64) || normalized,
    role,
    passwordHash: hashPassword(password),
    disabled: false,
    createdAt: at,
    updatedAt: at,
  };
  state.users.push(user);
  return user;
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role,
    disabled: Boolean(user.disabled),
    isOwner: false,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/** In-memory brute-force protection for password login. */
class LoginLimiter {
  constructor({ windowMs, maxFailures, blockMs }) {
    this.windowMs = windowMs;
    this.maxFailures = maxFailures;
    this.blockMs = blockMs;
    this.entries = new Map();
  }

  check(ip) {
    const entry = this.entries.get(ip);
    if (!entry) return { allowed: true };
    const now = Date.now();
    if (entry.blockedUntil && entry.blockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.blockedUntil - now) / 1000) };
    }
    if (entry.blockedUntil && entry.blockedUntil <= now) {
      this.entries.delete(ip);
      return { allowed: true };
    }
    entry.failures = entry.failures.filter((at) => now - at < this.windowMs);
    if (entry.failures.length >= this.maxFailures) {
      entry.blockedUntil = now + this.blockMs;
      return { allowed: false, retryAfterSec: Math.ceil(this.blockMs / 1000) };
    }
    return { allowed: true };
  }

  recordFailure(ip) {
    const now = Date.now();
    const entry = this.entries.get(ip) || { failures: [], blockedUntil: 0 };
    entry.failures = entry.failures.filter((at) => now - at < this.windowMs);
    entry.failures.push(now);
    if (entry.failures.length >= this.maxFailures) entry.blockedUntil = now + this.blockMs;
    this.entries.set(ip, entry);
  }

  reset(ip) {
    this.entries.delete(ip);
  }
}

module.exports = {
  ROLE_PERMISSIONS,
  ROLE_LABELS,
  SUBUSER_ROLES,
  hashPassword,
  verifyPassword,
  ownerUsername,
  ownerPrincipal,
  principalForSession,
  publicPrincipal,
  publicUser,
  permissionsFor,
  can,
  pruneSessions,
  createSession,
  findSession,
  removeSession,
  removeSessionsForUser,
  normalizeUsername,
  validateUsername,
  validatePassword,
  validateOwnerUsernameInput,
  createSubuser,
  LoginLimiter,
  isPlainObject,
  ACTIVATION_ALPHABET,
  DEFAULT_ACTIVATION_TTL_HOURS,
  generateActivationCode,
  normalizeActivationCode,
  hashActivationCode,
  verifyActivationCode,
  ownerHasPassword,
  ownerActivationRequired,
  issueOwnerActivation,
};
