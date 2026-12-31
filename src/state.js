'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { nowIso, generateId, generatePassword, isPlainObject, deepClone, clampInt } = require('./util');
const { migrateInbound } = require('./inbounds');
const { defaultTrafficState, normalizeTrafficState } = require('./traffic');
const { coerceLoginMode, DEFAULT_INTERNAL_PANEL_PORT } = require('./ssl');

const SCHEMA_VERSION = 1;
const MAX_AUDIT_ENTRIES = 500;

// Panel appearance customization (Settings → Theme). Every value is a small
// whitelisted identifier; the static UI maps each one to CSS variables.
const THEME_DEFAULTS = Object.freeze({
  accent: 'blue',
  snow: 'white',
  snowDensity: 'normal',
  background: 'midnight',
  radius: 'rounded',
  density: 'comfortable',
});

const THEME_OPTIONS = Object.freeze({
  accent: Object.freeze(['blue', 'violet', 'emerald', 'rose', 'amber', 'cyan', 'red']),
  snow: Object.freeze(['white', 'gold', 'purple', 'cyan', 'off']),
  snowDensity: Object.freeze(['light', 'normal', 'heavy']),
  background: Object.freeze(['midnight', 'obsidian', 'violet', 'ocean']),
  radius: Object.freeze(['rounded', 'soft', 'square']),
  density: Object.freeze(['comfortable', 'compact']),
});

function defaultThemeSettings() {
  return { ...THEME_DEFAULTS };
}

/** Returns a clean, complete theme object; missing or unknown values fall back. */
function normalizeTheme(value, fallback = THEME_DEFAULTS) {
  const base = isPlainObject(fallback) ? fallback : THEME_DEFAULTS;
  const source = isPlainObject(value) ? value : {};
  const result = {};
  for (const key of Object.keys(THEME_DEFAULTS)) {
    const allowed = THEME_OPTIONS[key];
    const candidate = typeof source[key] === 'string' ? source[key] : '';
    const fallbackValue = typeof base[key] === 'string' && allowed.includes(base[key]) ? base[key] : THEME_DEFAULTS[key];
    result[key] = allowed.includes(candidate) ? candidate : fallbackValue;
  }
  return result;
}

function generateBasePath() {
  return `/pg-${generateId('', 8)}`;
}

/**
 * Normalize and validate the panel's secret base path. Used by `init`, the
 * Settings endpoint that changes the panel address and anything else that
 * accepts a base path from the user.
 */
function normalizeBasePathInput(value) {
  let input = String(value ?? '').trim();
  if (!input) throw new Error('مسیر پنل نمی‌تواند خالی باشد.');
  if (!input.startsWith('/')) input = `/${input}`;
  input = input.replace(/\/+$/, '');
  if (input === '') throw new Error('مسیر پنل نمی‌تواند ریشه («/») باشد؛ یک مسیر مخفی انتخاب کنید.');
  if (!/^\/[A-Za-z0-9._~/-]{2,80}$/.test(input)) {
    throw new Error('مسیر پنل فقط می‌تواند شامل حروف انگلیسی، عدد، خط تیره، زیرخط، نقطه و اسلش باشد (۲ تا ۸۰ کاراکتر).');
  }
  if (input.includes('//') || input.includes('/../') || input.endsWith('/..') || input.includes('/./')) {
    throw new Error('مسیر پنل معتبر نیست.');
  }
  const reserved = new Set(['/api', '/assets', '/assets/app.js', '/assets/styles.css', '/health', '/favicon.ico']);
  if (reserved.has(input.toLowerCase())) throw new Error('این مسیر رزرو شده است؛ مسیر دیگری انتخاب کنید.');
  return input;
}

function defaultBackupSettings() {
  return {
    enabled: true,
    intervalHours: 12,
    retention: 10,
    lastAutoAt: null,
    lastBackupAt: null,
  };
}

function defaultTelegramSettings() {
  return {
    enabled: false,
    botToken: '',
    adminChatIds: [],
    lastUpdateId: 0,
    username: '',
    status: 'disabled',
    lastError: '',
    lastPollAt: null,
  };
}

function defaultSettings(overrides = {}) {
  const at = nowIso();
  return {
    basePath: generateBasePath(),
    // One unified public panel port for both domain and IP access.
    panelPort: 8080,
    // Loopback port Node listens on while Caddy serves the public HTTPS port.
    internalPanelPort: DEFAULT_INTERNAL_PANEL_PORT,
    publicIp: '',
    domain: '',
    sslEnabled: false,
    sslApplied: false,
    // Compatibility alias: always synced to panelPort (the unified public port).
    httpsPort: 8080,
    // Which host may sign in to the panel: both (default), domain only or IP only.
    loginMode: 'both',
    sessionTtlHours: 168,
    loginMaxFailures: 8,
    loginBlockMinutes: 10,
    // Internal encryption key for backup files. It never leaves the server.
    backupKey: generatePassword(32),
    backup: { ...defaultBackupSettings(), lastAutoAt: at },
    telegram: defaultTelegramSettings(),
    theme: defaultThemeSettings(),
    ...overrides,
  };
}

function createInitialState({
  passwordHash,
  basePath,
  panelPort = 8080,
  internalPanelPort = DEFAULT_INTERNAL_PANEL_PORT,
  publicIp = '',
  domain = '',
  sslEnabled = false,
}) {
  const at = nowIso();
  return {
    version: SCHEMA_VERSION,
    createdAt: at,
    updatedAt: at,
    owner: {
      username: 'admin',
      passwordHash: passwordHash || '',
      // Owners created with a password are ready to sign in; activation-code
      // installs start unactivated until the owner picks credentials.
      activated: Boolean(passwordHash),
      activation: null,
      createdAt: at,
      updatedAt: at,
    },
    users: [],
    sessions: [],
    settings: defaultSettings({
      basePath,
      panelPort,
      internalPanelPort,
      publicIp,
      domain,
      sslEnabled: Boolean(sslEnabled && domain),
    }),
    inbounds: [],
    backups: [],
    audit: [],
    traffic: defaultTrafficState(),
  };
}

function normalizeAdminChatIds(value) {
  let parts = [];
  if (Array.isArray(value)) parts = value;
  else if (typeof value === 'string') parts = value.split(/[\s,;]+/);
  const result = [];
  for (const part of parts) {
    const id = String(part ?? '').trim();
    if (!id) continue;
    if (!/^-?\d{3,20}$/.test(id)) continue;
    if (!result.includes(id)) result.push(id);
  }
  return result.slice(0, 50);
}

/**
 * Fill in fields added by newer versions without discarding unknown data.
 * Keeps the running panel safe if it reads a state file from an older install.
 */
function ensureStateShape(state) {
  if (!isPlainObject(state)) throw new Error('state must be an object');
  state.version = SCHEMA_VERSION;
  if (!isPlainObject(state.owner)) state.owner = {};
  if (!Array.isArray(state.users)) state.users = [];
  // Only the "admin" role exists for sub-admins now; legacy operator/viewer
  // accounts from older states and backups are promoted to admin.
  for (const user of state.users) {
    if (isPlainObject(user) && user.role !== 'admin') user.role = 'admin';
  }
  // Owner login username is customizable (default "admin"); older state files
  // and backups have no username stored, so fill in a safe normalized value.
  const rawOwnerName = typeof state.owner.username === 'string' ? state.owner.username.trim().toLowerCase() : '';
  let ownerName = /^[a-z0-9][a-z0-9_.-]{2,31}$/.test(rawOwnerName) && rawOwnerName !== 'owner' ? rawOwnerName : 'admin';
  if (ownerName !== 'admin' && state.users.some((user) => isPlainObject(user) && String(user.username || '').trim().toLowerCase() === ownerName)) {
    ownerName = 'admin';
  }
  state.owner.username = ownerName;
  // First-run activation: existing owners with a password hash (and every
  // older state/backup) are already activated. Installs created with a
  // temporary activation code stay unactivated until the owner chooses a
  // username and password; only the activation code hash is kept on disk.
  const ownerPasswordValid = typeof state.owner.passwordHash === 'string' && state.owner.passwordHash.startsWith('scrypt$');
  const storedActivation = isPlainObject(state.owner.activation) ? state.owner.activation : null;
  const activationHashValid = Boolean(storedActivation && typeof storedActivation.codeHash === 'string' && storedActivation.codeHash.startsWith('scrypt$'));
  if (ownerPasswordValid) {
    state.owner.activated = true;
    state.owner.activation = null;
  } else {
    state.owner.passwordHash = '';
    state.owner.activated = false;
    if (activationHashValid) {
      state.owner.activation = {
        codeHash: storedActivation.codeHash,
        createdAt: typeof storedActivation.createdAt === 'string' ? storedActivation.createdAt : nowIso(),
        expiresAt: typeof storedActivation.expiresAt === 'string' && storedActivation.expiresAt
          ? storedActivation.expiresAt
          : new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      };
    } else {
      state.owner.activation = null;
    }
  }
  if (!Array.isArray(state.sessions)) state.sessions = [];
  if (!Array.isArray(state.inbounds)) state.inbounds = [];
  // Inbounds are containers: older state files stored the single user's
  // credentials directly on the inbound. Move them into `inbound.users`.
  state.inbounds = state.inbounds.filter((inbound) => isPlainObject(inbound)).map((inbound) => migrateInbound(inbound));
  if (!Array.isArray(state.backups)) state.backups = [];
  if (!Array.isArray(state.audit)) state.audit = [];
  // Daily traffic history (for the «آمار» page); older states/backups start empty.
  state.traffic = normalizeTrafficState(state.traffic);
  state.settings = isPlainObject(state.settings) ? state.settings : {};
  // The old user-facing "backupPassphrase" became the internal, server-only
  // backup encryption key. Keep its value so existing backups still decrypt.
  if (
    (typeof state.settings.backupKey !== 'string' || state.settings.backupKey.length < 8)
    && typeof state.settings.backupPassphrase === 'string'
    && state.settings.backupPassphrase.length >= 8
  ) {
    state.settings.backupKey = state.settings.backupPassphrase;
  }
  delete state.settings.backupPassphrase;
  // Batch 22 migration: a single unified public panel port replaced the old
  // split layout (Node on panelPort + Caddy HTTPS on httpsPort). Legacy states
  // without `internalPanelPort` that had automatic HTTPS on a separate port
  // keep that old Node port as the internal loopback port and promote the old
  // HTTPS port to the unified public panel port. `httpsPort` stays in sync as
  // a compatibility alias.
  const hadInternalPort = state.settings.internalPanelPort !== undefined
    && state.settings.internalPanelPort !== null
    && state.settings.internalPanelPort !== '';
  const legacyPanelPort = clampInt(state.settings.panelPort, 1, 65535, 8080);
  const legacyHttpsPort = Number(state.settings.httpsPort);
  const legacyDomain = String(state.settings.domain || '').trim().toLowerCase();
  const legacyHttpsValid = Number.isInteger(legacyHttpsPort)
    && legacyHttpsPort >= 1
    && legacyHttpsPort <= 65535
    && legacyHttpsPort !== 80
    && legacyHttpsPort !== legacyPanelPort;
  const inboundPorts = new Set((state.inbounds || []).map((inbound) => Number(inbound && inbound.port)).filter((port) => Number.isInteger(port)));
  const legacyInternalValid = legacyPanelPort !== 80 && legacyPanelPort !== 443 && !inboundPorts.has(legacyPanelPort);
  if (!hadInternalPort && state.settings.sslEnabled && legacyDomain && legacyHttpsValid && legacyInternalValid) {
    state.settings.internalPanelPort = legacyPanelPort;
    state.settings.panelPort = legacyHttpsPort;
    state.settings.loginMode = 'domain';
  } else if (!hadInternalPort) {
    state.settings.internalPanelPort = DEFAULT_INTERNAL_PANEL_PORT;
  }
  const defaults = defaultSettings();
  for (const key of Object.keys(defaults)) {
    if (state.settings[key] === undefined || state.settings[key] === null) {
      state.settings[key] = defaults[key];
    }
  }
  if (!isPlainObject(state.settings.backup)) state.settings.backup = defaultBackupSettings();
  const backupDefaults = defaultBackupSettings();
  for (const key of Object.keys(backupDefaults)) {
    if (state.settings.backup[key] === undefined) state.settings.backup[key] = backupDefaults[key];
  }
  if (!isPlainObject(state.settings.telegram)) state.settings.telegram = defaultTelegramSettings();
  const tgDefaults = defaultTelegramSettings();
  for (const key of Object.keys(tgDefaults)) {
    if (state.settings.telegram[key] === undefined) state.settings.telegram[key] = tgDefaults[key];
  }
  state.settings.telegram.adminChatIds = normalizeAdminChatIds(state.settings.telegram.adminChatIds);
  state.settings.telegram.lastUpdateId = clampInt(state.settings.telegram.lastUpdateId, 0, Number.MAX_SAFE_INTEGER, 0);
  // Panel theme customization: backfill defaults for older states/backups and
  // clamp every field to its whitelist so a corrupted value can never leak to the UI.
  state.settings.theme = normalizeTheme(state.settings.theme);
  state.settings.sslEnabled = Boolean(state.settings.sslEnabled && state.settings.domain);
  state.settings.sslApplied = Boolean(state.settings.sslApplied && state.settings.sslEnabled);
  state.settings.publicIp = String(state.settings.publicIp || '');
  state.settings.domain = String(state.settings.domain || '').toLowerCase();
  state.settings.panelPort = clampInt(state.settings.panelPort, 1, 65535, 8080);
  let internalPanelPort = clampInt(state.settings.internalPanelPort, 1, 65535, DEFAULT_INTERNAL_PANEL_PORT);
  const invalidInternal = (value) => value === 80
    || value === 443
    || value === state.settings.panelPort
    || inboundPorts.has(value);
  if (invalidInternal(internalPanelPort)) {
    internalPanelPort = DEFAULT_INTERNAL_PANEL_PORT;
    while (invalidInternal(internalPanelPort) && internalPanelPort < 18180) internalPanelPort += 1;
  }
  state.settings.internalPanelPort = internalPanelPort;
  state.settings.httpsPort = state.settings.panelPort;
  state.settings.loginMode = coerceLoginMode(state.settings.loginMode);
  if (state.settings.sslEnabled) {
    // Automatic HTTPS disables IP sign-in completely; only the domain works.
    state.settings.loginMode = 'domain';
  } else {
    if (state.settings.loginMode === 'domain' && !state.settings.domain) state.settings.loginMode = 'both';
    if (state.settings.loginMode === 'ip' && !state.settings.publicIp) state.settings.loginMode = 'both';
  }
  state.settings.sessionTtlHours = clampInt(state.settings.sessionTtlHours, 1, 720, 168);
  state.settings.loginMaxFailures = clampInt(state.settings.loginMaxFailures, 3, 20, 8);
  state.settings.loginBlockMinutes = clampInt(state.settings.loginBlockMinutes, 1, 120, 10);
  // Idle auto-logout was removed; drop the obsolete setting from older states/backups.
  delete state.settings.sessionIdleMinutes;
  // Sessions created before activity tracking existed get a fresh lastSeenAt
  // so the sessions list shows a sensible value (it is display-only now).
  const seenAt = nowIso();
  for (const session of state.sessions) {
    if (isPlainObject(session) && (typeof session.lastSeenAt !== 'string' || !session.lastSeenAt)) {
      session.lastSeenAt = seenAt;
    }
  }
  if (!isPlainObject(state.settings.ssl)) state.settings.ssl = {};
  delete state.settings.ssl.lastOutput;
  delete state.settings.ssl.lastAttemptAt;
  return state;
}

function normalizeImportedState(imported, currentState) {
  if (!isPlainObject(imported) || imported.version !== SCHEMA_VERSION) {
    throw new Error('نسخه فایل بکاپ با این پنل سازگار نیست.');
  }
  const importedOwner = imported.owner;
  const importedOwnerHasPassword = isPlainObject(importedOwner) && typeof importedOwner.passwordHash === 'string' && importedOwner.passwordHash.startsWith('scrypt$');
  const importedOwnerHasActivation = isPlainObject(importedOwner)
    && isPlainObject(importedOwner.activation)
    && typeof importedOwner.activation.codeHash === 'string'
    && importedOwner.activation.codeHash.startsWith('scrypt$');
  if (!isPlainObject(importedOwner) || (!importedOwnerHasPassword && !importedOwnerHasActivation)) {
    throw new Error('ساختار فایل بکاپ معتبر نیست (اطلاعات مدیر اصلی ناقص است).');
  }
  if (!Array.isArray(imported.users) || !Array.isArray(imported.inbounds)) {
    throw new Error('ساختار فایل بکاپ معتبر نیست.');
  }
  const next = deepClone(imported);
  ensureStateShape(next);
  next.sessions = [];
  next.backups = [];
  next.updatedAt = nowIso();

  // Access settings describe this deployment (ports, DNS, reverse proxy) and
  // intentionally stay with the server doing the restore.
  const current = currentState.settings;
  next.settings.basePath = current.basePath;
  next.settings.panelPort = current.panelPort;
  next.settings.publicIp = current.publicIp;
  next.settings.domain = current.domain;
  next.settings.sslEnabled = current.sslEnabled;
  next.settings.sslApplied = Boolean(current.sslApplied);
  next.settings.internalPanelPort = clampInt(current.internalPanelPort, 1, 65535, DEFAULT_INTERNAL_PANEL_PORT);
  next.settings.httpsPort = current.httpsPort;
  next.settings.loginMode = coerceLoginMode(current.loginMode);
  if (next.settings.sslEnabled) {
    next.settings.loginMode = 'domain';
  } else {
    if (next.settings.loginMode === 'domain' && !next.settings.domain) next.settings.loginMode = 'both';
    if (next.settings.loginMode === 'ip' && !next.settings.publicIp) next.settings.loginMode = 'both';
  }
  // Session and login-security policy is local to this server as well.
  next.settings.sessionTtlHours = current.sessionTtlHours;
  next.settings.loginMaxFailures = current.loginMaxFailures;
  next.settings.loginBlockMinutes = current.loginBlockMinutes;
  // The backup encryption key is local to this server; keeping it lets backups
  // created here be restored again after importing someone else's backup.
  next.settings.backupKey = current.backupKey;

  // Preserve bot polling progress so old updates are not replayed.
  if (current.telegram && current.telegram.botToken === next.settings.telegram.botToken) {
    next.settings.telegram.lastUpdateId = current.telegram.lastUpdateId || 0;
  } else {
    next.settings.telegram.lastUpdateId = 0;
  }
  next.settings.telegram.status = next.settings.telegram.enabled ? 'starting' : 'disabled';
  next.settings.telegram.lastError = '';
  next.settings.telegram.lastPollAt = null;
  next.settings.telegram.username = '';
  return next;
}

function addAudit(state, actor, action, details = '') {
  if (!Array.isArray(state.audit)) state.audit = [];
  state.audit.push({
    id: generateId('aud_', 6),
    at: nowIso(),
    actor: String(actor || 'system').slice(0, 80),
    action: String(action || 'unknown').slice(0, 80),
    details: String(details || '').slice(0, 500),
  });
  if (state.audit.length > MAX_AUDIT_ENTRIES) {
    state.audit.splice(0, state.audit.length - MAX_AUDIT_ENTRIES);
  }
}

class Store {
  constructor(dataDir, stateFile) {
    this.dataDir = dataDir;
    this.stateFile = stateFile || path.join(dataDir, 'state.json');
    this.state = null;
  }

  exists() {
    return fs.existsSync(this.stateFile);
  }

  load() {
    if (!fs.existsSync(this.stateFile)) return null;
    const raw = fs.readFileSync(this.stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    this.state = ensureStateShape(parsed);
    return this.state;
  }

  setState(state) {
    this.state = ensureStateShape(state);
    return this.state;
  }

  save() {
    if (!this.state) throw new Error('state is not loaded');
    this.state.updatedAt = nowIso();
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.tmp-${process.pid}-${Date.now()}`;
    const payload = `${JSON.stringify(this.state, null, 2)}\n`;
    fs.writeFileSync(tmp, payload, { mode: 0o600 });
    fs.renameSync(tmp, this.stateFile);
    try {
      fs.chmodSync(this.stateFile, 0o600);
    } catch {
      // chmod is a best-effort hardening step on platforms without POSIX modes.
    }
  }
}

module.exports = {
  SCHEMA_VERSION,
  Store,
  createInitialState,
  defaultSettings,
  defaultBackupSettings,
  defaultTelegramSettings,
  defaultThemeSettings,
  normalizeTheme,
  THEME_DEFAULTS,
  THEME_OPTIONS,
  normalizeAdminChatIds,
  ensureStateShape,
  normalizeImportedState,
  addAudit,
  generateBasePath,
  normalizeBasePathInput,
};
