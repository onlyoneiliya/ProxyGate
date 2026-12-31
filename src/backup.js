'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  HttpError,
  nowIso,
  generateId,
  toInt,
  clampInt,
  deepClone,
} = require('./util');
const { addAudit, normalizeImportedState } = require('./state');

const MAGIC = Buffer.from('PGBK1', 'ascii');
const AAD = Buffer.from('proxygate-backup-v1', 'utf8');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
const FILE_RE = /^[A-Za-z0-9._-]+\.pgbackup$/;

function deriveKey(key, salt) {
  return crypto.scryptSync(String(key), salt, 32, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function prepareStateForBackup(state) {
  const copy = deepClone(state);
  copy.sessions = [];
  copy.backups = [];
  if (Array.isArray(copy.audit)) copy.audit = copy.audit.slice(-100);
  if (copy.settings) {
    copy.settings.ssl = {};
    if (copy.settings.telegram) {
      copy.settings.telegram.status = copy.settings.telegram.enabled ? 'starting' : 'disabled';
      copy.settings.telegram.lastError = '';
      copy.settings.telegram.lastPollAt = null;
      copy.settings.telegram.username = '';
    }
  }
  return copy;
}

function encryptBackup(state, backupKey) {
  if (typeof backupKey !== 'string' || backupKey.length < 8) {
    throw new Error('کلید رمزنگاری بکاپ باید حداقل ۸ کاراکتر باشد.');
  }
  const payload = {
    format: 'proxygate-backup',
    version: 1,
    createdAt: nowIso(),
    state: prepareStateForBackup(state),
  };
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(backupKey, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, ciphertext]);
}

function decryptBackup(buffer, backupKey) {
  if (!Buffer.isBuffer(buffer) || buffer.length < HEADER_LEN + 2 || buffer.length > MAX_BACKUP_BYTES) {
    throw new HttpError(400, 'فایل بکاپ معتبر نیست یا حجم آن بیش از حد مجاز است.', 'invalid_backup');
  }
  if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new HttpError(400, 'فایل انتخاب‌شده یک بکاپ ProxyGate نیست.', 'invalid_backup');
  }
  let offset = MAGIC.length;
  const salt = buffer.subarray(offset, offset + SALT_LEN); offset += SALT_LEN;
  const iv = buffer.subarray(offset, offset + IV_LEN); offset += IV_LEN;
  const tag = buffer.subarray(offset, offset + TAG_LEN); offset += TAG_LEN;
  const ciphertext = buffer.subarray(offset);
  try {
    const key = deriveKey(backupKey, salt);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const payload = JSON.parse(plaintext.toString('utf8'));
    if (!payload || payload.format !== 'proxygate-backup' || payload.version !== 1 || !payload.state) {
      throw new Error('unexpected backup payload');
    }
    return payload;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'فایل بکاپ با کلید رمزنگاری این سرور سازگار نیست یا فایل آسیب دیده است.', 'backup_decrypt_failed');
  }
}

function backupFileName(kind) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const safeKind = ['manual', 'auto', 'telegram', 'pre-restore'].includes(kind) ? kind : 'manual';
  return `proxygate-${stamp}-${safeKind}-${crypto.randomBytes(2).toString('hex')}.pgbackup`;
}

class BackupService {
  constructor({ config, store, logger = console, telegram = null, onAfterRestore = null }) {
    this.config = config;
    this.store = store;
    this.logger = logger;
    this.telegram = telegram;
    this.onAfterRestore = onAfterRestore;
    this.backupsDir = config.backupsDir;
    this._chain = Promise.resolve();
    this._timer = null;
    this._running = false;
  }

  _serialize(task) {
    const next = this._chain.then(task, task);
    this._chain = next.catch(() => {});
    return next;
  }

  _prune(state) {
    const retention = clampInt(state.settings.backup.retention, 1, 100, 10);
    const sorted = state.backups.slice().sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const removed = [];
    while (sorted.length > retention) {
      const old = sorted.shift();
      removed.push(old);
      const target = path.join(this.backupsDir, path.basename(String(old.file || '')));
      try {
        if (FILE_RE.test(path.basename(target)) && fs.existsSync(target)) fs.unlinkSync(target);
      } catch (err) {
        this.logger.error?.(`failed to prune backup ${target}: ${err.message}`);
      }
    }
    if (removed.length > 0) {
      const keepIds = new Set(sorted.map((item) => item.id));
      state.backups = state.backups.filter((item) => keepIds.has(item.id));
    }
    return removed;
  }

  async createBackup({ kind = 'manual', actor = 'system', sendToTelegram = false } = {}) {
    return this._serialize(async () => {
      const state = this.store.state;
      const backupKey = state.settings.backupKey;
      const buffer = encryptBackup(state, backupKey);
      fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
      const file = backupFileName(kind);
      const filePath = path.join(this.backupsDir, file);
      fs.writeFileSync(filePath, buffer, { mode: 0o600 });
      try {
        fs.chmodSync(filePath, 0o600);
      } catch {
        // best-effort on non-POSIX filesystems
      }
      const at = nowIso();
      const record = {
        id: generateId('bkp_', 8),
        file,
        kind: ['manual', 'auto', 'telegram', 'pre-restore'].includes(kind) ? kind : 'manual',
        size: buffer.length,
        createdAt: at,
        createdBy: String(actor).slice(0, 80),
        encrypted: 'aes-256-gcm',
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      };
      state.backups.push(record);
      state.settings.backup.lastBackupAt = at;
      if (kind === 'auto') state.settings.backup.lastAutoAt = at;
      this._prune(state);
      addAudit(state, actor, 'backup.created', `${record.file} (${record.kind})`);
      this.store.save();

      let telegramResult = null;
      if (sendToTelegram && this.telegram && state.settings.telegram.enabled) {
        try {
          telegramResult = await this.telegram.sendBackupFile(filePath, {
            caption: `📦 بکاپ ProxyGate\n${record.file}\nحجم: ${buffer.length} بایت\n\nاین فایل با کلید داخلی سرور رمزگذاری شده و از بخش «بکاپ‌ها» در پنل یا دکمهٔ «بازیابی بکاپ» در ربات تلگرام همین سرور قابل بازیابی است.`,
          });
        } catch (err) {
          telegramResult = { ok: false, error: err.message };
        }
      }
      return { record, filePath, telegram: telegramResult };
    });
  }

  async createAutoBackup() {
    return this.createBackup({ kind: 'auto', actor: 'system', sendToTelegram: true });
  }

  isAutoDue(now = Date.now()) {
    const state = this.store.state;
    const cfg = state.settings.backup;
    if (!cfg.enabled) return false;
    const hours = clampInt(cfg.intervalHours, 1, 168, 12);
    const base = Date.parse(cfg.lastAutoAt || state.createdAt || nowIso());
    return !Number.isFinite(base) || now - base >= hours * 60 * 60 * 1000;
  }

  startScheduler() {
    if (this._timer) return;
    this._running = true;
    const tick = async () => {
      if (!this._running) return;
      try {
        if (this.isAutoDue()) {
          await this.createAutoBackup();
          this.logger.log?.('automatic backup created');
        }
      } catch (err) {
        this.logger.error?.(`automatic backup failed: ${err.message}`);
      }
    };
    // Check shortly after boot, then once a minute.
    this._timer = setInterval(() => { tick(); }, 60 * 1000);
    if (typeof this._timer.unref === 'function') this._timer.unref();
    const first = setTimeout(() => { tick(); }, 3000);
    if (typeof first.unref === 'function') first.unref();
  }

  stopScheduler() {
    this._running = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  updateSettings({ enabled, intervalHours, retention }, actor = 'system') {
    const state = this.store.state;
    const cfg = state.settings.backup;
    if (enabled !== undefined) cfg.enabled = Boolean(enabled);
    if (intervalHours !== undefined) {
      const hours = toInt(intervalHours, NaN);
      if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
        throw new HttpError(400, 'فاصله بکاپ خودکار باید بین ۱ تا ۱۶۸ ساعت باشد.', 'invalid_backup_settings');
      }
      cfg.intervalHours = hours;
    }
    if (retention !== undefined) {
      const keep = toInt(retention, NaN);
      if (!Number.isInteger(keep) || keep < 1 || keep > 100) {
        throw new HttpError(400, 'تعداد بکاپ‌های نگهداری‌شده باید بین ۱ تا ۱۰۰ باشد.', 'invalid_backup_settings');
      }
      cfg.retention = keep;
    }
    this._prune(state);
    addAudit(state, actor, 'backup.settings', `enabled=${cfg.enabled} interval=${cfg.intervalHours}h retention=${cfg.retention}`);
    this.store.save();
    return { ...cfg };
  }

  listBackups() {
    const state = this.store.state;
    return state.backups
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((item) => ({
        ...item,
        exists: fs.existsSync(path.join(this.backupsDir, path.basename(String(item.file || '')))),
      }));
  }

  getBackupFile(id) {
    const state = this.store.state;
    const record = state.backups.find((item) => item.id === id);
    if (!record) throw new HttpError(404, 'بکاپ مورد نظر پیدا نشد.', 'backup_not_found');
    const base = path.basename(String(record.file || ''));
    if (!FILE_RE.test(base)) throw new HttpError(400, 'نام فایل بکاپ معتبر نیست.', 'invalid_backup');
    const filePath = path.join(this.backupsDir, base);
    if (!fs.existsSync(filePath)) throw new HttpError(404, 'فایل بکاپ روی دیسک موجود نیست.', 'backup_file_missing');
    return { record, filePath, downloadName: base };
  }

  async restoreBackup(buffer, { actor = 'system', skipPreBackup = false } = {}) {
    return this._serialize(async () => {
      const current = this.store.state;
      const payload = decryptBackup(buffer, current.settings.backupKey);

      // Keep a safety copy of the current state before replacing it.
      if (!skipPreBackup) {
        try {
          const safety = encryptBackup(current, current.settings.backupKey);
          fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
          const name = backupFileName('pre-restore');
          fs.writeFileSync(path.join(this.backupsDir, name), safety, { mode: 0o600 });
        } catch (err) {
          this.logger.error?.(`pre-restore backup failed: ${err.message}`);
        }
      }

      const next = normalizeImportedState(payload.state, current);
      // Keep metadata only for backup files that really exist on this server.
      const existingFiles = new Set(fs.existsSync(this.backupsDir) ? fs.readdirSync(this.backupsDir) : []);
      next.backups = (Array.isArray(current.backups) ? current.backups : []).filter((item) => existingFiles.has(path.basename(String(item.file || ''))));
      addAudit(next, actor, 'backup.restored', `sourceCreatedAt=${payload.createdAt || 'unknown'}`);
      this.store.setState(next);
      this.store.save();

      let warnings = [];
      if (typeof this.onAfterRestore === 'function') {
        try {
          await this.onAfterRestore();
        } catch (err) {
          warnings.push(`اعمال تنظیمات پس از بازیابی با هشدار انجام شد: ${err.message}`);
        }
      }
      return {
        restoredAt: nowIso(),
        sourceCreatedAt: payload.createdAt || null,
        inbounds: next.inbounds.length,
        users: next.users.length,
        proxyUsers: next.inbounds.reduce((sum, inbound) => sum + (Array.isArray(inbound.users) ? inbound.users.length : 0), 0),
        warnings,
      };
    });
  }
}

module.exports = {
  BackupService,
  encryptBackup,
  decryptBackup,
  deriveKey,
  prepareStateForBackup,
  MAGIC,
  MAX_BACKUP_BYTES,
};
