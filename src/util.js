'use strict';

const crypto = require('node:crypto');
const net = require('node:net');

class HttpError extends Error {
  constructor(status, message, code = 'error', details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function generateId(prefix = '', bytes = 8) {
  return `${prefix}${crypto.randomBytes(bytes).toString('hex')}`;
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomString(length = 20, alphabet = PASSWORD_ALPHABET) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[crypto.randomInt(alphabet.length)];
  }
  return out;
}

function generatePassword(length = 20) {
  return randomString(length, PASSWORD_ALPHABET);
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function cleanString(value, maxLength = 256) {
  return asString(value).trim().slice(0, maxLength);
}

function toInt(value, fallback = NaN) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : fallback;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number.parseInt(value.trim(), 10);
  return fallback;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

function serializeCookie(name, value, opts = {}) {
  let cookie = `${name}=${encodeURIComponent(value)}`;
  cookie += `; Path=${opts.path || '/'}`;
  if (opts.maxAge !== undefined) cookie += `; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.httpOnly) cookie += '; HttpOnly';
  if (opts.secure) cookie += '; Secure';
  if (opts.sameSite) cookie += `; SameSite=${opts.sameSite}`;
  return cookie;
}

function normalizeIp(ip) {
  if (!ip) return '';
  let value = String(ip).trim();
  if (value.startsWith('::ffff:') && net.isIPv4(value.slice(7))) value = value.slice(7);
  return value;
}

function isLoopback(ip) {
  const value = normalizeIp(ip);
  return value === '127.0.0.1' || value === '::1' || value.startsWith('127.');
}

function requestIsHttps(req) {
  if (req.socket && req.socket.encrypted) return true;
  const remote = normalizeIp(req.socket && req.socket.remoteAddress);
  if (isLoopback(remote)) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (proto === 'https') return true;
  }
  return false;
}

function clientIp(req) {
  const remote = normalizeIp(req.socket && req.socket.remoteAddress);
  if (isLoopback(remote)) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return normalizeIp(forwarded);
  }
  return remote || 'unknown';
}

function bindAddressForUrl(host) {
  const value = String(host || '').trim();
  if (net.isIPv6(value)) return `[${value}]`;
  return value;
}

function joinHostPort(host, port) {
  return `${bindAddressForUrl(host)}:${port}`;
}

function readJsonBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (err) => {
      if (done) return;
      done = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limitBytes) {
        fail(new HttpError(413, 'حجم بدنه درخواست بیش از حد مجاز است.', 'payload_too_large'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed);
      } catch {
        reject(new HttpError(400, 'بدنه درخواست باید JSON معتبر باشد.', 'invalid_json'));
      }
    });
    req.on('error', fail);
    req.on('aborted', () => fail(new HttpError(400, 'درخواست ناقص بود.', 'request_aborted')));
  });
}

function sendJson(res, status, payload, headers = {}) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendText(res, status, text, headers = {}) {
  const body = Buffer.from(String(text));
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function deepClone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function clampInt(value, min, max, fallback) {
  const n = toInt(value, fallback);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function excerpt(text, max = 220) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function isIp(value) {
  return net.isIP(String(value || '').trim()) !== 0;
}

function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

module.exports = {
  sleep,
  HttpError,
  nowIso,
  generateId,
  randomString,
  generatePassword,
  randomToken,
  sha256,
  safeEqual,
  isPlainObject,
  asString,
  cleanString,
  toInt,
  parseCookies,
  serializeCookie,
  normalizeIp,
  isLoopback,
  requestIsHttps,
  clientIp,
  bindAddressForUrl,
  joinHostPort,
  readJsonBody,
  sendJson,
  sendText,
  deepClone,
  clampInt,
  excerpt,
  isIp,
};
