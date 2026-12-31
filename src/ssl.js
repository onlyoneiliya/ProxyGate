'use strict';

const fs = require('node:fs');
const dns = require('node:dns');
const tls = require('node:tls');
const https = require('node:https');
const { execFile } = require('node:child_process');
const { HttpError, bindAddressForUrl, excerpt } = require('./util');
const { normalizeDomain, normalizePublicIp } = require('./mtproto');

const LOGIN_MODES = Object.freeze(['both', 'domain', 'ip']);
const DEFAULT_INTERNAL_PANEL_PORT = 18080;
const DEFAULT_PROBE_TIMEOUT_MS = 45000;
const DEFAULT_PROBE_INTERVAL_MS = 1000;

function coerceLoginMode(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return LOGIN_MODES.includes(raw) ? raw : 'both';
}

function normalizeLoginMode(value, { strict = false, fallback = 'both' } = {}) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (value === undefined || value === null || raw === '') return coerceLoginMode(fallback);
  if (typeof value === 'string' && LOGIN_MODES.includes(raw)) return raw;
  if (strict) {
    throw new HttpError(400, 'روش ورود باید یکی از گزینه‌های «هر دو»، «فقط دامنه» یا «فقط آی‌پی» باشد.', 'invalid_login_mode');
  }
  return coerceLoginMode(fallback);
}

/** True when automatic HTTPS is configured for a domain (public access is HTTPS-only). */
function sslActive(settings) {
  if (!settings || typeof settings !== 'object') return false;
  return Boolean(settings.domain && settings.sslEnabled);
}

/**
 * Login mode that is actually enforced. When automatic HTTPS is active the
 * panel is reachable through the domain only, so IP sign-in is disabled.
 */
function effectiveLoginMode(settings) {
  if (!settings || typeof settings !== 'object') return 'both';
  if (sslActive(settings)) return 'domain';
  const mode = coerceLoginMode(settings.loginMode);
  const domain = String(settings.domain || '').trim();
  const ip = String(settings.publicIp || '').trim();
  if (mode === 'domain' && !domain) return 'both';
  if (mode === 'ip' && !ip) return 'both';
  return mode;
}

function normalizeAccessInput(input, { loginModeExplicit } = {}) {
  let domain;
  let publicIp;
  try {
    domain = normalizeDomain(input.domain ?? '');
  } catch (err) {
    const message = /^(?:دامنه|پسوند دامنه)/.test(err.message) ? err.message : `دامنه معتبر نیست: ${err.message}`;
    throw new HttpError(400, message, 'invalid_domain');
  }
  try {
    publicIp = normalizePublicIp(input.publicIp ?? '');
  } catch (err) {
    const message = /^آی‌پی عمومی/.test(err.message) ? err.message : `آی‌پی عمومی معتبر نیست: ${err.message}`;
    throw new HttpError(400, message, 'invalid_public_ip');
  }
  const sslEnabled = Boolean(input.sslEnabled);
  if (sslEnabled && !domain) {
    throw new HttpError(400, 'برای فعال‌سازی SSL خودکار ابتدا دامنه را وارد کنید. گواهی خودکار برای IP صادر نمی‌شود.', 'domain_required');
  }
  const explicit = loginModeExplicit !== undefined
    ? Boolean(loginModeExplicit)
    : (input.loginMode !== undefined && input.loginMode !== null && input.loginMode !== '');
  let loginMode = normalizeLoginMode(input.loginMode, { strict: explicit });
  if (sslEnabled) {
    // With automatic HTTPS the panel is served through Caddy on the domain
    // only; IP login is disabled completely, regardless of the requested mode.
    loginMode = 'domain';
  } else {
    if (loginMode === 'domain' && !domain) {
      if (explicit) {
        throw new HttpError(400, 'برای ورود فقط با دامنه ابتدا دامنهٔ پنل را وارد کنید.', 'login_mode_unavailable');
      }
      loginMode = 'both';
    }
    if (loginMode === 'ip' && !publicIp) {
      if (explicit) {
        throw new HttpError(400, 'برای ورود فقط با آی‌پی ابتدا آی‌پی عمومی سرور را وارد کنید.', 'login_mode_unavailable');
      }
      loginMode = 'both';
    }
  }
  return { domain, publicIp, sslEnabled, loginMode };
}

function portSuffix(port, scheme) {
  if (scheme === 'http' && Number(port) === 80) return '';
  if (scheme === 'https' && Number(port) === 443) return '';
  return `:${port}`;
}

function buildLoginUrls(settings) {
  const base = String(settings.basePath || '').replace(/\/+$/, '');
  const mode = effectiveLoginMode(settings);
  const port = Number(settings.panelPort) || 8080;
  const urls = [];
  if (mode !== 'ip') {
    if (settings.domain && settings.sslEnabled) {
      urls.push({
        type: 'domain',
        scheme: 'https',
        label: 'دامنه با HTTPS خودکار',
        url: `https://${settings.domain}${portSuffix(port, 'https')}${base}/`,
      });
    } else if (settings.domain) {
      urls.push({
        type: 'domain',
        scheme: 'http',
        label: 'دامنه (بدون SSL)',
        url: `http://${settings.domain}${portSuffix(port, 'http')}${base}/`,
      });
    }
  }
  if (mode !== 'domain' && settings.publicIp) {
    urls.push({
      type: 'ip',
      scheme: 'http',
      label: 'آی‌پی سرور',
      url: `http://${bindAddressForUrl(settings.publicIp)}${portSuffix(port, 'http')}${base}/`,
    });
  }
  return urls;
}

function accessSettingsView(settings, { sslHelperAvailable = false } = {}) {
  return {
    basePath: settings.basePath,
    panelPort: settings.panelPort,
    publicIp: settings.publicIp || '',
    domain: settings.domain || '',
    sslEnabled: Boolean(settings.sslEnabled),
    loginMode: effectiveLoginMode(settings),
    sslHelperAvailable: Boolean(sslHelperAvailable),
    loginUrls: buildLoginUrls(settings),
    shareHost: settings.domain || settings.publicIp || '',
  };
}

/**
 * Run the root-owned helper that writes Caddy's config and reloads Caddy.
 * The panel user gets a narrowly scoped sudoers rule for this helper only.
 */
function runSslHelper(helper, args, { logger = console, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!helper) {
      reject(new HttpError(400, 'ابزار SSL خودکار روی این سرور پیکربندی نشده است. نصب‌کننده را اجرا کنید یا PROXYGATE_SSL_HELPER را تنظیم کنید.', 'ssl_helper_unavailable'));
      return;
    }
    if (!fs.existsSync(helper)) {
      reject(new HttpError(400, 'ابزار SSL خودکار (proxygate-ssl) روی این سرور نصب نشده است. برای فعال‌سازی HTTPS، نصب‌کننده را اجرا کنید.', 'ssl_helper_unavailable'));
      return;
    }
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    const command = isRoot ? helper : 'sudo';
    const commandArgs = isRoot ? args : ['-n', helper, ...args];
    execFile(command, commandArgs, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      const output = `${stdout || ''}\n${stderr || ''}`.trim();
      if (err) {
        logger.error?.(`ssl helper failed: ${err.message} ${output}`);
        const message = output ? excerpt(output, 300) : err.message;
        reject(new HttpError(502, `اعمال تنظیمات SSL ناموفق بود: ${message}`, 'ssl_helper_failed'));
        return;
      }
      resolve({ ok: true, output: excerpt(output, 500) });
    });
  });
}

// ------------------------------------------------------------ SSL progress probes

/** Resolve A/AAAA records for a domain using the system resolver. */
function defaultDnsLookup(hostname) {
  return dns.promises.lookup(hostname, { all: true, verbatim: true });
}

/** Race a DNS lookup against a short timeout so a stuck resolver cannot hang the panel. */
function dnsLookupWithTimeout(lookup, hostname, timeoutMs = 8000, expectedIp = '') {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('زمان بررسی رکورد DNS به پایان رسید.'));
    }, Math.max(1, Number(timeoutMs) || 8000));
    if (typeof timer.unref === 'function') timer.unref();
    Promise.resolve()
      .then(() => lookup(hostname, expectedIp))
      .then((result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      }, (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Open a TLS connection to the local Caddy listener using the domain as SNI and
 * verify that a trusted certificate matching that domain is presented.
 */
function probeTlsCertificate({ host = '127.0.0.1', port, servername, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      try { if (socket) socket.destroy(); } catch (e) { /* ignore */ }
      if (err) reject(err);
      else resolve(value);
    };
    try {
      socket = tls.connect({
        host,
        port: Number(port),
        servername,
        rejectUnauthorized: true,
      });
    } catch (err) {
      finish(new Error(`اتصال TLS ناموفق بود: ${err.message}`));
      return;
    }
    socket.setTimeout(Math.max(1, Number(timeoutMs) || 8000), () => {
      finish(new Error('زمان بررسی گواهی SSL به پایان رسید.'));
    });
    socket.once('secureConnect', () => {
      if (!socket.authorized) {
        const reason = socket.authorizationError ? `: ${socket.authorizationError}` : '';
        finish(new Error(`گواهی SSL معتبر نیست${reason}`));
        return;
      }
      const cert = socket.getPeerCertificate();
      if (!cert || !cert.subject) {
        finish(new Error('گواهی SSL دریافت نشد.'));
        return;
      }
      finish(null, {
        ok: true,
        subject: cert.subject.CN || '',
        issuer: (cert.issuer && (cert.issuer.O || cert.issuer.CN)) || '',
      });
    });
    socket.once('error', (err) => finish(new Error(`اتصال TLS ناموفق بود: ${err.message}`)));
  });
}

/**
 * Request the panel entry page through the local Caddy listener over HTTPS with
 * the domain as SNI and Host header, verifying the certificate and HTTP status.
 */
function probeHttpsPanel({ host = '127.0.0.1', port, servername, path = '/', hostHeader, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value);
    };
    let req;
    try {
      req = https.request({
        host,
        port: Number(port),
        servername,
        path: path || '/',
        method: 'GET',
        headers: { Host: hostHeader || servername, Accept: 'text/html' },
        rejectUnauthorized: true,
        timeout: Math.max(1, Number(timeoutMs) || 8000),
      }, (res) => {
        res.resume();
        const status = res.statusCode || 0;
        if (status >= 200 && status < 400) finish(null, { ok: true, status });
        else finish(new Error(`پاسخ HTTPS پنل نامعتبر بود (کد ${status}).`));
      });
    } catch (err) {
      finish(new Error(`اتصال HTTPS به پنل ناموفق بود: ${err.message}`));
      return;
    }
    req.on('timeout', () => {
      req.destroy();
      finish(new Error('زمان بررسی HTTPS پنل به پایان رسید.'));
    });
    req.on('error', (err) => finish(new Error(`اتصال HTTPS به پنل ناموفق بود: ${err.message}`)));
    req.end();
  });
}

/** Retry an async probe until it succeeds or the overall timeout elapses. */
async function retryProbe(probeFn, { timeoutMs = DEFAULT_PROBE_TIMEOUT_MS, intervalMs = DEFAULT_PROBE_INTERVAL_MS } = {}) {
  const total = Math.max(0, Number(timeoutMs) || 0);
  const step = Math.max(0, Number(intervalMs) || 0);
  const deadline = Date.now() + total;
  let lastError = null;
  for (;;) {
    try {
      return await probeFn();
    } catch (err) {
      lastError = err;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(step, remaining)));
  }
  throw lastError || new Error('زمان انتظار به پایان رسید.');
}

module.exports = {
  LOGIN_MODES,
  DEFAULT_INTERNAL_PANEL_PORT,
  DEFAULT_PROBE_TIMEOUT_MS,
  DEFAULT_PROBE_INTERVAL_MS,
  coerceLoginMode,
  normalizeLoginMode,
  sslActive,
  effectiveLoginMode,
  normalizeAccessInput,
  buildLoginUrls,
  accessSettingsView,
  runSslHelper,
  defaultDnsLookup,
  dnsLookupWithTimeout,
  probeTlsCertificate,
  probeHttpsPanel,
  retryProbe,
};
