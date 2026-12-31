'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  HttpError,
  nowIso,
  randomToken,
  parseCookies,
  serializeCookie,
  requestIsHttps,
  clientIp,
  readJsonBody,
  sendJson,
  sendText,
  isPlainObject,
  cleanString,
  toInt,
  clampInt,
  deepClone,
  excerpt,
} = require('./util');
const { loadConfig } = require('./config');
const {
  addAudit,
  normalizeAdminChatIds,
  normalizeTheme,
  normalizeBasePathInput,
  THEME_DEFAULTS,
  THEME_OPTIONS,
} = require('./state');
const {
  hashPassword,
  verifyPassword,
  ownerUsername,
  ownerPrincipal,
  principalForSession,
  publicPrincipal,
  publicUser,
  can,
  pruneSessions,
  createSession,
  findSession,
  removeSession,
  removeSessionsForUser,
  normalizeUsername,
  validatePassword,
  validateOwnerUsernameInput,
  createSubuser,
  LoginLimiter,
  SUBUSER_ROLES,
  ownerActivationRequired,
  verifyActivationCode,
} = require('./auth');
const {
  normalizeInbound,
  assertNoPortConflict,
  serializeInbound,
  serializeProxyUser,
  effectivePublicHost,
  createProxyUser,
  updateProxyUser,
  regenerateProxyUser,
  deleteProxyUser,
  findProxyUser,
  resetProxyUserUsage,
  proxyUserCounts,
} = require('./inbounds');
const { RuntimeManager } = require('./runtime');
const { ResourceSampler } = require('./resources');
const {
  normalizeTrafficState,
  recordTrafficSample,
  buildTrafficStats,
} = require('./traffic');
const { BackupService, MAX_BACKUP_BYTES } = require('./backup');
const { TelegramService } = require('./telegram');
const {
  effectiveLoginMode,
  normalizeAccessInput,
  accessSettingsView,
  runSslHelper,
  DEFAULT_INTERNAL_PANEL_PORT,
  defaultDnsLookup,
  dnsLookupWithTimeout,
  probeTlsCertificate,
  probeHttpsPanel,
  retryProbe,
} = require('./ssl');

const COOKIE_NAME = 'pg_session';
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'ProxyGate';

const STATIC_FILES = {
  '/assets/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/assets/i18n.js': { file: 'i18n.js', type: 'text/javascript; charset=utf-8' },
  '/assets/styles.css': { file: 'styles.css', type: 'text/css; charset=utf-8' },
  '/assets/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
  '/assets/fonts/Vazirmatn-Regular.woff2': { file: 'fonts/Vazirmatn-Regular.woff2', type: 'font/woff2' },
  '/assets/fonts/Vazirmatn-Medium.woff2': { file: 'fonts/Vazirmatn-Medium.woff2', type: 'font/woff2' },
  '/assets/fonts/Vazirmatn-SemiBold.woff2': { file: 'fonts/Vazirmatn-SemiBold.woff2', type: 'font/woff2' },
  '/assets/fonts/Vazirmatn-Bold.woff2': { file: 'fonts/Vazirmatn-Bold.woff2', type: 'font/woff2' },
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const ACCESS_PROGRESS_STEPS = Object.freeze(['dns', 'helper', 'certificate', 'https']);

function createAccessProgress(candidate) {
  const at = nowIso();
  return {
    active: true,
    ok: null,
    code: '',
    message: '',
    domain: candidate.domain,
    sslEnabled: candidate.sslEnabled,
    panelPort: candidate.panelPort,
    loginMode: candidate.loginMode,
    startedAt: at,
    finishedAt: null,
    currentStep: '',
    steps: ACCESS_PROGRESS_STEPS.map((id) => ({
      id,
      status: 'pending',
      detail: '',
      startedAt: null,
      finishedAt: null,
    })),
    rollback: null,
  };
}

/** Hostname part of the HTTP Host header (port and IPv6 brackets stripped). */
function requestHostname(req) {
  const raw = String((req.headers && req.headers.host) || '').trim().toLowerCase();
  if (!raw) return '';
  let host = raw;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end !== -1) host = host.slice(1, end);
  } else {
    const first = host.indexOf(':');
    if (first !== -1 && first === host.lastIndexOf(':') && /^\d+$/.test(host.slice(first + 1))) {
      host = host.slice(0, first);
    }
  }
  return host.replace(/\.+$/, '');
}

/** Strict integer setting validation used by the panel-settings endpoint. */
function settingInt(value, min, max, message) {
  const n = toInt(value, NaN);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, message, 'invalid_settings');
  }
  return n;
}

function compilePattern(pattern) {
  const keys = [];
  const body = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${body}$`), keys };
}

class Application {
  constructor(options = {}) {
    const env = options.env || process.env;
    this.config = options.config || loadConfig(env);
    this._portOverride = options.portOverride;
    if (options.portOverride !== undefined) this.config.port = options.portOverride;
    this.logger = options.logger || console;
    this.store = options.store || null;
    if (!this.store) {
      // Imported lazily to keep the constructor usable with an injected store.
      const { Store } = require('./state');
      this.store = new Store(this.config.dataDir, this.config.stateFile);
    }
    this._customSslRunner = typeof options.sslRunner === 'function';
    this.sslHelperAvailable = options.sslHelperAvailable !== undefined
      ? Boolean(options.sslHelperAvailable)
      : (this._customSslRunner || Boolean(this.config.sslHelper && fs.existsSync(this.config.sslHelper)));
    this.sslRunner = options.sslRunner || ((args) => runSslHelper(this.config.sslHelper, args, { logger: this.logger }));
    this.dnsLookup = typeof options.dnsLookup === 'function' ? options.dnsLookup : defaultDnsLookup;
    this.certProbe = typeof options.certProbe === 'function' ? options.certProbe : probeTlsCertificate;
    this.httpsProbe = typeof options.httpsProbe === 'function' ? options.httpsProbe : probeHttpsPanel;
    this.dnsTimeoutMs = options.dnsTimeoutMs !== undefined ? Math.max(1, Number(options.dnsTimeoutMs) || 1) : 8000;
    this.sslProbeTimeoutMs = options.sslProbeTimeoutMs !== undefined ? Math.max(0, Number(options.sslProbeTimeoutMs) || 0) : 45000;
    this.httpsProbeTimeoutMs = options.httpsProbeTimeoutMs !== undefined ? Math.max(0, Number(options.httpsProbeTimeoutMs) || 0) : 15000;
    this.sslProbeIntervalMs = options.sslProbeIntervalMs !== undefined ? Math.max(0, Number(options.sslProbeIntervalMs) || 0) : 1000;
    this._accessProgress = null;
    this._accessUpdateInProgress = false;
    this.limiter = new LoginLimiter({
      windowMs: this.config.loginWindowMs,
      maxFailures: this.config.loginMaxFailures,
      blockMs: this.config.loginBlockMs,
    });
    this.activationLimiter = new LoginLimiter({
      windowMs: this.config.loginWindowMs,
      maxFailures: this.config.loginMaxFailures,
      blockMs: this.config.loginBlockMs,
    });
    this._saveTimer = null;
    this._trafficTimer = null;
    this._trafficSampleMs = options.trafficSampleMs || 60 * 1000;
    this.resources = new ResourceSampler({ diskPath: this.config.dataDir });
    this.runtime = new RuntimeManager({
      config: this.config,
      logger: this.logger,
      telemtCommand: options.telemtCommand || null,
      telemtBin: options.telemtBin || null,
      // Leave undefined when not overridden so RuntimeManager applies its
      // real-engine-safe default (Telemt needs ~6-8s for its STUN probe).
      readyTimeoutMs: options.readyTimeoutMs || undefined,
      autoRestart: options.autoRestart !== false,
      socksOptions: options.socksOptions || {},
      onUsage: (inboundId, userId, usedBytes) => this._recordProxyUsage(inboundId, userId, usedBytes),
    });
    this.telegram = new TelegramService({
      config: { ...this.config, telegramApiBase: options.telegramApiBase || this.config.telegramApiBase },
      store: this.store,
      logger: this.logger,
      fetchImpl: options.telegramFetch || null,
      pollTimeoutSec: options.telegramPollTimeoutSec === undefined ? null : options.telegramPollTimeoutSec,
      emptyPollDelayMs: options.telegramEmptyPollDelayMs === undefined ? 300 : options.telegramEmptyPollDelayMs,
    });
    this.backups = new BackupService({
      config: this.config,
      store: this.store,
      logger: this.logger,
      telegram: this.telegram,
      onAfterRestore: () => this.applyStateAfterRestore(),
    });
    this.telegram.backups = this.backups;
    this.telegram.runtime = this.runtime;
    this.httpServer = null;
    this._retiredServers = [];
    this._panelAddressBusy = false;
    this.routes = this._buildRoutes();
    this._closing = false;
  }

  get state() {
    return this.store.state;
  }

  _actor(principal) {
    if (!principal) return 'system';
    return principal.username || 'admin';
  }

  _audit(principal, action, details = '') {
    addAudit(this.state, this._actor(principal), action, details);
  }

  _setSecurityHeaders(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (requestIsHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  _cookie(req, value, maxAgeSec) {
    return serializeCookie(COOKIE_NAME, value, {
      path: this.state.settings.basePath,
      maxAge: maxAgeSec,
      httpOnly: true,
      secure: requestIsHttps(req),
      sameSite: 'Strict',
    });
  }

  _telegramView(includeToken = false) {
    const s = this.state.settings.telegram;
    const view = {
      enabled: Boolean(s.enabled),
      adminChatIds: s.adminChatIds.slice(),
      username: s.username || '',
      status: s.status || (s.enabled ? 'starting' : 'disabled'),
      lastError: s.lastError || '',
      lastPollAt: s.lastPollAt || null,
    };
    if (includeToken) {
      view.botToken = s.botToken || '';
      view.lastUpdateId = s.lastUpdateId || 0;
    }
    return view;
  }

  _accessView() {
    return accessSettingsView(this.state.settings, { sslHelperAvailable: this.sslHelperAvailable });
  }

  /**
   * True when Caddy currently fronts the panel over HTTPS: Node listens on
   * the loopback internal port and the public panel port belongs to Caddy.
   */
  _sslProxyActive(settings = this.state && this.state.settings) {
    if (!settings) return false;
    return Boolean(settings.sslEnabled && settings.sslApplied && settings.domain);
  }

  /** Ports an inbound must not use: the public panel port (and the loopback port while SSL fronts the panel). */
  _extraReservedPorts(settings = this.state && this.state.settings) {
    if (!settings || !this._sslProxyActive(settings)) return [];
    const internal = Number(settings.internalPanelPort);
    return Number.isInteger(internal) && internal > 0 && internal !== Number(settings.panelPort) ? [internal] : [];
  }

  _sessionTtlMs() {
    const hours = clampInt(this.state.settings.sessionTtlHours, 1, 720, 168);
    return hours * 60 * 60 * 1000;
  }

  _sessionBase(session) {
    if (!session) return null;
    return {
      id: session.id,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt || session.createdAt,
      expiresAt: session.expiresAt,
      ip: session.ip || '',
      userAgent: session.userAgent || '',
    };
  }

  _sessionView(session) {
    const base = this._sessionBase(session);
    if (!base) return null;
    return {
      ...base,
      ttlHours: this.state.settings.sessionTtlHours,
    };
  }

  _ownSessions(principal, currentSession) {
    const tokenHash = currentSession ? currentSession.tokenHash : null;
    return this.state.sessions
      .filter((item) => item && item.userId === principal.id)
      .map((item) => ({ ...this._sessionBase(item), current: Boolean(tokenHash && item.tokenHash === tokenHash) }))
      .sort((a, b) => (Number(b.current) - Number(a.current)) || (Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)))
      .slice(0, 25);
  }

  _panelSettingsView(principal, session) {
    const s = this.state.settings;
    const isOwner = Boolean(principal && principal.isOwner);
    return {
      settings: {
        sessionTtlHours: s.sessionTtlHours,
        loginMaxFailures: s.loginMaxFailures,
        loginBlockMinutes: s.loginBlockMinutes,
        theme: normalizeTheme(s.theme),
      },
      address: {
        panelPort: s.panelPort,
        basePath: s.basePath,
      },
      sslActive: this._sslProxyActive(s),
      session: this._sessionView(session),
      sessions: this._ownSessions(principal, session),
      canManageOwner: isOwner,
      owner: isOwner ? {
        username: ownerUsername(this.state),
        createdAt: this.state.owner.createdAt || null,
        updatedAt: this.state.owner.updatedAt || null,
      } : null,
    };
  }

  /** Keeps the in-memory login limiter in sync with the saved panel settings. */
  _syncLoginLimiter() {
    const s = this.state.settings;
    const maxFailures = clampInt(s.loginMaxFailures, 3, 20, this.config.loginMaxFailures);
    const blockMs = clampInt(s.loginBlockMinutes, 1, 120, 10) * 60 * 1000;
    const sync = (limiter) => {
      if (limiter && limiter.maxFailures === maxFailures && limiter.blockMs === blockMs) return limiter;
      const previousEntries = limiter ? limiter.entries : new Map();
      const next = new LoginLimiter({ windowMs: this.config.loginWindowMs, maxFailures, blockMs });
      // Keep in-progress failure counters across a settings change.
      next.entries = previousEntries;
      return next;
    };
    this.limiter = sync(this.limiter);
    this.activationLimiter = sync(this.activationLimiter);
  }

  /** Host-based sign-in restriction shared by password login and owner activation. */
  _assertLoginHostAllowed(req) {
    const state = this.state;
    // Login host restriction is evaluated when a new session is created; existing
    // sessions stay valid while the admin switches between domain/IP modes.
    // When automatic HTTPS is enabled the effective mode is always domain-only,
    // so IP-host logins are rejected even if the stored mode says otherwise.
    const requiredDomain = String(state.settings.domain || '').trim().toLowerCase().replace(/\.+$/, '');
    const requiredIp = String(state.settings.publicIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    const loginMode = effectiveLoginMode(state.settings);
    if (loginMode === 'both') return;
    const hostname = requestHostname(req);
    const allowed = loginMode === 'domain' ? hostname === requiredDomain : hostname === requiredIp;
    if (allowed) return;
    const message = loginMode === 'domain'
      ? `ورود به پنل فقط از طریق دامنهٔ ${requiredDomain} مجاز است.`
      : `ورود به پنل فقط از طریق آی‌پی ${requiredIp} مجاز است.`;
    throw new HttpError(403, message, 'login_host_not_allowed');
  }

  _runtimeForView(inbound, principal) {
    const status = this.runtime.getStatus(inbound.id);
    if (!can(principal.role, 'inbounds.write')) {
      return {
        status: status.status,
        pid: status.pid,
        startedAt: status.startedAt,
        lastError: status.lastError,
        logs: [],
        stats: status.stats ? {
          totalConnections: status.stats.totalConnections,
          activeConnections: status.stats.activeConnections,
          bytesUp: status.stats.bytesUp,
          bytesDown: status.stats.bytesDown,
        } : null,
      };
    }
    return status;
  }

  _inboundView(inbound, principal) {
    return serializeInbound(inbound, {
      principal,
      settings: this.state.settings,
      runtime: this._runtimeForView(inbound, principal),
      canViewSecrets: true,
      mtprotoUsage: this._mtprotoUsageFor(inbound),
    });
  }

  /** Reads Telemt's durable per-user usage counters (MTProto inbounds only). */
  _mtprotoUsageFor(inbound) {
    if (!inbound || inbound.protocol !== 'mtproto') return null;
    const file = path.join(this.runtime.enginesDir, 'mtproto', inbound.id, 'telemt.limit.json');
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isPlainObject(parsed) && isPlainObject(parsed.users)) return parsed.users;
    } catch {
      // Missing or unreadable file: fall back to the stored usage counter.
    }
    return null;
  }

  /** Zeroes one user's counter in Telemt's quota state file (engine must be stopped). */
  _resetMtprotoUsageFile(inbound, username) {
    const file = path.join(this.runtime.enginesDir, 'mtproto', inbound.id, 'telemt.limit.json');
    let state = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isPlainObject(parsed)) state = parsed;
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        this.logger.warn?.(`ignoring unreadable Telemt quota state for ${inbound.id}: ${err.message}`);
      }
    }
    if (!fs.existsSync(file)) return; // Engine starts fresh with zero usage anyway.
    const nowSecs = Math.floor(Date.now() / 1000);
    const next = isPlainObject(state) ? { ...state } : {};
    const users = isPlainObject(next.users) ? { ...next.users } : {};
    const existing = isPlainObject(users[username]) ? users[username] : {};
    users[username] = { ...existing, used_bytes: 0, last_reset_epoch_secs: nowSecs };
    next.users = users;
    const prevReset = Number.isFinite(Number(next.last_reset_epoch_secs)) ? Number(next.last_reset_epoch_secs) : 0;
    next.last_reset_epoch_secs = Math.max(prevReset, nowSecs);
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(next)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  /**
   * Persists cumulative traffic usage reported by a running SOCKS5 engine.
   * Saves are throttled so busy proxies don't rewrite state on every chunk.
   */
  _recordProxyUsage(inboundId, userId, usedBytes) {
    const state = this.state;
    if (!state) return;
    const inbound = state.inbounds.find((item) => item.id === inboundId);
    if (!inbound) return;
    const user = (inbound.users || []).find((item) => item.id === userId);
    if (!user) return;
    const value = Math.max(0, Math.trunc(Number(usedBytes) || 0));
    if (user.usedBytes === value) return;
    user.usedBytes = value;
    this._scheduleStateSave();
  }

  /** Cumulative byte counters of every running engine, keyed by inbound id. */
  _runtimeTrafficCounters() {
    const counters = {};
    const state = this.state;
    if (!state || !Array.isArray(state.inbounds)) return counters;
    for (const inbound of state.inbounds) {
      const status = this.runtime.getStatus(inbound.id);
      if (!status || !status.stats) continue;
      counters[inbound.id] = {
        up: Math.max(0, Math.trunc(Number(status.stats.bytesUp) || 0)),
        down: Math.max(0, Math.trunc(Number(status.stats.bytesDown) || 0)),
      };
    }
    return counters;
  }

  /** Folds current engine counters into today's traffic bucket. */
  _sampleTraffic(now = new Date()) {
    const state = this.state;
    if (!state) return { changed: false, up: 0, down: 0 };
    state.traffic = normalizeTrafficState(state.traffic, now);
    const result = recordTrafficSample(state.traffic, this._runtimeTrafficCounters(), now);
    if (result.changed) this._scheduleStateSave();
    return result;
  }

  _startTrafficSampler() {
    if (this._trafficTimer) return;
    this._trafficTimer = setInterval(() => {
      try {
        this._sampleTraffic();
      } catch (err) {
        this.logger.warn?.(`traffic sample failed: ${err.message}`);
      }
    }, this._trafficSampleMs);
    if (typeof this._trafficTimer.unref === 'function') this._trafficTimer.unref();
  }

  _stopTrafficSampler() {
    if (!this._trafficTimer) return;
    clearInterval(this._trafficTimer);
    this._trafficTimer = null;
  }

  _scheduleStateSave() {
    if (this._saveTimer || this._closing) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      if (this._closing || !this.state) return;
      try {
        this.store.save();
      } catch (err) {
        this.logger.error?.(`failed to persist proxy usage: ${err.message}`);
      }
    }, 1500);
    if (typeof this._saveTimer.unref === 'function') this._saveTimer.unref();
  }

  _findInbound(id) {
    const index = this.state.inbounds.findIndex((item) => item.id === id);
    if (index === -1) throw new HttpError(404, 'اینباند مورد نظر پیدا نشد.', 'inbound_not_found');
    return { index, inbound: this.state.inbounds[index] };
  }

  _buildRoutes() {
    const routes = [];
    const add = (method, pattern, permission, handler, extra = {}) => {
      routes.push({ method, pattern, ...compilePattern(pattern), permission, handler, ...extra });
    };

    add('GET', '/api/meta', 'public', (ctx) => {
      sendJson(ctx.res, 200, {
        name: 'ProxyGate',
        version: this.config.version,
        basePath: this.state.settings.basePath,
        csrfHeader: 'X-Requested-With',
        csrfValue: CSRF_VALUE,
        sslHelperAvailable: this.sslHelperAvailable,
        loginMode: effectiveLoginMode(this.state.settings),
        activationRequired: ownerActivationRequired(this.state),
        minPasswordLength: 8,
        theme: normalizeTheme(this.state.settings.theme),
      });
    });
    add('POST', '/api/auth/login', 'public', (ctx) => this._handleLogin(ctx));
    add('POST', '/api/auth/activate', 'public', (ctx) => this._handleActivate(ctx));
    add('POST', '/api/auth/logout', 'auth', (ctx) => {
      const state = this.state;
      removeSession(state, ctx.session.tokenHash);
      this._audit(ctx.principal, 'auth.logout', '');
      this.store.save();
      sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': this._cookie(ctx.req, '', 0) });
    });
    add('GET', '/api/auth/me', 'auth', (ctx) => {
      sendJson(ctx.res, 200, { user: publicPrincipal(ctx.principal), session: this._sessionView(ctx.session) });
    });
    add('POST', '/api/auth/change-password', 'auth', (ctx) => this._handleChangePassword(ctx));

    add('GET', '/api/dashboard', 'dashboard', (ctx) => this._handleDashboard(ctx));
    add('GET', '/api/stats/traffic', 'dashboard', (ctx) => this._handleTrafficStats(ctx));

    add('GET', '/api/inbounds', 'inbounds.read', (ctx) => {
      sendJson(ctx.res, 200, {
        inbounds: this.state.inbounds.map((inbound) => this._inboundView(inbound, ctx.principal)),
        publicHost: effectivePublicHost({ publicHost: '' }, this.state.settings),
        basePath: this.state.settings.basePath,
      });
    });
    add('POST', '/api/inbounds', 'inbounds.write', (ctx) => this._handleCreateInbound(ctx));
    add('PUT', '/api/inbounds/:id', 'inbounds.write', (ctx) => this._handleUpdateInbound(ctx));
    add('DELETE', '/api/inbounds/:id', 'inbounds.write', (ctx) => this._handleDeleteInbound(ctx));
    add('POST', '/api/inbounds/:id/start', 'inbounds.write', (ctx) => this._handleStartInbound(ctx));
    add('POST', '/api/inbounds/:id/stop', 'inbounds.write', (ctx) => this._handleStopInbound(ctx));
    add('POST', '/api/inbounds/:id/restart', 'inbounds.write', (ctx) => this._handleRestartInbound(ctx));
    // Proxy users live inside an inbound container and own their credentials/links.
    add('POST', '/api/inbounds/:id/users', 'inbounds.write', (ctx) => this._handleCreateProxyUser(ctx));
    add('PATCH', '/api/inbounds/:id/users/:userId', 'inbounds.write', (ctx) => this._handleUpdateProxyUser(ctx));
    add('POST', '/api/inbounds/:id/users/:userId/regenerate', 'inbounds.write', (ctx) => this._handleRegenerateProxyUser(ctx));
    add('POST', '/api/inbounds/:id/users/:userId/reset-usage', 'inbounds.write', (ctx) => this._handleResetProxyUserUsage(ctx));
    add('DELETE', '/api/inbounds/:id/users/:userId', 'inbounds.write', (ctx) => this._handleDeleteProxyUser(ctx));
    add('GET', '/api/inbounds/:id/logs', 'inbounds.write', (ctx) => {
      const { inbound } = this._findInbound(ctx.params.id);
      const status = this.runtime.getStatus(inbound.id);
      sendJson(ctx.res, 200, { logs: status.logs || [], state: { status: status.status, lastError: status.lastError } });
    });

    add('GET', '/api/backups', 'backups.read', (ctx) => {
      sendJson(ctx.res, 200, {
        backups: this.backups.listBackups(),
        settings: { ...this.state.settings.backup },
        telegramEnabled: Boolean(this.state.settings.telegram.enabled),
        canManage: can(ctx.principal.role, 'backups.manage'),
      });
    });
    add('POST', '/api/backups', 'backups.manage', (ctx) => this._handleCreateBackup(ctx));
    add('PUT', '/api/backups/settings', 'backups.manage', (ctx) => {
      const settings = this.backups.updateSettings(ctx.body || {}, this._actor(ctx.principal));
      sendJson(ctx.res, 200, { settings });
    });
    add('GET', '/api/backups/:id/download', 'backups.manage', (ctx) => {
      const { record, filePath, downloadName } = this.backups.getBackupFile(ctx.params.id);
      const data = fs.readFileSync(filePath);
      this._audit(ctx.principal, 'backup.downloaded', record.file);
      this.store.save();
      ctx.res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Disposition': `attachment; filename="${downloadName}"`,
        'Cache-Control': 'no-store',
      });
      ctx.res.end(data);
    });
    // Backups are uploaded as base64 inside JSON, which inflates the size by ~33%.
    add('POST', '/api/backups/restore', 'backups.manage', (ctx) => this._handleRestoreBackup(ctx), { bodyLimit: Math.ceil((MAX_BACKUP_BYTES * 4) / 3) + 2 * 1024 * 1024 });

    add('GET', '/api/users', 'users.read', (ctx) => this._handleListUsers(ctx));
    add('POST', '/api/users', 'users.manage', (ctx) => this._handleCreateUser(ctx));
    add('PATCH', '/api/users/:id', 'users.manage', (ctx) => this._handleUpdateUser(ctx));
    add('DELETE', '/api/users/:id', 'users.manage', (ctx) => this._handleDeleteUser(ctx));

    add('GET', '/api/telegram', 'telegram.read', (ctx) => {
      sendJson(ctx.res, 200, { telegram: this._telegramView(true) });
    });
    add('PUT', '/api/telegram', 'telegram.manage', (ctx) => this._handleUpdateTelegram(ctx));
    add('POST', '/api/telegram/test', 'telegram.manage', (ctx) => this._handleTestTelegram(ctx));

    add('GET', '/api/settings/access', 'settings.read', (ctx) => {
      sendJson(ctx.res, 200, { access: this._accessView() });
    });
    add('GET', '/api/settings/access/progress', 'settings.read', (ctx) => {
      sendJson(ctx.res, 200, { progress: this._accessProgress ? deepClone(this._accessProgress) : null });
    });
    add('PUT', '/api/settings/access', 'settings.write', (ctx) => this._handleUpdateAccess(ctx));
    add('GET', '/api/settings/panel', 'settings.read', (ctx) => {
      sendJson(ctx.res, 200, this._panelSettingsView(ctx.principal, ctx.session));
    });
    add('PUT', '/api/settings/panel', 'settings.write', (ctx) => this._handleUpdateSettings(ctx));
    add('PUT', '/api/settings/panel/address', 'settings.write', (ctx) => this._handleUpdatePanelAddress(ctx));
    add('PUT', '/api/settings/owner', 'auth', (ctx) => this._handleUpdateOwner(ctx));
    add('POST', '/api/settings/sessions/revoke-others', 'auth', (ctx) => this._handleRevokeOtherSessions(ctx));
    add('GET', '/api/audit', 'audit.read', (ctx) => {
      const limit = clampInt(ctx.query.get('limit'), 1, 300, 100);
      const entries = this.state.audit.slice(-limit).reverse();
      sendJson(ctx.res, 200, { entries });
    });

    return routes;
  }

  // ------------------------------------------------------------------ auth

  _handleLogin(ctx) {
    const { req, res, body } = ctx;
    const state = this.state;
    const ip = clientIp(req);
    this._assertLoginHostAllowed(req);
    const limit = this.limiter.check(ip);
    if (!limit.allowed) {
      throw new HttpError(429, 'تلاش‌های ناموفق ورود بیش از حد مجاز بود. کمی بعد دوباره تلاش کنید.', 'rate_limited', { retryAfterSec: limit.retryAfterSec });
    }
    const password = typeof body.password === 'string' ? body.password : '';
    const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
    const ownerName = ownerUsername(state);
    const usernameNormalized = normalizeUsername(usernameRaw);
    if (ownerActivationRequired(state) && usernameNormalized === ownerName) {
      throw new HttpError(409, 'حساب مدیر اصلی هنوز فعال نشده است؛ ابتدا کد فعال‌سازی موقت را وارد کنید و نام کاربری و رمز عبور را انتخاب کنید.', 'owner_activation_required');
    }
    let principal = null;
    if (usernameRaw) {
      const username = usernameNormalized;
      if (username === ownerName) {
        // The owner also has to enter their configured username; an empty
        // username never signs anyone in.
        if (password && verifyPassword(password, state.owner.passwordHash)) principal = ownerPrincipal(state);
      } else {
        const user = state.users.find((item) => item.username === username);
        if (user && !user.disabled && password && verifyPassword(password, user.passwordHash)) {
          principal = principalForSession(state, { userId: user.id });
        }
      }
    }
    if (!principal) {
      this.limiter.recordFailure(ip);
      addAudit(state, 'anonymous', 'auth.login_failed', `ip=${ip} user=${usernameRaw || '-'}`);
      this.store.save();
      throw new HttpError(401, 'نام کاربری یا رمز عبور نادرست است.', 'invalid_credentials');
    }
    this.limiter.reset(ip);
    const ttlMs = this._sessionTtlMs();
    const { token, session } = createSession(state, principal, ttlMs, {
      ip,
      userAgent: req.headers['user-agent'] || '',
    });
    this._audit(principal, 'auth.login', `ip=${ip}`);
    this.store.save();
    sendJson(res, 200, {
      user: publicPrincipal(principal),
      session: this._sessionView(session),
      theme: normalizeTheme(state.settings.theme),
    }, {
      'Set-Cookie': this._cookie(req, token, Math.floor(ttlMs / 1000)),
    });
  }

  /**
   * First-run owner activation: trades the temporary installation code for the
   * owner's chosen username and password, then signs the new owner in.
   */
  _handleActivate(ctx) {
    const { req, res, body } = ctx;
    const state = this.state;
    const ip = clientIp(req);
    this._assertLoginHostAllowed(req);
    if (!ownerActivationRequired(state)) {
      throw new HttpError(409, 'حساب مدیر اصلی قبلاً فعال شده است.', 'owner_already_activated');
    }
    const limit = this.activationLimiter.check(ip);
    if (!limit.allowed) {
      throw new HttpError(429, 'تلاش‌های ناموفق فعال‌سازی بیش از حد مجاز بود. کمی بعد دوباره تلاش کنید.', 'rate_limited', { retryAfterSec: limit.retryAfterSec });
    }
    const activation = isPlainObject(state.owner.activation) ? state.owner.activation : null;
    if (!activation || typeof activation.codeHash !== 'string' || !activation.codeHash.startsWith('scrypt$')) {
      throw new HttpError(409, 'کد فعال‌سازی در دسترس نیست. با دستور «sudo proxygate activation-code» کد جدید بسازید.', 'activation_unavailable');
    }
    if (activation.expiresAt && Date.parse(activation.expiresAt) <= Date.now()) {
      throw new HttpError(410, 'کد فعال‌سازی منقضی شده است. با دستور «sudo proxygate activation-code» کد جدید بسازید.', 'activation_expired');
    }
    const code = typeof body.code === 'string' ? body.code : '';
    if (!verifyActivationCode(code, activation.codeHash)) {
      this.activationLimiter.recordFailure(ip);
      addAudit(state, 'anonymous', 'auth.owner_activation_failed', `ip=${ip}`);
      this.store.save();
      throw new HttpError(401, 'کد فعال‌سازی نادرست است.', 'invalid_activation_code');
    }
    if (typeof body.username !== 'string') {
      throw new HttpError(400, 'نام کاربری معتبر نیست.', 'invalid_owner_username');
    }
    const checked = validateOwnerUsernameInput(state, body.username);
    if (checked.error) throw new HttpError(400, checked.error, 'invalid_owner_username');
    const password = typeof body.password === 'string' ? body.password : '';
    const passwordError = validatePassword(password);
    if (passwordError) throw new HttpError(400, passwordError, 'weak_password');
    const at = nowIso();
    state.owner.username = checked.username;
    state.owner.passwordHash = hashPassword(password);
    state.owner.activated = true;
    state.owner.activation = null;
    state.owner.updatedAt = at;
    this.activationLimiter.reset(ip);
    const principal = ownerPrincipal(state);
    const ttlMs = this._sessionTtlMs();
    const { token, session } = createSession(state, principal, ttlMs, {
      ip,
      userAgent: req.headers['user-agent'] || '',
    });
    this._audit(principal, 'auth.owner_activated', `ip=${ip} user=${checked.username}`);
    this.store.save();
    sendJson(res, 200, {
      user: publicPrincipal(principal),
      session: this._sessionView(session),
      theme: normalizeTheme(state.settings.theme),
    }, {
      'Set-Cookie': this._cookie(req, token, Math.floor(ttlMs / 1000)),
    });
  }

  _handleChangePassword(ctx) {
    const { body, principal } = ctx;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const error = validatePassword(newPassword);
    if (error) throw new HttpError(400, error, 'weak_password');
    const state = this.state;
    let target;
    if (principal.isOwner) {
      target = state.owner;
    } else {
      target = state.users.find((item) => item.id === principal.id);
      if (!target) throw new HttpError(404, 'مدیر پیدا نشد.', 'user_not_found');
    }
    if (!verifyPassword(currentPassword, target.passwordHash)) {
      throw new HttpError(400, 'رمز عبور فعلی نادرست است.', 'invalid_current_password');
    }
    target.passwordHash = hashPassword(newPassword);
    target.updatedAt = nowIso();
    if (target === state.owner) target.updatedAt = target.updatedAt;
    removeSessionsForUser(state, principal.id, ctx.session.tokenHash);
    this._audit(principal, 'auth.password_changed', '');
    this.store.save();
    sendJson(ctx.res, 200, { ok: true });
  }

  // ------------------------------------------------------------- dashboard

  _handleDashboard(ctx) {
    const state = this.state;
    let running = 0;
    let errors = 0;
    let activeConnections = 0;
    let totalConnections = 0;
    const totals = { bytesUp: 0, bytesDown: 0 };
    let proxyUsers = 0;
    let proxyUsersEnabled = 0;
    for (const inbound of state.inbounds) {
      const st = this.runtime.getStatus(inbound.id);
      if (st.status === 'running') running += 1;
      if (st.status === 'error') errors += 1;
      const counts = proxyUserCounts(inbound, { mtprotoUsage: this._mtprotoUsageFor(inbound) });
      proxyUsers += counts.total;
      proxyUsersEnabled += counts.enabled;
      if (st.stats) {
        activeConnections += st.stats.activeConnections || 0;
        totalConnections += st.stats.totalConnections || 0;
        totals.bytesUp += st.stats.bytesUp || 0;
        totals.bytesDown += st.stats.bytesDown || 0;
      }
    }
    // The dashboard shows a compact daily traffic chart for the past week
    // (today and the six days before it) below the resource panel, so fold in
    // the latest engine counters before building the stats.
    state.traffic = normalizeTrafficState(state.traffic);
    this._sampleTraffic();
    const payload = {
      stats: {
        inboundsTotal: state.inbounds.length,
        inboundsEnabled: state.inbounds.filter((item) => item.enabled).length,
        inboundsRunning: running,
        inboundsErrors: errors,
        activeConnections,
        totalConnections,
        bytesUp: totals.bytesUp,
        bytesDown: totals.bytesDown,
        users: state.users.length + 1,
        proxyUsers,
        proxyUsersEnabled,
        backups: state.backups.length,
      },
      backup: {
        enabled: Boolean(state.settings.backup.enabled),
        intervalHours: state.settings.backup.intervalHours,
        retention: state.settings.backup.retention,
        lastBackupAt: state.settings.backup.lastBackupAt,
        lastAutoAt: state.settings.backup.lastAutoAt,
      },
      telegram: this._telegramView(false),
      system: {
        version: this.config.version,
        uptimeSec: Math.round(process.uptime()),
        memoryMB: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        resources: this.resources.sample(),
        node: process.version,
        platform: process.platform,
        domain: state.settings.domain || '',
        publicIp: state.settings.publicIp || '',
        sslEnabled: Boolean(state.settings.sslEnabled),
      },
      traffic: buildTrafficStats(state.traffic, { days: 7, weeks: 1 }),
      inbounds: state.inbounds.map((inbound) => {
        const view = this._inboundView(inbound, ctx.principal);
        // Dashboard only needs the summary, not full secrets.
        if (view.share) view.share = null;
        return {
          id: view.id,
          name: view.name,
          protocol: view.protocol,
          enabled: view.enabled,
          port: view.port,
          mode: view.mode,
          effectivePublicHost: view.effectivePublicHost,
          userCounts: view.userCounts,
          state: view.state,
          share: null,
        };
      }),
    };
    if (can(ctx.principal.role, 'audit.read')) {
      payload.recentAudit = state.audit.slice(-8).reverse();
    }
    sendJson(ctx.res, 200, payload);
  }

  _handleTrafficStats(ctx) {
    const state = this.state;
    state.traffic = normalizeTrafficState(state.traffic);
    this._sampleTraffic();
    const days = clampInt(ctx.query.get('days'), 1, 90, 14);
    const weeks = clampInt(ctx.query.get('weeks'), 1, 26, 12);
    sendJson(ctx.res, 200, buildTrafficStats(state.traffic, { days, weeks }));
  }

  // -------------------------------------------------------------- inbounds

  async _handleCreateInbound(ctx) {
    const state = this.state;
    const candidate = normalizeInbound(ctx.body || {}, { existing: null });
    assertNoPortConflict(state.inbounds, state.settings.panelPort, candidate, this._extraReservedPorts());
    state.inbounds.push(candidate);
    try {
      if (candidate.enabled) await this.runtime.start(candidate);
      else await this.runtime.stop(candidate.id);
    } catch (err) {
      state.inbounds.pop();
      await this.runtime.stop(candidate.id).catch(() => {});
      throw new HttpError(502, `راه‌اندازی اینباند ناموفق بود: ${err.message}`, 'engine_start_failed');
    }
    this._audit(ctx.principal, 'inbound.created', `${candidate.name} — ${candidate.protocol}:${candidate.port} — mode=${candidate.mode}`);
    this.store.save();
    sendJson(ctx.res, 201, { inbound: this._inboundView(candidate, ctx.principal) });
  }

  async _handleUpdateInbound(ctx) {
    const state = this.state;
    const { index, inbound: existing } = this._findInbound(ctx.params.id);
    const candidate = normalizeInbound(ctx.body || {}, { existing });
    assertNoPortConflict(state.inbounds, state.settings.panelPort, candidate, this._extraReservedPorts());
    state.inbounds[index] = candidate;
    try {
      await this.runtime.apply(candidate);
    } catch (err) {
      state.inbounds[index] = existing;
      let rollbackNote = '';
      try {
        await this.runtime.apply(existing);
      } catch (rollbackErr) {
        rollbackNote = ` (بازگردانی خودکار هم ناموفق بود: ${rollbackErr.message})`;
      }
      this.store.save();
      throw new HttpError(502, `اعمال تغییرات ناموفق بود و تنظیمات قبلی بازگردانده شد: ${err.message}${rollbackNote}`, 'engine_start_failed');
    }
    this._audit(ctx.principal, 'inbound.updated', `${candidate.name} — ${candidate.protocol}:${candidate.port} — mode=${candidate.mode}${candidate.mode === 'tunnel' && candidate.upstream ? ` → ${candidate.upstream.type}://${candidate.upstream.host}:${candidate.upstream.port}` : ''}`);
    this.store.save();
    sendJson(ctx.res, 200, { inbound: this._inboundView(candidate, ctx.principal) });
  }

  async _handleDeleteInbound(ctx) {
    const state = this.state;
    const { index, inbound } = this._findInbound(ctx.params.id);
    await this.runtime.stop(inbound.id);
    state.inbounds.splice(index, 1);
    this._audit(ctx.principal, 'inbound.deleted', `${inbound.name} — ${inbound.protocol}:${inbound.port}`);
    this.store.save();
    sendJson(ctx.res, 200, { ok: true });
  }

  async _handleStartInbound(ctx) {
    const state = this.state;
    const { inbound } = this._findInbound(ctx.params.id);
    const wasEnabled = inbound.enabled;
    inbound.enabled = true;
    try {
      await this.runtime.start(inbound);
    } catch (err) {
      inbound.enabled = wasEnabled;
      this.store.save();
      throw new HttpError(502, `روشن‌کردن اینباند ناموفق بود: ${err.message}`, 'engine_start_failed');
    }
    inbound.updatedAt = nowIso();
    this._audit(ctx.principal, 'inbound.started', `${inbound.name} — ${inbound.protocol}:${inbound.port}`);
    this.store.save();
    sendJson(ctx.res, 200, { inbound: this._inboundView(inbound, ctx.principal) });
  }

  async _handleStopInbound(ctx) {
    const state = this.state;
    const { inbound } = this._findInbound(ctx.params.id);
    inbound.enabled = false;
    inbound.updatedAt = nowIso();
    await this.runtime.stop(inbound.id);
    this._audit(ctx.principal, 'inbound.stopped', `${inbound.name} — ${inbound.protocol}:${inbound.port}`);
    this.store.save();
    sendJson(ctx.res, 200, { inbound: this._inboundView(inbound, ctx.principal) });
  }

  async _handleRestartInbound(ctx) {
    const state = this.state;
    const { inbound } = this._findInbound(ctx.params.id);
    if (!inbound.enabled) {
      throw new HttpError(400, 'اینباند غیرفعال است؛ ابتدا آن را روشن کنید.', 'inbound_disabled');
    }
    try {
      await this.runtime.start(inbound);
    } catch (err) {
      inbound.updatedAt = nowIso();
      this._audit(ctx.principal, 'inbound.restart_failed', `${inbound.name} — ${err.message}`);
      this.store.save();
      throw new HttpError(502, `راه‌اندازی مجدد ناموفق بود: ${err.message}`, 'engine_start_failed');
    }
    inbound.updatedAt = nowIso();
    this._audit(ctx.principal, 'inbound.restarted', `${inbound.name} — ${inbound.protocol}:${inbound.port}`);
    this.store.save();
    sendJson(ctx.res, 200, { inbound: this._inboundView(inbound, ctx.principal) });
  }

  // ----------------------------------------------------------- proxy users

  _serializeProxyUserFor(inbound, user, principal) {
    return serializeProxyUser(inbound, user, {
      full: can(principal.role, 'share.read'),
      settings: this.state.settings,
      mtprotoUsage: this._mtprotoUsageFor(inbound),
    });
  }

  /** Sends `{ user, inbound }` for the current state after a proxy-user mutation. */
  _sendProxyUserResult(ctx, inboundId, userId, auditAction, auditDetails, status = 200) {
    this._audit(ctx.principal, auditAction, auditDetails);
    this.store.save();
    const { inbound } = this._findInbound(inboundId);
    const user = inbound.users.find((item) => item.id === userId) || null;
    sendJson(ctx.res, status, {
      ...(user ? { user: this._serializeProxyUserFor(inbound, user, ctx.principal) } : {}),
      inbound: this._inboundView(inbound, ctx.principal),
    });
  }

  /**
   * Applies a proxy-user mutation and re-applies the inbound runtime. If the
   * engine fails to restart, the previous users list is restored and the
   * rollback is attempted before reporting the error.
   */
  async _applyProxyUserChange(inbound, mutate) {
    const before = deepClone(inbound.users || []);
    const result = mutate();
    try {
      await this.runtime.apply(inbound);
    } catch (err) {
      inbound.users = before;
      let rollbackNote = '';
      try {
        await this.runtime.apply(inbound);
      } catch (rollbackErr) {
        rollbackNote = ` (بازگردانی خودکار هم ناموفق بود: ${rollbackErr.message})`;
      }
      this.store.save();
      throw new HttpError(502, `اعمال تغییرات کاربر ناموفق بود و وضعیت قبلی بازگردانده شد: ${err.message}${rollbackNote}`, 'engine_start_failed');
    }
    return result;
  }

  async _handleCreateProxyUser(ctx) {
    const { inbound } = this._findInbound(ctx.params.id);
    const created = await this._applyProxyUserChange(inbound, () => createProxyUser(inbound, ctx.body || {}));
    this._sendProxyUserResult(
      ctx,
      inbound.id,
      created.id,
      'proxy_user.created',
      `${inbound.name} / ${created.name} (${created.username})`,
      201,
    );
  }

  async _handleUpdateProxyUser(ctx) {
    const { inbound } = this._findInbound(ctx.params.id);
    const updated = await this._applyProxyUserChange(inbound, () => updateProxyUser(inbound, ctx.params.userId, ctx.body || {}));
    this._sendProxyUserResult(
      ctx,
      inbound.id,
      updated.id,
      'proxy_user.updated',
      `${inbound.name} / ${updated.name} (${updated.username}) — enabled=${Boolean(updated.enabled)}`,
    );
  }

  async _handleRegenerateProxyUser(ctx) {
    const { inbound } = this._findInbound(ctx.params.id);
    const rotated = await this._applyProxyUserChange(inbound, () => regenerateProxyUser(inbound, ctx.params.userId));
    this._sendProxyUserResult(
      ctx,
      inbound.id,
      rotated.id,
      'proxy_user.credentials_regenerated',
      `${inbound.name} / ${rotated.name} (${rotated.username})`,
    );
  }

  async _handleDeleteProxyUser(ctx) {
    const { inbound } = this._findInbound(ctx.params.id);
    const removed = await this._applyProxyUserChange(inbound, () => deleteProxyUser(inbound, ctx.params.userId));
    this._audit(ctx.principal, 'proxy_user.deleted', `${inbound.name} / ${removed.name} (${removed.username})`);
    this.store.save();
    const fresh = this._findInbound(inbound.id).inbound;
    sendJson(ctx.res, 200, { ok: true, inbound: this._inboundView(fresh, ctx.principal) });
  }

  /**
   * Resets a proxy user's consumed-traffic counter. The engine is stopped
   * first so final counters are flushed and no live connection can race the
   * reset; for MTProto the Telemt quota state file is zeroed while stopped.
   */
  async _handleResetProxyUserUsage(ctx) {
    const { inbound } = this._findInbound(ctx.params.id);
    const { user } = findProxyUser(inbound, ctx.params.userId);
    await this.runtime.stop(inbound.id);
    const beforeUsers = deepClone(inbound.users || []);
    const previousUsed = (inbound.users.find((item) => item.id === user.id) || user).usedBytes || 0;
    try {
      resetProxyUserUsage(inbound, user.id);
      if (inbound.protocol === 'mtproto') this._resetMtprotoUsageFile(inbound, user.username);
      await this.runtime.apply(inbound);
    } catch (err) {
      inbound.users = beforeUsers;
      let rollbackNote = '';
      try {
        await this.runtime.apply(inbound);
      } catch (rollbackErr) {
        rollbackNote = ` (بازگردانی خودکار هم ناموفق بود: ${rollbackErr.message})`;
      }
      this.store.save();
      throw new HttpError(502, `صفرکردن مصرف کاربر ناموفق بود: ${err.message}${rollbackNote}`, 'engine_start_failed');
    }
    this._sendProxyUserResult(
      ctx,
      inbound.id,
      user.id,
      'proxy_user.usage_reset',
      `${inbound.name} / ${user.name} (${user.username}) — previous=${previousUsed}`,
    );
  }

  // --------------------------------------------------------------- backups

  async _handleCreateBackup(ctx) {
    const body = ctx.body || {};
    const wantsTelegram = Boolean(body.sendToTelegram);
    const telegramReady = Boolean(this.state.settings.telegram.enabled);
    const result = await this.backups.createBackup({
      kind: 'manual',
      actor: this._actor(ctx.principal),
      sendToTelegram: wantsTelegram && telegramReady,
    });
    sendJson(ctx.res, 201, {
      backup: result.record,
      telegram: wantsTelegram && !telegramReady
        ? { ok: false, sent: 0, failed: [], error: 'ربات تلگرام فعال نیست.' }
        : result.telegram,
    });
  }

  async _handleRestoreBackup(ctx) {
    const body = ctx.body || {};
    if (typeof body.data !== 'string' || !body.data.trim()) {
      throw new HttpError(400, 'محتوای فایل بکاپ ارسال نشده است.', 'backup_data_missing');
    }
    const raw = body.data.replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(raw)) {
      throw new HttpError(400, 'محتوای Base64 فایل بکاپ معتبر نیست.', 'invalid_backup');
    }
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length === 0) throw new HttpError(400, 'فایل بکاپ خالی است.', 'invalid_backup');
    if (buffer.length > MAX_BACKUP_BYTES) throw new HttpError(413, 'حجم فایل بکاپ بیش از حد مجاز است.', 'payload_too_large');
    const summary = await this.backups.restoreBackup(buffer, {
      actor: this._actor(ctx.principal),
    });
    // The restored state intentionally invalidates every existing session.
    sendJson(ctx.res, 200, { ok: true, summary }, { 'Set-Cookie': this._cookie(ctx.req, '', 0) });
  }

  // ----------------------------------------------------------------- users

  _handleListUsers(ctx) {
    const state = this.state;
    const owner = {
      id: 'owner',
      username: ownerUsername(state),
      displayName: 'مدیر اصلی',
      role: 'owner',
      roleLabel: 'مدیر اصلی',
      disabled: false,
      isOwner: true,
      createdAt: state.owner.createdAt || null,
      updatedAt: state.owner.updatedAt || null,
    };
    sendJson(ctx.res, 200, { users: [owner, ...state.users.map(publicUser)] });
  }

  _handleCreateUser(ctx) {
    const body = ctx.body || {};
    const state = this.state;
    const username = normalizeUsername(body.username);
    if (typeof body.password !== 'string') throw new HttpError(400, 'رمز عبور را وارد کنید.', 'weak_password');
    const role = String(body.role || 'admin').toLowerCase();
    if (!SUBUSER_ROLES.includes(role)) {
      throw new HttpError(400, 'نقش انتخاب‌شده معتبر نیست؛ تنها نقش مدیر (admin) پشتیبانی می‌شود.', 'invalid_role');
    }
    let user;
    try {
      user = createSubuser(state, {
        username,
        password: body.password,
        role,
        displayName: cleanString(body.displayName, 64),
      });
    } catch (err) {
      throw new HttpError(400, err.message, 'invalid_user');
    }
    this._audit(ctx.principal, 'user.created', `${user.username} (${user.role})`);
    this.store.save();
    sendJson(ctx.res, 201, { user: publicUser(user) });
  }

  _handleUpdateUser(ctx) {
    const state = this.state;
    const user = state.users.find((item) => item.id === ctx.params.id);
    if (!user) throw new HttpError(404, 'مدیر پیدا نشد.', 'user_not_found');
    const body = ctx.body || {};
    if (body.role !== undefined) {
      const role = String(body.role).toLowerCase();
      if (!SUBUSER_ROLES.includes(role)) throw new HttpError(400, 'نقش انتخاب‌شده معتبر نیست؛ تنها نقش مدیر (admin) پشتیبانی می‌شود.', 'invalid_role');
      user.role = role;
    }
    if (body.displayName !== undefined) {
      user.displayName = cleanString(body.displayName, 64) || user.username;
    }
    if (body.disabled !== undefined) {
      user.disabled = Boolean(body.disabled);
      if (user.disabled) removeSessionsForUser(state, user.id);
    }
    if (body.password !== undefined && body.password !== null && body.password !== '') {
      if (typeof body.password !== 'string') throw new HttpError(400, 'رمز عبور معتبر نیست.', 'weak_password');
      const error = validatePassword(body.password);
      if (error) throw new HttpError(400, error, 'weak_password');
      user.passwordHash = hashPassword(body.password);
      user.mustChangePassword = false;
      removeSessionsForUser(state, user.id);
    }
    user.updatedAt = nowIso();
    this._audit(ctx.principal, 'user.updated', `${user.username} (role=${user.role}, disabled=${Boolean(user.disabled)})`);
    this.store.save();
    sendJson(ctx.res, 200, { user: publicUser(user) });
  }

  _handleDeleteUser(ctx) {
    const state = this.state;
    const index = state.users.findIndex((item) => item.id === ctx.params.id);
    if (index === -1) throw new HttpError(404, 'مدیر پیدا نشد.', 'user_not_found');
    const [removed] = state.users.splice(index, 1);
    removeSessionsForUser(state, removed.id);
    this._audit(ctx.principal, 'user.deleted', removed.username);
    this.store.save();
    sendJson(ctx.res, 200, { ok: true });
  }

  // -------------------------------------------------------------- telegram

  async _handleUpdateTelegram(ctx) {
    const state = this.state;
    const body = ctx.body || {};
    const s = state.settings.telegram;
    const enabled = body.enabled === undefined ? Boolean(s.enabled) : Boolean(body.enabled);
    let botToken = body.botToken === undefined ? s.botToken : String(body.botToken).trim();
    if (botToken && !/^\d{5,15}:[A-Za-z0-9_-]{20,120}$/.test(botToken)) {
      throw new HttpError(400, 'فرمت توکن ربات تلگرام معتبر نیست (قالب: 123456:ABC...).', 'invalid_bot_token');
    }
    if (enabled && !botToken) {
      throw new HttpError(400, 'برای فعال‌سازی ربات، توکن آن را وارد کنید.', 'invalid_bot_token');
    }
    let adminChatIds = s.adminChatIds;
    if (body.adminChatIds !== undefined) {
      let rawParts = [];
      if (Array.isArray(body.adminChatIds)) rawParts = body.adminChatIds.map((x) => String(x).trim()).filter(Boolean);
      else if (typeof body.adminChatIds === 'string') rawParts = body.adminChatIds.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
      else if (body.adminChatIds !== null) throw new HttpError(400, 'فهرست شناسه‌های چت معتبر نیست.', 'invalid_chat_ids');
      const invalid = rawParts.filter((id) => !/^-?\d{3,20}$/.test(id));
      if (invalid.length > 0) {
        throw new HttpError(400, `شناسه چت نامعتبر: ${invalid.slice(0, 3).join('، ')} — شناسه‌ها باید عددی باشند (مثلاً 123456789).`, 'invalid_chat_ids');
      }
      adminChatIds = normalizeAdminChatIds(rawParts);
    }
    const tokenChanged = botToken !== s.botToken;
    s.enabled = enabled;
    s.botToken = botToken;
    s.adminChatIds = adminChatIds;
    s.lastError = '';
    s.status = enabled ? 'starting' : 'disabled';
    if (tokenChanged) {
      s.lastUpdateId = 0;
      s.username = '';
    }
    this._audit(ctx.principal, 'telegram.updated', `enabled=${enabled} tokenChanged=${tokenChanged} admins=${adminChatIds.length}`);
    this.store.save();
    await this.telegram.reload();
    // Persist any immediate status change (e.g. missing token handled above).
    this.store.save();
    sendJson(ctx.res, 200, { telegram: this._telegramView(true) });
  }

  async _handleTestTelegram(ctx) {
    if (!this.state.settings.telegram.botToken) {
      throw new HttpError(400, 'ابتدا توکن ربات را ذخیره کنید.', 'invalid_bot_token');
    }
    if (!this.state.settings.telegram.adminChatIds.length) {
      throw new HttpError(400, 'حداقل یک Chat ID مدیر وارد کنید.', 'invalid_chat_ids');
    }
    let result;
    try {
      result = await this.telegram.testConnection();
    } catch (err) {
      throw new HttpError(502, `ارسال پیام آزمایشی ناموفق بود: ${err.message}`, 'telegram_test_failed');
    }
    this._audit(ctx.principal, 'telegram.tested', `sent=${result.sent} failed=${result.failed.length}`);
    this.store.save();
    sendJson(ctx.res, 200, { result });
  }

  // ----------------------------------------------------------- access / ssl

  _setAccessStep(progress, id, status, detail) {
    const step = progress.steps.find((item) => item.id === id);
    if (!step) return;
    const at = nowIso();
    if (status === 'active') {
      step.startedAt = at;
      progress.currentStep = id;
    } else if (status === 'done' || status === 'failed' || status === 'skipped') {
      step.finishedAt = at;
      if (progress.currentStep === id) progress.currentStep = '';
    }
    step.status = status;
    if (detail !== undefined) step.detail = detail;
  }

  async _handleUpdateAccess(ctx) {
    const state = this.state;
    const prev = state.settings;
    const body = ctx.body || {};
    const domainProvided = body.domain !== undefined;
    const rawDomain = domainProvided ? String(body.domain ?? '').trim() : String(prev.domain || '');
    // Entering a domain automatically enables automatic HTTPS when the helper is
    // installed; an explicit sslEnabled value from the caller always wins.
    const explicitSsl = body.sslEnabled !== undefined && body.sslEnabled !== null;
    let sslEnabled;
    if (explicitSsl) sslEnabled = Boolean(body.sslEnabled);
    else if (!rawDomain) sslEnabled = false;
    else if (domainProvided && this.sslHelperAvailable) sslEnabled = true;
    else sslEnabled = Boolean(prev.sslEnabled);
    const loginModeProvided = body.loginMode !== undefined
      && body.loginMode !== null
      && String(body.loginMode).trim() !== '';
    // One unified public panel port serves both domain and IP; a legacy
    // httpsPort in the request body is ignored. Enabling automatic HTTPS
    // always forces domain-only login (IP sign-in is disabled completely).
    const candidate = normalizeAccessInput({
      domain: domainProvided ? body.domain : prev.domain,
      publicIp: body.publicIp !== undefined ? body.publicIp : prev.publicIp,
      sslEnabled,
      loginMode: loginModeProvided ? body.loginMode : prev.loginMode,
    }, { loginModeExplicit: loginModeProvided });
    if (this._accessUpdateInProgress) {
      throw new HttpError(409, 'یک به‌روزرسانی دسترسی و SSL دیگر در حال انجام است. تا پایان آن صبر کنید.', 'access_update_in_progress');
    }
    if (this._panelAddressBusy) {
      throw new HttpError(409, 'یک تغییر پورت یا مسیر پنل دیگر در حال انجام است. کمی بعد دوباره تلاش کنید.', 'panel_address_in_progress');
    }
    this._accessUpdateInProgress = true;
    const publicPort = clampInt(prev.panelPort, 1, 65535, 8080);
    const progress = createAccessProgress({ ...candidate, panelPort: publicPort });
    this._accessProgress = progress;
    const runner = this.sslRunner;
    const sslWasActive = this._sslProxyActive(prev);
    const enabling = Boolean(candidate.sslEnabled);
    const needsDisable = !enabling && Boolean(prev.sslEnabled || prev.sslApplied);
    const snapshot = {
      domain: prev.domain,
      publicIp: prev.publicIp,
      sslEnabled: prev.sslEnabled,
      sslApplied: prev.sslApplied,
      loginMode: prev.loginMode,
      panelPort: prev.panelPort,
      internalPanelPort: prev.internalPanelPort,
      httpsPort: prev.httpsPort,
      updatedAt: prev.updatedAt,
    };
    let helperApplied = false;
    let stateMutated = false;
    let newServer = null; // A listener that was bound but is not committed yet.
    let oldServer = null; // The previous public listener that was closed early.
    let oldServerClosedEarly = false;
    let listenerSwapped = false;
    let internalPort = null;

    const rollbackHelper = async () => {
      const rollback = { attempted: true, ok: false, error: '', target: 'disabled' };
      try {
        if (sslWasActive && snapshot.domain) {
          rollback.target = snapshot.domain;
          await runner(['apply', snapshot.domain, String(snapshot.internalPanelPort), String(publicPort)]);
        } else {
          await runner(['disable']);
        }
        rollback.ok = true;
      } catch (rbErr) {
        rollback.error = rbErr && rbErr.message ? rbErr.message : String(rbErr);
        this.logger.error?.(`ssl rollback failed: ${rollback.error}`);
      }
      progress.rollback = rollback;
    };

    try {
      if (!enabling && sslWasActive && (publicPort === 80 || publicPort === 443)) {
        // Disabling automatic HTTPS moves Node back onto the public panel port.
        // Ports 80/443 stay reserved for Caddy's ACME/redirect role, so ask the
        // admin to pick another public panel port in Settings first.
        throw new HttpError(400, 'برای غیرفعال‌سازی HTTPS خودکار، ابتدا پورت پنل را در بخش تنظیمات به پورتی غیر از ۸۰ و ۴۴۳ تغییر دهید.', 'panel_port_change_required');
      }

      // Step 1: DNS record check (only meaningful when automatic HTTPS is enabled).
      if (!candidate.sslEnabled) {
        this._setAccessStep(progress, 'dns', 'skipped', 'HTTPS خودکار غیرفعال است؛ بررسی DNS لازم نیست.');
      } else if (!candidate.publicIp) {
        this._setAccessStep(progress, 'dns', 'skipped', 'آی‌پی عمومی تنظیم نشده است؛ بررسی رکورد DNS انجام نشد.');
      } else {
        this._setAccessStep(progress, 'dns', 'active', 'در حال بررسی رکورد DNS دامنه…');
        let records;
        try {
          records = await dnsLookupWithTimeout(this.dnsLookup, candidate.domain, this.dnsTimeoutMs, candidate.publicIp);
        } catch (err) {
          const reason = err && err.message ? err.message : String(err);
          const message = `بررسی رکورد DNS ناموفق بود: ${reason}`;
          this._setAccessStep(progress, 'dns', 'failed', message);
          throw new HttpError(400, message, 'dns_check_failed');
        }
        const addresses = (Array.isArray(records) ? records : [])
          .map((item) => (typeof item === 'string' ? item : (item && item.address) || ''))
          .map((item) => String(item).trim().toLowerCase().replace(/^\[|\]$/g, ''))
          .filter(Boolean);
        if (!addresses.length) {
          const message = `هیچ رکورد A یا AAAA برای دامنهٔ ${candidate.domain} پیدا نشد.`;
          this._setAccessStep(progress, 'dns', 'failed', message);
          throw new HttpError(400, message, 'dns_check_failed');
        }
        if (!addresses.includes(candidate.publicIp.toLowerCase())) {
          const message = `رکورد DNS دامنه (${addresses.join('، ')}) به IP سرور (${candidate.publicIp}) اشاره نمی‌کند.`;
          this._setAccessStep(progress, 'dns', 'failed', message);
          throw new HttpError(400, message, 'dns_check_failed');
        }
        this._setAccessStep(progress, 'dns', 'done', `رکورد DNS دامنه به IP سرور اشاره می‌کند (${addresses.join('، ')}).`);
      }

      // Step 2: helper config + listener transition.
      //  - Enabling from HTTP: bind Node on a loopback port and release the
      //    public port so Caddy can take it over.
      //  - Staying enabled: re-apply Caddy for the (possibly new) domain using
      //    the existing internal port and the unified public port.
      //  - Disabling: stop Caddy and bind Node on the public panel port again.
      if (enabling) {
        this._setAccessStep(progress, 'helper', 'active', 'در حال نوشتن پیکربندی Caddy و بارگذاری مجدد…');
        const needsLoopbackBind = !sslWasActive;
        const preferred = clampInt(prev.internalPanelPort, 1, 65535, DEFAULT_INTERNAL_PANEL_PORT);
        if (needsLoopbackBind) {
          const forbidden = [publicPort, 80, 443, ...(state.inbounds || []).map((inbound) => Number(inbound.port))];
          try {
            const bound = await this._bindLoopbackServer(this._loopbackPortCandidates(preferred, forbidden));
            newServer = bound.server;
            internalPort = bound.port;
          } catch (err) {
            const message = err && err.message ? err.message : String(err);
            this._setAccessStep(progress, 'helper', 'failed', message);
            throw err instanceof HttpError ? err : new HttpError(400, `آماده‌سازی شنود داخلی پنل ناموفق بود: ${message}`, 'internal_port_unavailable');
          }
          // Release the public port for Caddy without killing the connection
          // serving this very request: server.close() stops accepting new
          // connections immediately while the in-flight response survives.
          oldServer = this.httpServer;
          if (oldServer) {
            try { oldServer.close(); } catch { /* ignore */ }
            oldServerClosedEarly = true;
          }
        } else {
          internalPort = preferred;
        }
        try {
          await runner(['apply', candidate.domain, String(internalPort), String(publicPort)]);
        } catch (err) {
          const message = err && err.message ? err.message : String(err);
          this._setAccessStep(progress, 'helper', 'failed', message);
          throw err;
        }
        helperApplied = true;
        this._setAccessStep(progress, 'helper', 'done', `پیکربندی Caddy برای دامنهٔ ${candidate.domain} روی پورت ${publicPort} اعمال شد.`);
      } else if (needsDisable) {
        this._setAccessStep(progress, 'helper', 'active', 'در حال غیرفعال‌سازی HTTPS خودکار و توقف Caddy…');
        try {
          await runner(['disable']);
        } catch (err) {
          const message = err && err.message ? err.message : String(err);
          this._setAccessStep(progress, 'helper', 'failed', message);
          throw err;
        }
        helperApplied = true;
        this._setAccessStep(progress, 'helper', 'done', 'HTTPS خودکار غیرفعال شد و سرویس Caddy متوقف گردید.');
      } else {
        this._setAccessStep(progress, 'helper', 'skipped', 'تغییری در پیکربندی HTTPS لازم نبود.');
      }

      if (enabling) {
        // Step 3 & 4: verify the issued certificate and the HTTPS panel route.
        this._setAccessStep(progress, 'certificate', 'active', 'در حال دریافت و بررسی گواهی SSL دامنه…');
        try {
          await retryProbe(() => this.certProbe({
            host: '127.0.0.1',
            port: publicPort,
            servername: candidate.domain,
            timeoutMs: Math.min(8000, Math.max(500, this.sslProbeTimeoutMs)),
          }), { timeoutMs: this.sslProbeTimeoutMs, intervalMs: this.sslProbeIntervalMs });
        } catch (err) {
          const reason = err && err.message ? err.message : String(err);
          this._setAccessStep(progress, 'certificate', 'failed', reason);
          throw new HttpError(502, `بررسی گواهی SSL ناموفق بود: ${reason}`, 'ssl_certificate_failed');
        }
        this._setAccessStep(progress, 'certificate', 'done', `گواهی SSL دامنهٔ ${candidate.domain} با موفقیت صادر و تأیید شد.`);

        this._setAccessStep(progress, 'https', 'active', 'در حال بررسی دسترسی پنل از طریق HTTPS…');
        const hostHeader = `${candidate.domain}${publicPort !== 443 ? `:${publicPort}` : ''}`;
        try {
          const result = await retryProbe(() => this.httpsProbe({
            host: '127.0.0.1',
            port: publicPort,
            servername: candidate.domain,
            path: `${prev.basePath}/`,
            hostHeader,
            timeoutMs: Math.min(8000, Math.max(500, this.httpsProbeTimeoutMs)),
          }), { timeoutMs: this.httpsProbeTimeoutMs, intervalMs: this.sslProbeIntervalMs });
          const status = result && result.status ? result.status : 200;
          this._setAccessStep(progress, 'https', 'done', `پنل از طریق HTTPS در دسترس است (کد ${status}).`);
        } catch (err) {
          const reason = err && err.message ? err.message : String(err);
          this._setAccessStep(progress, 'https', 'failed', reason);
          throw new HttpError(502, `بررسی دسترسی HTTPS پنل ناموفق بود: ${reason}`, 'ssl_https_probe_failed');
        }
      } else {
        this._setAccessStep(progress, 'certificate', 'skipped', 'HTTPS خودکار غیرفعال است؛ گواهی SSL بررسی نشد.');
        this._setAccessStep(progress, 'https', 'skipped', 'HTTPS خودکار غیرفعال است؛ دسترسی HTTPS بررسی نشد.');
        if (sslWasActive) {
          // Bring Node back onto the public panel port over HTTP.
          newServer = await this._bindHttpServer(publicPort);
        }
      }

      // Every step succeeded: only now persist the new access settings.
      prev.domain = candidate.domain;
      prev.publicIp = candidate.publicIp;
      prev.sslEnabled = candidate.sslEnabled;
      prev.loginMode = candidate.loginMode;
      prev.sslApplied = candidate.sslEnabled;
      prev.panelPort = publicPort;
      prev.httpsPort = publicPort;
      if (enabling && !sslWasActive) prev.internalPanelPort = internalPort;
      prev.updatedAt = nowIso();
      stateMutated = true;
      this._audit(
        ctx.principal,
        'access.updated',
        `domain=${candidate.domain || '-'} ip=${candidate.publicIp || '-'} ssl=${candidate.sslEnabled} port=${publicPort} login=${candidate.loginMode}`,
      );
      this.store.save();

      // Commit the listener transition now that the state is persisted.
      if (newServer) {
        const replacement = newServer;
        newServer = null;
        const previousServer = this.httpServer;
        this.httpServer = replacement;
        this.config.port = publicPort;
        if (previousServer) {
          oldServer = previousServer;
          listenerSwapped = true;
          this._retiredServers.push(previousServer);
          this._retireAfterResponse(previousServer, ctx.res);
        }
      }

      progress.active = false;
      progress.ok = true;
      progress.finishedAt = nowIso();
      progress.message = candidate.sslEnabled
        ? 'تنظیمات دسترسی و HTTPS با موفقیت اعمال شد.'
        : 'تنظیمات دسترسی ذخیره شد.';
      sendJson(ctx.res, 200, { access: this._accessView(), progress: deepClone(progress) });
    } catch (err) {
      const failedIdx = progress.steps.findIndex((step) => step.status === 'failed');
      if (failedIdx !== -1) {
        for (let i = failedIdx + 1; i < progress.steps.length; i += 1) {
          if (progress.steps[i].status === 'pending') {
            this._setAccessStep(progress, progress.steps[i].id, 'skipped', 'به دلیل خطای مرحلهٔ قبل انجام نشد.');
          }
        }
      } else {
        for (const step of progress.steps) {
          if (step.status === 'pending' || step.status === 'active') {
            this._setAccessStep(progress, step.id, 'skipped', 'به دلیل خطای مرحلهٔ قبل انجام نشد.');
          }
        }
      }
      if (stateMutated) {
        Object.assign(prev, snapshot);
        stateMutated = false;
      }
      if (newServer) {
        const extra = newServer;
        newServer = null;
        try { extra.close(); } catch { /* ignore */ }
        if (typeof extra.closeAllConnections === 'function') {
          try { extra.closeAllConnections(); } catch { /* ignore */ }
        }
      }
      if (helperApplied) {
        // Caddy was rewritten but a later step failed; restore the previous config.
        await rollbackHelper();
      }
      if (oldServerClosedEarly && oldServer && !listenerSwapped) {
        // Enabling closed the public HTTP listener early but failed; bring a
        // fresh listener back on the public port now that Caddy is rolled back.
        try {
          const fresh = await this._bindHttpServer(publicPort);
          this.httpServer = fresh;
          this._retiredServers.push(oldServer);
          this._retireAfterResponse(oldServer, ctx.res);
        } catch (bindErr) {
          this.logger.error?.(`failed to restore public listener on port ${publicPort}: ${bindErr && bindErr.message ? bindErr.message : bindErr}`);
        }
      }
      progress.active = false;
      progress.ok = false;
      progress.code = (err && err.code) || 'access_update_failed';
      progress.message = (err && err.message) || 'اعمال تنظیمات دسترسی ناموفق بود.';
      progress.finishedAt = nowIso();
      const snapshotProgress = deepClone(progress);
      const status = err instanceof HttpError ? err.status : 502;
      const code = err instanceof HttpError ? err.code : 'access_update_failed';
      const message = err instanceof HttpError ? err.message : `اعمال تنظیمات دسترسی ناموفق بود: ${progress.message}`;
      throw new HttpError(status, message, code, { ...(err && err.details ? err.details : {}), progress: snapshotProgress });
    } finally {
      this._accessUpdateInProgress = false;
    }
  }

  // ------------------------------------------------------- panel settings

  async _handleUpdateSettings(ctx) {
    const state = this.state;
    const s = state.settings;
    const body = ctx.body || {};
    const sessionTtlHours = body.sessionTtlHours === undefined
      ? s.sessionTtlHours
      : settingInt(body.sessionTtlHours, 1, 720, 'مدت اعتبار نشست باید بین ۱ تا ۷۲۰ ساعت باشد.');
    const loginMaxFailures = body.loginMaxFailures === undefined
      ? s.loginMaxFailures
      : settingInt(body.loginMaxFailures, 3, 20, 'حداکثر تلاش ناموفق ورود باید بین ۳ تا ۲۰ باشد.');
    const loginBlockMinutes = body.loginBlockMinutes === undefined
      ? s.loginBlockMinutes
      : settingInt(body.loginBlockMinutes, 1, 120, 'مدت قفل‌شدن ورود باید بین ۱ تا ۱۲۰ دقیقه باشد.');
    const currentTheme = normalizeTheme(s.theme);
    let theme = currentTheme;
    if (body.theme !== undefined) {
      if (!isPlainObject(body.theme)) {
        throw new HttpError(400, 'ساختار تنظیمات تم معتبر نیست.', 'invalid_theme');
      }
      const merged = { ...currentTheme };
      for (const key of Object.keys(THEME_DEFAULTS)) {
        if (body.theme[key] === undefined) continue;
        const value = body.theme[key];
        if (typeof value !== 'string' || !THEME_OPTIONS[key].includes(value)) {
          throw new HttpError(400, `مقدار انتخاب‌شده برای «${key}» در تنظیمات تم معتبر نیست.`, 'invalid_theme');
        }
        merged[key] = value;
      }
      theme = normalizeTheme(merged);
    }

    s.sessionTtlHours = sessionTtlHours;
    s.loginMaxFailures = loginMaxFailures;
    s.loginBlockMinutes = loginBlockMinutes;
    s.theme = theme;
    s.updatedAt = nowIso();
    this._syncLoginLimiter();
    this._audit(
      ctx.principal,
      'settings.updated',
      `ttl=${sessionTtlHours}h maxFailures=${loginMaxFailures} lock=${loginBlockMinutes}m theme=${theme.accent}/${theme.snow}/${theme.snowDensity}/${theme.background}/${theme.radius}/${theme.density}`,
    );
    this.store.save();
    sendJson(ctx.res, 200, {
      settings: {
        sessionTtlHours,
        loginMaxFailures,
        loginBlockMinutes,
        theme,
      },
      session: this._sessionView(ctx.session),
    });
  }

  async _handleUpdatePanelAddress(ctx) {
    const state = this.state;
    const s = state.settings;
    const body = ctx.body || {};
    const prevPort = Number(s.panelPort);
    const prevBasePath = s.basePath;
    const sslActive = this._sslProxyActive(s);
    let nextPort = prevPort;
    if (body.panelPort !== undefined) {
      const raw = String(body.panelPort ?? '').trim();
      const port = Number(raw);
      // One unified public port: while automatic HTTPS is active the same port
      // serves HTTPS through Caddy, so 443 is allowed (80 stays reserved for
      // Caddy's ACME challenge / redirect). Without HTTPS 80 and 443 are off-limits.
      const validPort = /^\d{1,5}$/.test(raw)
        && Number.isInteger(port)
        && port >= 1
        && port <= 65535
        && port !== 80
        && (sslActive || port !== 443);
      if (!validPort) {
        throw new HttpError(
          400,
          sslActive
            ? 'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.'
            : 'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳) باشد.',
          'invalid_panel_port',
        );
      }
      nextPort = port;
    }
    let nextBasePath = prevBasePath;
    if (body.basePath !== undefined) {
      if (typeof body.basePath !== 'string') {
        throw new HttpError(400, 'مسیر پنل معتبر نیست.', 'invalid_base_path');
      }
      try {
        nextBasePath = normalizeBasePathInput(body.basePath);
      } catch (err) {
        throw new HttpError(400, err.message, 'invalid_base_path');
      }
    }
    const portChanged = nextPort !== prevPort;
    const pathChanged = nextBasePath !== prevBasePath;
    if (!portChanged && !pathChanged) {
      throw new HttpError(400, 'هیچ تغییری برای ذخیره وارد نشده است.', 'no_changes');
    }
    if (portChanged) {
      if (sslActive && Number(s.internalPanelPort) === nextPort) {
        throw new HttpError(400, 'پورت پنل نمی‌تواند با پورت داخلی شنود پنل یکسان باشد.', 'panel_port_conflict');
      }
      const collision = (state.inbounds || []).find((inbound) => Number(inbound.port) === nextPort);
      if (collision) {
        throw new HttpError(400, `پورت ${nextPort} توسط اینباند «${collision.name}» استفاده می‌شود.`, 'panel_port_conflict');
      }
    }
    if (this._panelAddressBusy) {
      throw new HttpError(409, 'یک تغییر پورت یا مسیر پنل دیگر در حال انجام است. کمی بعد دوباره تلاش کنید.', 'panel_address_in_progress');
    }
    if (this._accessUpdateInProgress) {
      throw new HttpError(409, 'یک به‌روزرسانی دسترسی و SSL دیگر در حال انجام است. تا پایان آن صبر کنید.', 'access_update_in_progress');
    }
    this._panelAddressBusy = true;
    let newServer = null;
    let sslReapplied = false;
    try {
      if (portChanged && !sslActive) {
        // No reverse proxy in front: Node itself moves to the new public port.
        try {
          newServer = await this._bindHttpServer(nextPort);
        } catch (err) {
          if (err instanceof HttpError) throw err;
          throw new HttpError(400, `پورت ${nextPort} قابل استفاده نیست: ${err.message}`, 'panel_port_unavailable');
        }
      }
      if (sslActive && portChanged) {
        // Caddy owns the public port. Node keeps listening on the loopback
        // internal port; only Caddy's public HTTPS port is rewritten.
        try {
          await this.sslRunner(['apply', s.domain, String(s.internalPanelPort), String(nextPort)]);
          sslReapplied = true;
        } catch (err) {
          const message = err && err.message ? err.message : String(err);
          throw new HttpError(502, `اعمال تنظیمات SSL برای پورت جدید ناموفق بود: ${message}`, 'ssl_helper_failed');
        }
      }
      const rawToken = parseCookies(ctx.req)[COOKIE_NAME] || '';
      const remainingTtlSec = ctx.session && ctx.session.expiresAt
        ? Math.max(1, Math.floor((Date.parse(ctx.session.expiresAt) - Date.now()) / 1000))
        : Math.floor(this._sessionTtlMs() / 1000);
      s.basePath = nextBasePath;
      s.panelPort = nextPort;
      // Compatibility alias: always mirrors the unified public panel port.
      s.httpsPort = nextPort;
      s.updatedAt = nowIso();
      this.config.port = nextPort;
      const auditLength = state.audit.length;
      this._audit(ctx.principal, 'settings.panel_address_updated', `port=${prevPort}->${nextPort} path=${prevBasePath}->${nextBasePath}`);
      try {
        this.store.save();
      } catch (err) {
        s.basePath = prevBasePath;
        s.panelPort = prevPort;
        s.httpsPort = prevPort;
        this.config.port = prevPort;
        state.audit.length = auditLength;
        if (sslReapplied) {
          try {
            await this.sslRunner(['apply', s.domain, String(s.internalPanelPort), String(prevPort)]);
          } catch (rbErr) {
            this.logger.error?.(`ssl rollback failed: ${rbErr && rbErr.message ? rbErr.message : rbErr}`);
          }
        }
        throw err;
      }
      if (newServer) {
        const replacement = newServer;
        newServer = null;
        const previousServer = this.httpServer;
        this.httpServer = replacement;
        if (previousServer) {
          this._retiredServers.push(previousServer);
          this._retireAfterResponse(previousServer, ctx.res);
        }
      }
      const headers = {};
      if (pathChanged && rawToken) {
        headers['Set-Cookie'] = [
          serializeCookie(COOKIE_NAME, '', {
            path: prevBasePath,
            maxAge: 0,
            httpOnly: true,
            secure: requestIsHttps(ctx.req),
            sameSite: 'Strict',
          }),
          serializeCookie(COOKIE_NAME, rawToken, {
            path: nextBasePath,
            maxAge: remainingTtlSec,
            httpOnly: true,
            secure: requestIsHttps(ctx.req),
            sameSite: 'Strict',
          }),
        ];
      }
      sendJson(ctx.res, 200, {
        ok: true,
        changed: { panelPort: portChanged, basePath: pathChanged, sslReapplied },
        address: { panelPort: nextPort, basePath: nextBasePath },
        previous: { panelPort: prevPort, basePath: prevBasePath },
        access: this._accessView(),
        panel: this._panelSettingsView(ctx.principal, ctx.session),
      }, headers);
    } catch (err) {
      if (newServer) {
        const extra = newServer;
        newServer = null;
        try { extra.close(); } catch { /* ignore */ }
        if (typeof extra.closeAllConnections === 'function') {
          try { extra.closeAllConnections(); } catch { /* ignore */ }
        }
      }
      if (err instanceof HttpError) throw err;
      throw new HttpError(500, `ذخیرهٔ پورت یا مسیر پنل ناموفق بود: ${err && err.message ? err.message : err}`, 'panel_address_update_failed');
    } finally {
      this._panelAddressBusy = false;
    }
  }

  async _handleUpdateOwner(ctx) {
    const state = this.state;
    const principal = ctx.principal;
    if (!principal.isOwner) {
      throw new HttpError(403, 'فقط مدیر اصلی می‌تواند نام کاربری و رمز عبور را تغییر دهد.', 'forbidden');
    }
    const body = ctx.body || {};
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    if (!currentPassword || !verifyPassword(currentPassword, state.owner.passwordHash)) {
      throw new HttpError(400, 'رمز عبور فعلی نادرست است.', 'invalid_current_password');
    }
    const previousUsername = ownerUsername(state);
    let nextUsername = previousUsername;
    if (body.username !== undefined && body.username !== null) {
      if (typeof body.username !== 'string') {
        throw new HttpError(400, 'نام کاربری معتبر نیست.', 'invalid_owner_username');
      }
      const checked = validateOwnerUsernameInput(state, body.username);
      if (checked.error) throw new HttpError(400, checked.error, 'invalid_owner_username');
      nextUsername = checked.username;
    }
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const usernameChanged = nextUsername !== previousUsername;
    const passwordChanged = newPassword.length > 0;
    if (!usernameChanged && !passwordChanged) {
      throw new HttpError(400, 'هیچ تغییری برای ذخیره وارد نشده است.', 'no_changes');
    }
    if (passwordChanged) {
      const error = validatePassword(newPassword);
      if (error) throw new HttpError(400, error, 'weak_password');
    }
    if (usernameChanged) state.owner.username = nextUsername;
    if (passwordChanged) state.owner.passwordHash = hashPassword(newPassword);
    state.owner.updatedAt = nowIso();
    // Sign out every other owner session; the session making this change stays.
    removeSessionsForUser(state, 'owner', ctx.session.tokenHash);
    if (usernameChanged) this._audit(principal, 'auth.username_changed', `${previousUsername} → ${nextUsername}`);
    if (passwordChanged) this._audit(principal, 'auth.password_changed', '');
    this.store.save();
    const owner = ownerPrincipal(state);
    sendJson(ctx.res, 200, {
      ok: true,
      changed: { username: usernameChanged, password: passwordChanged },
      user: publicPrincipal(owner),
      panel: this._panelSettingsView(owner, ctx.session),
    });
  }

  async _handleRevokeOtherSessions(ctx) {
    const state = this.state;
    const before = state.sessions.length;
    removeSessionsForUser(state, ctx.principal.id, ctx.session.tokenHash);
    const revoked = before - state.sessions.length;
    if (revoked > 0) {
      this._audit(ctx.principal, 'auth.sessions_revoked', `revoked=${revoked}`);
    }
    this.store.save();
    sendJson(ctx.res, 200, {
      ok: true,
      revoked,
      panel: this._panelSettingsView(ctx.principal, ctx.session),
    });
  }

  // --------------------------------------------------------- HTTP dispatch

  async _handleRequest(req, res) {
    this._setSecurityHeaders(req, res);
    const state = this.state;
    if (!state) {
      sendJson(res, 503, { error: 'پنل هنوز راه‌اندازی نشده است.' });
      return;
    }
    let parsed;
    let pathname;
    try {
      parsed = new URL(req.url, 'http://localhost');
      pathname = decodeURIComponent(parsed.pathname);
    } catch {
      sendText(res, 400, 'Bad Request');
      return;
    }
    const basePath = state.settings.basePath;
    if (pathname === basePath) {
      res.writeHead(308, { Location: `${basePath}/${parsed.search || ''}`, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (!pathname.startsWith(`${basePath}/`)) {
      sendText(res, 404, 'Not Found');
      return;
    }
    const sub = pathname.slice(basePath.length);

    if (sub === '/' || sub === '/index.html') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, 'Method Not Allowed');
        return;
      }
      const indexPath = path.join(this.config.staticDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        sendText(res, 500, 'Panel UI is missing.');
        return;
      }
      const html = fs.readFileSync(indexPath);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': CSP,
      });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }

    if (sub.startsWith('/assets/')) {
      const asset = STATIC_FILES[sub];
      if (!asset || (req.method !== 'GET' && req.method !== 'HEAD')) {
        sendText(res, 404, 'Not Found');
        return;
      }
      const filePath = path.join(this.config.staticDir, asset.file);
      if (!fs.existsSync(filePath)) {
        sendText(res, 404, 'Not Found');
        return;
      }
      const data = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': asset.type,
        'Content-Length': data.length,
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
      return;
    }

    if (!sub.startsWith('/api/')) {
      sendText(res, 404, 'Not Found');
      return;
    }

    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (mutating) {
      const csrf = String(req.headers[CSRF_HEADER] || '');
      if (csrf !== CSRF_VALUE) {
        sendJson(res, 403, { error: 'هدر محافظت CSRF ارسال نشده است.', code: 'csrf_missing' });
        return;
      }
      const origin = req.headers.origin;
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const requestHost = String(req.headers.host || '').toLowerCase();
          if (originHost !== requestHost) {
            sendJson(res, 403, { error: 'مبدأ درخواست با میزبان پنل هم‌خوانی ندارد.', code: 'origin_mismatch' });
            return;
          }
        } catch {
          sendJson(res, 403, { error: 'هدر Origin معتبر نیست.', code: 'origin_invalid' });
          return;
        }
      }
    }

    const apiPath = sub || '/';
    let matchedRoute = null;
    let params = {};
    let methodMismatch = false;
    for (const route of this.routes) {
      const match = route.regex.exec(apiPath);
      if (!match) continue;
      if (route.method !== method) {
        methodMismatch = true;
        continue;
      }
      matchedRoute = route;
      params = {};
      route.keys.forEach((key, index) => { params[key] = decodeURIComponent(match[index + 1]); });
      break;
    }
    if (!matchedRoute) {
      if (methodMismatch) sendJson(res, 405, { error: 'متد درخواست پشتیبانی نمی‌شود.', code: 'method_not_allowed' });
      else sendJson(res, 404, { error: 'مسیر API پیدا نشد.', code: 'not_found' });
      return;
    }

    let principal = null;
    let session = null;
    if (matchedRoute.permission !== 'public') {
      const cookies = parseCookies(req);
      const token = cookies[COOKIE_NAME];
      session = findSession(state, token);
      if (!session) {
        if (token) this.store.save();
        sendJson(res, 401, { error: 'احراز هویت لازم است. لطفاً دوباره وارد شوید.', code: 'unauthenticated' });
        return;
      }
      const now = Date.now();
      const lastSeen = Date.parse(session.lastSeenAt || session.createdAt || 0) || 0;
      principal = principalForSession(state, session);
      if (!principal) {
        this.store.save();
        sendJson(res, 401, { error: 'نشست معتبر نیست. لطفاً دوباره وارد شوید.', code: 'unauthenticated' });
        return;
      }
      // Track the last activity time shown in the sessions list. Persist at most
      // every 20 seconds so regular polling stays cheap.
      session.lastSeenAt = new Date(now).toISOString();
      if (now - lastSeen >= 20 * 1000) this.store.save();
      if (matchedRoute.permission !== 'auth' && !can(principal.role, matchedRoute.permission)) {
        sendJson(res, 403, { error: 'شما به این بخش دسترسی ندارید.', code: 'forbidden' });
        return;
      }
    }

    let body = {};
    if (mutating) {
      body = await readJsonBody(req, matchedRoute.bodyLimit || 1024 * 1024);
      if (!isPlainObject(body) && !Array.isArray(body)) {
        throw new HttpError(400, 'بدنه درخواست باید یک شیء JSON باشد.', 'invalid_body');
      }
    }

    const ctx = {
      req,
      res,
      params,
      query: parsed.searchParams,
      body,
      principal,
      session,
      basePath,
    };
    await matchedRoute.handler(ctx);
  }

  async handleRequest(req, res) {
    try {
      await this._handleRequest(req, res);
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) }, err.headers || {});
        return;
      }
      this.logger.error?.(`unhandled request error: ${err && err.stack ? err.stack : err}`);
      if (!res.headersSent) sendJson(res, 500, { error: 'خطای داخلی سرور رخ داد.', code: 'internal_error' });
      else res.destroy();
    }
  }

  // ------------------------------------------------------------- lifecycle

  async initialize() {
    const state = this.store.load();
    if (!state) {
      throw new Error(`فایل وضعیت پنل پیدا نشد: ${this.config.stateFile}. ابتدا دستور init را اجرا کنید.`);
    }
    pruneSessions(state);
    this.store.save();
    this._syncLoginLimiter();
    for (const inbound of state.inbounds) {
      if (!inbound.enabled) continue;
      try {
        await this.runtime.start(inbound);
      } catch (err) {
        this.logger.error?.(`failed to start inbound ${inbound.name} (${inbound.id}): ${err.message}`);
      }
    }
    this._sampleTraffic();
    this._startTrafficSampler();
    this.backups.startScheduler();
    await this.telegram.start();
  }

  async _bindHttpServer(port, host = this.config.host) {
    const server = http.createServer((req, res) => {
      this.handleRequest(req, res);
    });
    server.requestTimeout = 120000;
    server.headersTimeout = 65000;
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        if (err.code === 'EADDRINUSE') reject(new HttpError(400, `پورت ${port} در حال استفاده است و پنل نمی‌تواند روی آن گوش دهد.`, 'panel_port_in_use'));
        else reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
    server.on('error', (err) => this.logger.error?.(`http server error: ${err.message}`));
    return server;
  }

  /**
   * Loopback port candidates for Node while Caddy fronts the public HTTPS
   * port: the preferred port, the default internal port, the next one, and
   * finally an ephemeral OS-assigned port (0).
   */
  _loopbackPortCandidates(preferred, forbidden = []) {
    const blocked = new Set([80, 443]);
    for (const value of forbidden) {
      const n = Number(value);
      if (Number.isInteger(n) && n > 0) blocked.add(n);
    }
    const candidates = [];
    const add = (value) => {
      const n = Number(value);
      if (Number.isInteger(n) && n >= 1 && n <= 65535 && !blocked.has(n) && !candidates.includes(n)) candidates.push(n);
    };
    add(preferred);
    add(DEFAULT_INTERNAL_PANEL_PORT);
    add(DEFAULT_INTERNAL_PANEL_PORT + 1);
    candidates.push(0);
    return candidates;
  }

  /** Bind the loopback listener on the first free candidate and report the chosen port. */
  async _bindLoopbackServer(candidates) {
    let lastError = null;
    for (const candidate of candidates) {
      try {
        const server = await this._bindHttpServer(candidate, '127.0.0.1');
        const address = server.address();
        return { server, port: address && typeof address === 'object' ? address.port : candidate };
      } catch (err) {
        lastError = err;
        const busy = (err instanceof HttpError && err.code === 'panel_port_in_use') || (err && err.code === 'EADDRINUSE');
        if (!busy) throw err;
      }
    }
    throw lastError || new HttpError(400, 'هیچ پورت داخلی آزادی برای شنود پنل پیدا نشد.', 'internal_port_unavailable');
  }

  /** Stop accepting on a replaced listener and drop its idle sockets. */
  _retireServer(server) {
    if (!server) return;
    try {
      if (server.listening) server.close();
    } catch { /* ignore */ }
    if (typeof server.closeIdleConnections === 'function') {
      try { server.closeIdleConnections(); } catch { /* ignore */ }
    }
    const timer = setTimeout(() => {
      if (typeof server.closeAllConnections === 'function') {
        try { server.closeAllConnections(); } catch { /* ignore */ }
      }
      const index = this._retiredServers.indexOf(server);
      if (index !== -1) this._retiredServers.splice(index, 1);
    }, 2000);
    if (typeof timer.unref === 'function') timer.unref();
  }

  /** Retire a replaced listener only after the triggering HTTP response has been sent. */
  _retireAfterResponse(server, res) {
    if (!server) return;
    if (res && !res.writableEnded) {
      let retired = false;
      const once = () => {
        if (retired) return;
        retired = true;
        this._retireServer(server);
      };
      res.once('finish', once);
      res.once('close', once);
      return;
    }
    this._retireServer(server);
  }

  async listen() {
    if (this.httpServer) return this.httpServer.address();
    const settings = this.state && this.state.settings;
    let server;
    if (this._portOverride !== undefined) {
      // Explicit override (tests): bind that port directly, even in SSL mode.
      this.config.port = this._portOverride;
      server = await this._bindHttpServer(this._portOverride, this.config.host);
    } else if (settings && this._sslProxyActive(settings)) {
      // Caddy serves the unified public panel port over HTTPS and proxies to
      // Node on the loopback internal port.
      const internalPort = clampInt(settings.internalPanelPort, 1, 65535, DEFAULT_INTERNAL_PANEL_PORT);
      this.config.port = clampInt(settings.panelPort, 1, 65535, this.config.port || 8080);
      server = await this._bindHttpServer(internalPort, '127.0.0.1');
    } else {
      // The saved panel port wins over the environment default so a port change
      // made in Settings survives a service restart. Tests pass portOverride: 0.
      const savedPort = settings
        ? clampInt(settings.panelPort, 1, 65535, this.config.port || 8080)
        : (this.config.port || 8080);
      this.config.port = savedPort;
      server = await this._bindHttpServer(savedPort, this.config.host);
    }
    this.httpServer = server;
    return server.address();
  }

  /** Re-apply state after a backup restore from the panel or Telegram. */
  async applyStateAfterRestore() {
    const state = this.state;
    await this.runtime.stopAll();
    for (const inbound of state.inbounds) {
      if (!inbound.enabled) continue;
      try {
        await this.runtime.start(inbound);
      } catch (err) {
        this.logger.error?.(`post-restore start failed for ${inbound.name}: ${err.message}`);
      }
    }
    this.backups.stopScheduler();
    this.backups.startScheduler();
    this.limiter.entries.clear();
    if (this.telegram.isRestoringFromBot()) {
      this.telegram.refreshAfterRestore();
    } else {
      await this.telegram.reload();
    }
  }

  async close() {
    if (this._closing) return;
    this._closing = true;
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    this._stopTrafficSampler();
    // Capture the last traffic deltas reported by still-running engines.
    try {
      if (this.state) this._sampleTraffic();
    } catch {
      // best effort on shutdown
    }
    this.backups.stopScheduler();
    await this.telegram.stop();
    await this.runtime.shutdown();
    // Persist the final flushed usage counters reported during shutdown.
    if (this.state) {
      try {
        this.store.save();
      } catch (err) {
        this.logger.error?.(`failed to persist final state: ${err.message}`);
      }
    }
    const servers = [];
    if (this.httpServer) {
      servers.push(this.httpServer);
      this.httpServer = null;
    }
    for (const retired of this._retiredServers.splice(0)) servers.push(retired);
    await Promise.all(servers.map((server) => new Promise((resolve) => {
      try {
        server.close(() => resolve());
      } catch {
        resolve();
      }
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      setTimeout(resolve, 1500).unref?.();
    })));
  }
}

module.exports = {
  Application,
  COOKIE_NAME,
  CSRF_HEADER,
  CSRF_VALUE,
  STATIC_FILES,
  CSP,
};
