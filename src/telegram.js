'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  nowIso,
  toInt,
  deepClone,
  generatePassword,
} = require('./util');
const {
  createSubuser,
  removeSessionsForUser,
  normalizeUsername,
  validatePassword,
  validateUsername,
  ownerUsername,
  ROLE_LABELS,
} = require('./auth');
const { addAudit } = require('./state');
const { MAX_BACKUP_BYTES } = require('./backup');
const { ResourceSampler } = require('./resources');
const {
  createProxyUser,
  buildProxyUserLinks,
  validateSocksUsername,
  validateTelemtUsername,
} = require('./inbounds');

const HELP_TEXT = [
  '🤖 راهنمای ربات مدیریت ProxyGate',
  '',
  'همهٔ کارها با دکمه‌های شیشه‌ای انجام می‌شود و نیازی به نوشتن یا حفظ‌کردن دستور نیست. کافی است یکی از دکمه‌های زیر را بزنید:',
  '',
  '📊 وضعیت سامانه — نمایش وضعیت پنل، اینباندها، مدیران و مصرف پردازنده (CPU)، حافظه (RAM) و دیسک سرور',
  '🧑‍💻 ساخت کاربر پروکسی — ساخت کاربر SOCKS5 یا MTProto مرحله‌به‌مرحله: انتخاب اینباند، نام نمایشی، نام کاربری، رمز عبور، محدودیت حجم، انقضا و تعداد دستگاه',
  '🛡 ساخت مدیر پنل — ساخت مدیر جدید با نام کاربری و رمز عبور دلخواه یا رمز رندوم (نقش همهٔ مدیران «مدیر» است)',
  '👥 مدیران پنل — نمایش فهرست مدیران فرعی پنل',
  '🆔 Chat ID من — نمایش شناسهٔ چت شما برای افزودن به فهرست مدیران مجاز',
  '☁️ ساخت بکاپ — ساخت بکاپ رمزگذاری‌شده و ارسال فایل در همین چت',
  '♻️ بازیابی بکاپ — با زدن این دکمه، فایل .pgbackup را در همین چت بفرستید تا بازیابی به‌صورت خودکار انجام شود',
  '',
  'در هر مرحله از ساخت کاربر یا مدیر می‌توانید با دکمهٔ «❌ انصراف» عملیات را لغو کنید؛ در غیر این صورت پاسخ هر پرسش را در همین چت بفرستید.',
  '',
  '⚠️ پیام‌های حاوی رمز عبور پس از پردازش حذف می‌شوند، اما برای امنیت بیشتر مدیر جدید را وادار کنید رمز خود را در پنل تغییر دهد.',
].join('\n');

// A ref'd delay (unlike util.sleep) keeps the event loop alive while the poll
// loop waits between empty polls or while stop() waits for the loop to finish.
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MAIN_WELCOME = [
  '👋 به ربات مدیریت ProxyGate خوش آمدید.',
  '',
  'از دکمه‌های شیشه‌ای زیر استفاده کنید؛ همهٔ کارها بدون نوشتن دستور انجام می‌شود:',
  '• مشاهدهٔ وضعیت سامانه همراه با مصرف پردازنده (CPU)، حافظه (RAM) و دیسک',
  '• ساخت کاربر پروکسی (SOCKS5 / MTProto) به‌صورت پرسش مرحله‌به‌مرحله',
  '• ساخت مدیر پنل و مشاهدهٔ فهرست مدیران',
  '• ساخت بکاپ و بازیابی بکاپ با ارسال فایل',
].join('\n');

const RESTORE_PROMPT = [
  '♻️ بازیابی بکاپ',
  '',
  'فایل بکاپ (.pgbackup) را همین‌جا در چت ارسال کنید تا بازیابی به‌صورت خودکار انجام شود.',
  'فایل باید با همین سرور ساخته شده باشد؛ نیازی به وارد کردن عبارت عبور نیست.',
  '',
  'برای لغو، دکمهٔ «انصراف» را بزنید.',
].join('\n');

const WIZARD_CANCEL_ROW = [{ text: '❌ انصراف', callback_data: 'wiz:cancel' }];

function isNumericChatId(value) {
  return /^-?\d{3,20}$/.test(String(value ?? '').trim());
}

function mainMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '📊 وضعیت سامانه', callback_data: 'menu:status' },
        { text: '🧑‍💻 ساخت کاربر پروکسی', callback_data: 'wizard:proxy' },
      ],
      [
        { text: '🛡 ساخت مدیر پنل', callback_data: 'wizard:admin' },
        { text: '👥 مدیران پنل', callback_data: 'menu:users' },
      ],
      [
        { text: '🆔 Chat ID من', callback_data: 'menu:id' },
        { text: '☁️ ساخت بکاپ', callback_data: 'menu:backup' },
      ],
      [
        { text: '♻️ بازیابی بکاپ', callback_data: 'restore:start' },
        { text: '❓ راهنما', callback_data: 'menu:help' },
      ],
    ],
  };
}

function backupActionsKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '♻️ بازیابی بکاپ', callback_data: 'restore:start' }],
      [
        { text: '☁️ ساخت بکاپ جدید', callback_data: 'menu:backup' },
        { text: '🏠 منوی اصلی', callback_data: 'menu:main' },
      ],
    ],
  };
}

/** A short, unambiguous random password that satisfies the panel policy. */
function randomPanelPassword(length = 12) {
  const classes = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789'];
  const chars = generatePassword(length).split('');
  for (let i = 0; i < classes.length && i < chars.length; i += 1) {
    const pool = classes[i];
    chars[i] = pool[crypto.randomInt(pool.length)];
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  const candidate = chars.join('');
  return validatePassword(candidate) ? `${generatePassword(Math.max(6, length - 2))}a1` : candidate;
}

/** Accepts Persian/Arabic digits and decimal separators for numeric answers. */
function parseNumericInput(raw) {
  const text = String(raw ?? '')
    .trim()
    .replace(/[۰-۹]/g, (ch) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
    .replace(/[٫,]/g, '.')
    .replace(/\s+/g, '');
  if (!text) return NaN;
  return Number(text);
}

function proxyTypeLabel(inbound) {
  return inbound.protocol === 'mtproto' ? 'MTProto' : 'SOCKS5';
}

function formatPercent(value) {
  const n = Math.max(0, Math.min(100, Number(value) || 0));
  return `${(Math.round(n * 10) / 10).toFixed(1)}٪`;
}

function fmtBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  const units = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? String(Math.round(size)) : (Math.round(size * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return `${rounded} ${units[unit]}`;
}

function fmtNum(value) {
  return Number(value || 0).toLocaleString('en-US');
}

class TelegramService {
  constructor({ config, store, logger = console, fetchImpl = null, pollTimeoutSec = null, emptyPollDelayMs = 300 }) {
    this.config = config;
    this.store = store;
    this.logger = logger;
    this.fetch = fetchImpl || globalThis.fetch;
    this.apiBase = config.telegramApiBase;
    this.pollTimeoutSec = pollTimeoutSec === null ? config.telegramPollTimeoutSec : pollTimeoutSec;
    this.emptyPollDelayMs = emptyPollDelayMs;
    this.backups = null;
    this.runtime = null;
    const diskPath = (config && (config.dataDir || (config.stateFile ? path.dirname(config.stateFile) : ''))) || '';
    this.resourceSampler = new ResourceSampler({ diskPath });
    this._running = false;
    this._loopPromise = null;
    this._abort = null;
    this._restoringFromBot = false;
    this._wizards = new Map();
  }

  get settings() {
    return this.store.state.settings.telegram;
  }

  isAdmin(chatId) {
    return this.settings.adminChatIds.includes(String(chatId));
  }

  isRestoringFromBot() {
    return this._restoringFromBot;
  }

  async start() {
    this._running = false;
    if (this._abort) this._abort.abort();
    const s = this.settings;
    if (!s.enabled) {
      s.status = 'disabled';
      s.lastError = '';
      return;
    }
    if (!s.botToken) {
      s.status = 'error';
      s.lastError = 'توکن ربات تنظیم نشده است.';
      return;
    }
    this._running = true;
    s.status = 'running';
    s.lastError = '';
    this._abort = new AbortController();
    const signal = this._abort.signal;
    this._loopPromise = this._pollLoop(signal)
      .catch((err) => {
        if (this._running) this.logger.error?.(`telegram poll loop crashed: ${err.message}`);
      })
      .finally(() => {
        if (this._abort && this._abort.signal === signal) this._loopPromise = null;
      });
  }

  async stop() {
    this._running = false;
    if (this._abort) this._abort.abort();
    const pending = this._loopPromise;
    this._loopPromise = null;
    if (pending) {
      await Promise.race([
        pending.catch(() => {}),
        delay(1800),
      ]);
    }
  }

  async reload() {
    await this.stop();
    await this.start();
  }

  /** Called after a backup restored from Telegram; the loop keeps running with fresh state. */
  refreshAfterRestore() {
    const s = this.settings;
    if (!s.enabled) {
      s.status = 'disabled';
      s.lastError = '';
    } else if (!s.botToken) {
      s.status = 'error';
      s.lastError = 'توکن ربات تنظیم نشده است.';
    } else {
      s.status = 'running';
      s.lastError = '';
    }
  }

  _translateError(status, description) {
    if (status === 401 || status === 404) return 'توکن ربات تلگرام نامعتبر است.';
    if (status === 409) return 'ربات در جای دیگری در حال اجراست یا Webhook فعال دارد.';
    if (status === 429) return 'محدودیت نرخ تلگرام؛ کمی بعد دوباره تلاش می‌شود.';
    return description || `خطای Telegram API (HTTP ${status})`;
  }

  async _fetchWithTimeout(url, options = {}, timeoutMs = 15000, outerSignal = null) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    const onAbort = () => controller.abort();
    if (outerSignal) {
      if (outerSignal.aborted) controller.abort();
      else outerSignal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      return await this.fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (outerSignal && outerSignal.aborted) {
        const abortErr = new Error('aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (timedOut) {
        const timeoutErr = new Error('مهلت ارتباط با Telegram API تمام شد.');
        timeoutErr.code = 'ETIMEDOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onAbort);
    }
  }

  async api(method, payload = {}, { signal = null, timeoutMs = 15000 } = {}) {
    const token = this.settings.botToken;
    if (!token) throw new Error('توکن ربات تنظیم نشده است.');
    const url = `${this.apiBase}/bot${token}/${method}`;
    const res = await this._fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, timeoutMs, signal);
    let data = null;
    try {
      data = await res.json();
    } catch {
      // handled below
    }
    if (!res.ok || !data || data.ok === false) {
      const status = (data && data.error_code) || res.status;
      throw new Error(this._translateError(status, data && data.description));
    }
    return data.result;
  }

  async _apiForm(method, form) {
    const token = this.settings.botToken;
    if (!token) throw new Error('توکن ربات تنظیم نشده است.');
    const url = `${this.apiBase}/bot${token}/${method}`;
    const res = await this._fetchWithTimeout(url, { method: 'POST', body: form }, 30000);
    let data = null;
    try {
      data = await res.json();
    } catch {
      // handled below
    }
    if (!res.ok || !data || data.ok === false) {
      const status = (data && data.error_code) || res.status;
      throw new Error(this._translateError(status, data && data.description));
    }
    return data.result;
  }

  async _pollLoop(signal) {
    while (this._running && !signal.aborted) {
      const s = this.settings;
      if (!s.enabled || !s.botToken) break;
      let updates = [];
      try {
        updates = await this.api('getUpdates', {
          offset: Number(s.lastUpdateId || 0) + 1,
          timeout: this.pollTimeoutSec,
          allowed_updates: ['message', 'callback_query'],
        }, { signal, timeoutMs: (this.pollTimeoutSec + 15) * 1000 });
        if (!this._running || signal.aborted) break;
        s.status = 'running';
        s.lastError = '';
        s.lastPollAt = nowIso();
        if (!s.username) {
          try {
            const me = await this.api('getMe', {}, { signal, timeoutMs: 10000 });
            if (me && me.username) {
              s.username = String(me.username);
              this.store.save();
            }
          } catch (err) {
            if (err.name === 'AbortError') break;
          }
        }
        if (!Array.isArray(updates)) updates = [];
        for (const update of updates) {
          if (!this._running || signal.aborted) break;
          const updateId = toInt(update.update_id, NaN);
          if (Number.isFinite(updateId) && updateId > Number(s.lastUpdateId || 0)) {
            s.lastUpdateId = updateId;
          }
          try {
            await this.handleUpdate(update);
          } catch (err) {
            this.logger.error?.(`telegram update failed: ${err.message}`);
          }
          this.settings.lastPollAt = nowIso();
          this.store.save();
        }
        if (updates.length === 0 && this.emptyPollDelayMs > 0) await delay(this.emptyPollDelayMs);
      } catch (err) {
        if (!this._running || signal.aborted || err.name === 'AbortError') break;
        s.status = 'error';
        s.lastError = String(err.message || err).slice(0, 300);
        this.store.save();
        await delay(4000);
      }
    }
  }

  async sendMessage(chatId, text, extra = {}) {
    const value = String(text ?? '');
    const chunks = [];
    let rest = value;
    while (rest.length > 3900) {
      let cut = rest.lastIndexOf('\n', 3900);
      if (cut < 1000) cut = 3900;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^\n/, '');
    }
    if (rest || chunks.length === 0) chunks.push(rest);
    let last = null;
    for (let i = 0; i < chunks.length; i += 1) {
      const isLast = i === chunks.length - 1;
      const payload = {
        chat_id: String(chatId),
        text: chunks[i],
        disable_web_page_preview: true,
        ...extra,
      };
      // Inline keyboards belong to the last chunk only.
      if (!isLast) delete payload.reply_markup;
      last = await this.api('sendMessage', payload);
    }
    return last;
  }

  async answerCallback(callbackId, extra = {}) {
    if (!callbackId) return;
    try {
      await this.api('answerCallbackQuery', { callback_query_id: String(callbackId), ...extra });
    } catch {
      // Answering is best-effort; the UI removes the spinner on timeout anyway.
    }
  }

  async deleteMessage(chatId, messageId) {
    if (!messageId) return;
    try {
      await this.api('deleteMessage', { chat_id: String(chatId), message_id: messageId });
    } catch {
      // Deleting is best-effort: bots may lack permission in some chats.
    }
  }

  async sendDocument(chatId, filePath, caption = '', extra = {}) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (caption) form.append('caption', String(caption).slice(0, 1000));
    if (extra && extra.reply_markup) {
      const markup = typeof extra.reply_markup === 'string' ? extra.reply_markup : JSON.stringify(extra.reply_markup);
      form.append('reply_markup', markup);
    }
    const data = fs.readFileSync(filePath);
    form.append('document', new Blob([data]), path.basename(filePath));
    return this._apiForm('sendDocument', form);
  }

  async sendBackupFile(filePath, { caption = '', replyMarkup = null } = {}) {
    const admins = this.settings.adminChatIds.slice();
    if (admins.length === 0) return { ok: false, sent: 0, failed: [], error: 'هیچ چت ادمینی برای دریافت بکاپ تنظیم نشده است.' };
    const failed = [];
    let sent = 0;
    const markup = replyMarkup || backupActionsKeyboard();
    for (const chatId of admins) {
      try {
        await this.sendDocument(chatId, filePath, caption, { reply_markup: markup });
        sent += 1;
      } catch (err) {
        failed.push({ chatId, error: err.message });
      }
    }
    return { ok: sent > 0, sent, failed };
  }

  async testConnection() {
    const admins = this.settings.adminChatIds.slice();
    if (admins.length === 0) {
      return { ok: false, sent: 0, failed: [], error: 'حداقل یک Chat ID مدیر وارد کنید.' };
    }
    const failed = [];
    let sent = 0;
    for (const chatId of admins) {
      try {
        await this.sendMessage(chatId, '✅ اتصال ربات ProxyGate با موفقیت برقرار شد.');
        sent += 1;
      } catch (err) {
        failed.push({ chatId, error: err.message });
      }
    }
    return { ok: sent > 0, sent, failed };
  }

  async _downloadTelegramFile(fileId) {
    const info = await this.api('getFile', { file_id: fileId }, { timeoutMs: 15000 });
    if (!info || !info.file_path) throw new Error('مسیر فایل در تلگرام پیدا نشد.');
    if (Number(info.file_size || 0) > MAX_BACKUP_BYTES) throw new Error('حجم فایل بکاپ بیش از حد مجاز است.');
    const token = this.settings.botToken;
    const url = `${this.apiBase}/file/bot${token}/${info.file_path}`;
    const res = await this._fetchWithTimeout(url, { method: 'GET' }, 30000);
    if (!res.ok) throw new Error(`دریافت فایل از تلگرام ناموفق بود (HTTP ${res.status}).`);
    return Buffer.from(await res.arrayBuffer());
  }

  // --------------------------------------------------------------- backups

  async _sendBackup(chatId) {
    if (!this.backups) throw new Error('سرویس بکاپ در دسترس نیست.');
    const result = await this.backups.createBackup({ kind: 'telegram', actor: `telegram:${chatId}`, sendToTelegram: false });
    const caption = `📦 بکاپ ProxyGate — ${result.record.file}\nحجم: ${result.record.size} بایت\n\nاین فایل با کلید داخلی همین سرور رمزگذاری شده است؛ برای بازیابی، دکمهٔ «بازیابی بکاپ» را بزنید و همین فایل را ارسال کنید.`;
    await this.sendDocument(chatId, result.filePath, caption, { reply_markup: JSON.stringify(backupActionsKeyboard()) });
    return result;
  }

  async _restoreFromDocument(chatId, doc, wizard = null) {
    if (!this.backups) {
      await this.sendMessage(chatId, '❌ سرویس بکاپ در دسترس نیست.');
      return false;
    }
    let buffer;
    try {
      buffer = await this._downloadTelegramFile(doc.file_id);
    } catch (err) {
      await this.sendMessage(chatId, `❌ دریافت فایل ناموفق بود: ${err.message}`);
      return false;
    }
    this._restoringFromBot = true;
    let summary;
    try {
      summary = await this.backups.restoreBackup(buffer, {
        actor: `telegram:${chatId}`,
      });
    } catch (err) {
      this._restoringFromBot = false;
      const retryHint = wizard
        ? '\nمی‌توانید دوباره فایل .pgbackup را بفرستید یا دکمهٔ «انصراف» را بزنید.'
        : '';
      await this.sendMessage(chatId, `❌ بازیابی ناموفق بود: ${err.message}${retryHint}`);
      return false;
    }
    this._restoringFromBot = false;
    this.refreshAfterRestore();
    if (wizard) await this._cleanupWizard(chatId, wizard);
    this._wizards.delete(chatId);
    const warn = summary.warnings && summary.warnings.length ? `\n⚠️ ${summary.warnings.join(' | ')}` : '';
    try {
      await this.sendMessage(
        chatId,
        `✅ بکاپ با موفقیت بازیابی شد.\nاینباندها: ${summary.inbounds}\nمدیران پنل: ${summary.users}\nکاربران پروکسی: ${summary.proxyUsers || 0}\nبرای ادامه، دوباره در پنل وارد شوید.${warn}`,
        { reply_markup: mainMenuKeyboard() },
      );
    } catch (err) {
      this.logger.error?.(`telegram restore confirmation failed: ${err.message}`);
    }
    return true;
  }

  async _handleRestoreCommand(chatId, msg) {
    const doc = msg.document || (msg.reply_to_message && msg.reply_to_message.document);
    if (doc) {
      await this._restoreFromDocument(chatId, doc, null);
      return;
    }
    await this._startRestoreWizard(chatId);
  }

  // --------------------------------------------------------------- wizards

  _newWizard(flow) {
    return {
      flow,
      step: flow === 'proxy' ? 'inbound' : (flow === 'admin' ? 'username' : 'file'),
      data: {
        inboundId: '',
        name: '',
        username: '',
        password: '',
        dataLimitGB: 0,
        expiresInDays: 0,
        expiresAt: null,
        maxUsers: 0,
        secretMessageIds: [],
      },
      promptIds: [],
    };
  }

  async _cleanupWizard(chatId, wizard) {
    if (!wizard) return;
    const ids = new Set([...(wizard.promptIds || []), ...((wizard.data && wizard.data.secretMessageIds) || [])]);
    for (const id of ids) {
      if (id) await this.deleteMessage(chatId, id);
    }
  }

  async _cancelWizard(chatId, { silent = false } = {}) {
    const wizard = this._wizards.get(chatId);
    if (!wizard) return false;
    this._wizards.delete(chatId);
    await this._cleanupWizard(chatId, wizard);
    if (!silent) await this.sendMessage(chatId, 'عملیات لغو شد.', { reply_markup: mainMenuKeyboard() });
    return true;
  }

  async _sendWizardPrompt(chatId, wizard, text, keyboard) {
    const sent = await this.sendMessage(chatId, text, { reply_markup: keyboard });
    if (sent && sent.message_id) wizard.promptIds.push(sent.message_id);
    return sent;
  }

  async _consumePrompt(chatId, wizard, messageId) {
    if (!messageId) return;
    wizard.promptIds = (wizard.promptIds || []).filter((id) => id !== messageId);
    await this.deleteMessage(chatId, messageId);
  }

  async _editOrSend(chatId, messageId, text, keyboard) {
    if (messageId) {
      try {
        await this.api('editMessageText', {
          chat_id: String(chatId),
          message_id: messageId,
          text,
          disable_web_page_preview: true,
          reply_markup: keyboard,
        });
        return;
      } catch (err) {
        if (/not modified/i.test(String(err.message))) return;
      }
    }
    await this.sendMessage(chatId, text, { reply_markup: keyboard });
  }

  _findInbound(inboundId) {
    return this.store.state.inbounds.find((item) => item.id === inboundId) || null;
  }

  async _startProxyWizard(chatId) {
    const state = this.store.state;
    if (state.inbounds.length === 0) {
      await this.sendMessage(
        chatId,
        'هنوز هیچ اینباندی ساخته نشده است. ابتدا از پنل یک اینباند SOCKS5 یا MTProto بسازید، سپس از همین‌جا کاربر پروکسی اضافه کنید.',
        { reply_markup: mainMenuKeyboard() },
      );
      return;
    }
    const previous = this._wizards.get(chatId);
    if (previous) await this._cleanupWizard(chatId, previous);
    const wizard = this._newWizard('proxy');
    this._wizards.set(chatId, wizard);
    await this._promptProxyStep(chatId, wizard);
  }

  async _startAdminWizard(chatId) {
    const previous = this._wizards.get(chatId);
    if (previous) await this._cleanupWizard(chatId, previous);
    const wizard = this._newWizard('admin');
    this._wizards.set(chatId, wizard);
    await this._promptAdminStep(chatId, wizard);
  }

  async _startRestoreWizard(chatId) {
    const previous = this._wizards.get(chatId);
    if (previous) await this._cleanupWizard(chatId, previous);
    const wizard = this._newWizard('restore');
    this._wizards.set(chatId, wizard);
    await this._sendWizardPrompt(chatId, wizard, RESTORE_PROMPT, {
      inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'wiz:cancel' }]],
    });
  }

  _proxySteps(inbound) {
    return ['inbound', 'name', 'username', ...(inbound.protocol === 'socks5' ? ['password'] : []), 'traffic', 'expiry', 'devices', 'confirm'];
  }

  _proxyStepHeader(wizard, inbound, suffix) {
    const order = this._proxySteps(inbound);
    const index = Math.max(0, order.indexOf(wizard.step));
    return `گام ${index + 1} از ${order.length} — ${suffix}`;
  }

  _proxySummary(wizard, inbound) {
    const d = wizard.data;
    const proto = proxyTypeLabel(inbound);
    const lines = [
      '📋 خلاصهٔ کاربر پروکسی جدید:',
      `اینباند: ${inbound.name} (${proto} · پورت ${inbound.port})`,
      `نام نمایشی: ${d.name || 'همان نام کاربری (خودکار)'}`,
    ];
    if (inbound.protocol === 'socks5') {
      lines.push(`نام کاربری SOCKS5: ${d.username || 'تولید خودکار'}`);
      lines.push(`رمز عبور: ${d.password || 'تولید خودکار'}`);
    } else {
      lines.push(`شناسهٔ کاربر MTProto: ${d.username || 'تولید خودکار'}`);
      lines.push('سکرت: تولید خودکار (۳۲ کاراکتری)');
    }
    lines.push(`محدودیت حجم مصرفی: ${d.dataLimitGB > 0 ? `${d.dataLimitGB} گیگابایت` : 'نامحدود'}`);
    let expiryText = 'بدون انقضا';
    if (d.expiresInDays > 0 && d.expiresAt) {
      const date = new Date(d.expiresAt);
      expiryText = `${d.expiresInDays} روز (تا ${date.toISOString().slice(0, 10)})`;
    }
    lines.push(`انقضا: ${expiryText}`);
    lines.push(`حداکثر دستگاه / IP همزمان: ${d.maxUsers > 0 ? d.maxUsers : 'نامحدود'}`);
    lines.push('');
    lines.push('اگر اطلاعات درست است، دکمهٔ «✅ ساخت کاربر» را بزنید.');
    return lines.join('\n');
  }

  async _promptProxyStep(chatId, wizard) {
    const inbound = this._findInbound(wizard.data.inboundId);
    // On the very first step no inbound has been picked yet, so the button list
    // is built from all inbounds; every later step needs the chosen inbound.
    if (!inbound && wizard.step !== 'inbound') {
      this._wizards.delete(chatId);
      await this.sendMessage(chatId, 'اینباند انتخاب‌شده پیدا نشد؛ لطفاً دوباره تلاش کنید.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    let text = '';
    let keyboard;
    switch (wizard.step) {
      case 'inbound': {
        const rows = this.store.state.inbounds.slice(0, 20).map((item) => ([{
          text: `${item.protocol === 'mtproto' ? '🛰' : '🧦'} ${item.name} — ${proxyTypeLabel(item)} · پورت ${item.port}`,
          callback_data: `wp:in:${item.id}`,
        }]));
        rows.push(WIZARD_CANCEL_ROW);
        text = '📡 گام 1 — اینباندی که کاربر پروکسی در آن ساخته می‌شود را انتخاب کنید:';
        keyboard = { inline_keyboard: rows };
        break;
      }
      case 'name':
        text = `📝 ${this._proxyStepHeader(wizard, inbound, 'نام نمایشی کاربر را وارد کنید (مثلاً «علی»).')}\nاگر نمی‌خواهید نام نمایشی بگذارید، دکمهٔ «رد کردن» را بزنید تا نام کاربری نمایش داده شود.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '⏭ رد کردن (بدون نام دلخواه)', callback_data: 'wiz:skip' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'username':
        if (inbound.protocol === 'socks5') {
          text = `👤 ${this._proxyStepHeader(wizard, inbound, 'نام کاربری SOCKS5 را وارد کنید.')}\n۱ تا ۶۴ کاراکتر؛ حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط. اگر خالی بماند، خودکار ساخته می‌شود.`;
        } else {
          text = `👤 ${this._proxyStepHeader(wizard, inbound, 'شناسهٔ کاربر MTProto را وارد کنید (اختیاری).')}\nشناسه باید یکتا باشد؛ اگر دکمهٔ «رد کردن» را بزنید، خودکار ساخته می‌شود.`;
        }
        keyboard = {
          inline_keyboard: [
            [{ text: '⏭ رد کردن (تولید خودکار)', callback_data: 'wiz:skip' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'password':
        text = `🔑 ${this._proxyStepHeader(wizard, inbound, 'رمز عبور SOCKS5 را وارد کنید (۱ تا ۱۲۸ کاراکتر).')}\nمی‌توانید رمز رندوم بسازید یا آن را خالی بگذارید تا خودکار تولید شود. پیام حاوی رمز پس از ساخت حذف می‌شود.`;
        keyboard = {
          inline_keyboard: [
            [
              { text: '🎲 ساخت رمز رندوم', callback_data: 'wiz:genpass' },
              { text: '⏭ رد کردن (رمز خودکار)', callback_data: 'wiz:skip' },
            ],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'traffic':
        text = `📊 ${this._proxyStepHeader(wizard, inbound, 'محدودیت حجم مصرفی را به گیگابایت وارد کنید (مثلاً 10 یا 0.5).')}\nعدد ۰ یا دکمهٔ «نامحدود» یعنی بدون محدودیت حجم.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '♾ نامحدود (۰)', callback_data: 'wiz:skip' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'expiry':
        text = `⏳ ${this._proxyStepHeader(wizard, inbound, 'کاربر چند روز دیگر منقضی شود؟ (عدد صحیح، مثلاً 30)')}\nعدد ۰ یا دکمهٔ «بدون انقضا» یعنی کاربر هیچ‌وقت منقضی نمی‌شود.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '♾ بدون انقضا (۰)', callback_data: 'wiz:skip' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'devices':
        text = `📱 ${this._proxyStepHeader(wizard, inbound, 'حداکثر تعداد دستگاه / IP همزمان را وارد کنید (۰ تا ۱۰۰۰).')}\nعدد ۰ یا دکمهٔ «نامحدود» یعنی بدون محدودیت.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '♾ نامحدود (۰)', callback_data: 'wiz:skip' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'confirm':
      default:
        text = this._proxySummary(wizard, inbound);
        keyboard = {
          inline_keyboard: [
            [{ text: '✅ ساخت کاربر', callback_data: 'wiz:confirm' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
    }
    await this._sendWizardPrompt(chatId, wizard, text, keyboard);
  }

  async _promptAdminStep(chatId, wizard) {
    const d = wizard.data;
    let text = '';
    let keyboard;
    switch (wizard.step) {
      case 'username':
        text = '👤 گام 1 از 3 — نام کاربری مدیر پنل را وارد کنید.\n۳ تا ۳۲ کاراکتر؛ حروف کوچک انگلیسی، عدد، نقطه، خط تیره و زیرخط. نقش همهٔ مدیران فرعی «مدیر (admin)» است.';
        keyboard = { inline_keyboard: [WIZARD_CANCEL_ROW] };
        break;
      case 'password':
        text = `🔑 گام 2 از 3 — رمز عبور مدیر «${d.username}» را وارد کنید (حداقل ۸ کاراکتر شامل حرف و عدد).\nمی‌توانید رمز رندوم بسازید؛ پیام حاوی رمز پس از ساخت حذف می‌شود.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '🎲 ساخت رمز رندوم', callback_data: 'wiz:genpass' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
      case 'confirm':
      default:
        text = `📋 خلاصهٔ مدیر جدید:\nنام کاربری: ${d.username}\nنقش: مدیر (admin)\nرمز عبور: ${d.password}\n\nاگر اطلاعات درست است، دکمهٔ «✅ ساخت مدیر» را بزنید.`;
        keyboard = {
          inline_keyboard: [
            [{ text: '✅ ساخت مدیر', callback_data: 'wiz:confirm' }],
            WIZARD_CANCEL_ROW,
          ],
        };
        break;
    }
    await this._sendWizardPrompt(chatId, wizard, text, keyboard);
  }

  async _handleProxyInput(chatId, wizard, msg, text) {
    const inbound = this._findInbound(wizard.data.inboundId);
    if (!inbound) {
      await this._cancelWizard(chatId, { silent: true });
      await this.sendMessage(chatId, 'اینباند انتخاب‌شده پیدا نشد؛ لطفاً دوباره تلاش کنید.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    const d = wizard.data;
    const fail = async (message) => {
      await this.sendMessage(chatId, `❌ ${message}\nدوباره پاسخ دهید یا دکمهٔ «انصراف» را بزنید.`);
    };
    switch (wizard.step) {
      case 'name': {
        const name = String(text || '').replace(/\s+/g, ' ').trim();
        if (name.length > 48) { await fail('نام نمایشی حداکثر ۴۸ کاراکتر است.'); return; }
        if (/[\u0000-\u001f\u007f]/.test(name)) { await fail('نام نمایشی کاراکتر غیرمجاز دارد.'); return; }
        d.name = name;
        wizard.step = 'username';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      case 'username': {
        let username;
        try {
          username = inbound.protocol === 'socks5' ? validateSocksUsername(text) : validateTelemtUsername(text);
        } catch (err) {
          await fail(err.message);
          return;
        }
        if ((inbound.users || []).some((u) => u.username === username)) {
          await fail(inbound.protocol === 'socks5'
            ? `نام کاربری «${username}» قبلاً در این اینباند استفاده شده است.`
            : `شناسهٔ «${username}» قبلاً در این اینباند استفاده شده است.`);
          return;
        }
        d.username = username;
        wizard.step = inbound.protocol === 'socks5' ? 'password' : 'traffic';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      case 'password': {
        const password = String(text || '');
        if (!password || password.length > 128) { await fail('رمز عبور باید بین ۱ تا ۱۲۸ کاراکتر باشد.'); return; }
        if (/[\u0000-\u001f\u007f]/.test(password)) { await fail('رمز عبور کاراکتر غیرمجاز دارد.'); return; }
        d.password = password;
        if (msg.message_id) d.secretMessageIds.push(msg.message_id);
        wizard.step = 'traffic';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      case 'traffic': {
        const gb = parseNumericInput(text);
        if (!Number.isFinite(gb) || gb < 0 || gb > 1000000) {
          await fail('محدودیت حجم باید عددی نامنفی بر حسب گیگابایت باشد (مثلاً 10 یا 0.5).');
          return;
        }
        d.dataLimitGB = gb;
        wizard.step = 'expiry';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      case 'expiry': {
        const days = parseNumericInput(text);
        if (!Number.isInteger(days) || days < 0 || days > 3650) {
          await fail('مدت انقضا باید عدد صحیحی بین ۰ تا ۳۶۵۰ روز باشد.');
          return;
        }
        d.expiresInDays = days;
        d.expiresAt = days > 0 ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() : null;
        wizard.step = 'devices';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      case 'devices': {
        const maxUsers = parseNumericInput(text);
        if (!Number.isInteger(maxUsers) || maxUsers < 0 || maxUsers > 1000) {
          await fail('حداکثر دستگاه همزمان باید عدد صحیحی بین ۰ تا ۱۰۰۰ باشد.');
          return;
        }
        d.maxUsers = maxUsers;
        wizard.step = 'confirm';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      default:
        await this.sendMessage(chatId, 'برای ادامه از دکمه‌های زیر استفاده کنید؛ برای لغو دکمهٔ «انصراف» را بزنید.', {
          reply_markup: { inline_keyboard: [[{ text: '✅ ساخت کاربر', callback_data: 'wiz:confirm' }], WIZARD_CANCEL_ROW] },
        });
    }
  }

  async _handleAdminInput(chatId, wizard, msg, text) {
    const d = wizard.data;
    const fail = async (message) => {
      await this.sendMessage(chatId, `❌ ${message}\nدوباره پاسخ دهید یا دکمهٔ «انصراف» را بزنید.`);
    };
    if (wizard.step === 'username') {
      const normalized = normalizeUsername(text);
      const state = this.store.state;
      const usernameError = validateUsername(normalized);
      if (usernameError) { await fail(usernameError); return; }
      if (normalized === 'admin' || normalized === 'owner' || normalized === ownerUsername(state)) {
        await fail('این نام کاربری رزرو شده است.');
        return;
      }
      if (state.users.some((user) => user.username === normalized)) {
        await fail('این نام کاربری قبلاً ثبت شده است.');
        return;
      }
      d.username = normalized;
      wizard.step = 'password';
      await this._promptAdminStep(chatId, wizard);
      return;
    }
    if (wizard.step === 'password') {
      const password = String(text || '');
      const error = validatePassword(password);
      if (error) { await fail(error); return; }
      d.password = password;
      if (msg.message_id) d.secretMessageIds.push(msg.message_id);
      wizard.step = 'confirm';
      await this._promptAdminStep(chatId, wizard);
      return;
    }
    await this.sendMessage(chatId, 'برای ادامه از دکمه‌های زیر استفاده کنید؛ برای لغو دکمهٔ «انصراف» را بزنید.', {
      reply_markup: { inline_keyboard: [[{ text: '✅ ساخت مدیر', callback_data: 'wiz:confirm' }], WIZARD_CANCEL_ROW] },
    });
  }

  async _createProxyFromWizard(chatId, wizard) {
    const state = this.store.state;
    const inbound = this._findInbound(wizard.data.inboundId);
    if (!inbound) throw new Error('اینباند انتخاب‌شده پیدا نشد.');
    const d = wizard.data;
    const before = deepClone(inbound.users || []);
    const user = createProxyUser(inbound, {
      name: d.name || undefined,
      username: d.username || undefined,
      password: d.password || undefined,
      dataLimitGB: d.dataLimitGB || 0,
      expiresAt: d.expiresAt || null,
      maxUsers: d.maxUsers || 0,
    });
    try {
      if (this.runtime) await this.runtime.apply(inbound);
    } catch (err) {
      inbound.users = before;
      let rollbackNote = '';
      try {
        if (this.runtime) await this.runtime.apply(inbound);
      } catch (rollbackErr) {
        rollbackNote = ` (بازگردانی خودکار هم ناموفق بود: ${rollbackErr.message})`;
      }
      this.store.save();
      throw new Error(`اعمال تغییرات کاربر ناموفق بود و وضعیت قبلی بازگردانده شد: ${err.message}${rollbackNote}`);
    }
    addAudit(state, `telegram:${chatId}`, 'proxy_user.created', `${user.name} (${user.username}) in ${inbound.name} via Telegram`);
    this.store.save();
    return { inbound, user };
  }

  _proxyCreatedText(inbound, user) {
    const state = this.store.state;
    const links = buildProxyUserLinks(inbound, user, state.settings);
    const proto = proxyTypeLabel(inbound);
    const lines = [
      '✅ کاربر پروکسی جدید ساخته شد.',
      `اینباند: ${inbound.name} (${proto} · پورت ${inbound.port})`,
      `نام نمایشی: ${user.name}`,
    ];
    if (inbound.protocol === 'socks5') {
      lines.push(`نام کاربری SOCKS5: ${user.username}`);
      lines.push(`رمز عبور: ${user.password}`);
    } else {
      lines.push(`شناسهٔ کاربر MTProto: ${user.username}`);
      lines.push(`سکرت: ${user.secret}`);
    }
    lines.push(`محدودیت حجم مصرفی: ${user.dataLimitBytes > 0 ? `${Math.round((user.dataLimitBytes / (1024 ** 3)) * 100) / 100} گیگابایت` : 'نامحدود'}`);
    lines.push(`انقضا: ${user.expiresAt ? user.expiresAt.slice(0, 10) : 'بدون انقضا'}`);
    lines.push(`حداکثر دستگاه / IP همزمان: ${user.maxUsers > 0 ? user.maxUsers : 'نامحدود'}`);
    if (links.available) {
      lines.push('');
      lines.push(`🌐 آدرس اتصال: ${links.host}:${links.port}`);
      lines.push(`📱 لینک اتصال تلگرام:\n${links.tg}`);
      if (links.protocol === 'socks5') lines.push(`🔗 لینک استاندارد SOCKS5:\n${links.uri}`);
      else if (links.tme) lines.push(`🔗 لینک وب تلگرام:\n${links.tme}`);
      lines.push('');
      lines.push('⚠️ این اطلاعات مخصوص همین کاربر است؛ آن را فقط با خود او به اشتراک بگذارید.');
    } else {
      lines.push('');
      lines.push(`⚠️ ${links.message || 'آدرس عمومی هنوز تنظیم نشده است.'}`);
    }
    return lines.join('\n');
  }

  async _confirmWizard(chatId, wizard) {
    const state = this.store.state;
    if (wizard.flow === 'proxy') {
      if (wizard.step !== 'confirm') return;
      const { inbound, user } = await this._createProxyFromWizard(chatId, wizard);
      await this._cleanupWizard(chatId, wizard);
      this._wizards.delete(chatId);
      await this.sendMessage(chatId, this._proxyCreatedText(inbound, user), {
        reply_markup: {
          inline_keyboard: [
            [{ text: '➕ ساخت کاربر پروکسی دیگر', callback_data: 'wizard:proxy' }],
            [{ text: '🏠 منوی اصلی', callback_data: 'menu:main' }],
          ],
        },
      });
      return;
    }
    if (wizard.flow === 'admin') {
      if (wizard.step !== 'confirm') return;
      const d = wizard.data;
      let user;
      try {
        user = createSubuser(state, { username: d.username, password: d.password, role: 'admin' });
      } catch (err) {
        await this.sendMessage(chatId, `❌ ${err.message}`, {
          reply_markup: { inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'wiz:cancel' }]] },
        });
        return;
      }
      addAudit(state, `telegram:${chatId}`, 'user.created', `${user.username} (${user.role}) via Telegram`);
      this.store.save();
      await this._cleanupWizard(chatId, wizard);
      this._wizards.delete(chatId);
      await this.sendMessage(
        chatId,
        `✅ مدیر جدید ساخته شد:\nنام کاربری: ${user.username}\nنقش: ${ROLE_LABELS[user.role] || user.role}\nرمز عبور: ${d.password}\nورود از پنل با نام کاربری و رمز انجام می‌شود. پیام حاوی رمز حذف شد؛ برای امنیت بیشتر این پیام را هم پاک کنید و رمز را در پنل عوض کنید.`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '➕ ساخت مدیر دیگر', callback_data: 'wizard:admin' }],
              [{ text: '🏠 منوی اصلی', callback_data: 'menu:main' }],
            ],
          },
        },
      );
    }
  }

  // ---------------------------------------------------------- callbacks

  async _handleCallback(cb) {
    if (!cb || !cb.id) return;
    const msg = cb.message || {};
    const chat = msg.chat || (cb.from && cb.from.id ? { id: cb.from.id, type: 'private' } : null);
    if (!chat) return;
    const chatId = String(chat.id);
    if (!this.isAdmin(chatId)) {
      await this.answerCallback(cb.id, {
        text: `⛔ شما مجوز استفاده از این ربات را ندارید.\nChat ID شما: ${chatId}\nمدیر پنل باید این عدد را در بخش «ربات تلگرام» به فهرست مدیران اضافه کند.`,
        show_alert: true,
      });
      return;
    }
    await this.answerCallback(cb.id);
    const data = String(cb.data || '');
    const messageId = msg.message_id;
    try {
      if (data === 'menu:main') {
        await this._cancelWizard(chatId, { silent: true });
        await this._editOrSend(chatId, messageId, MAIN_WELCOME, mainMenuKeyboard());
        return;
      }
      if (data === 'menu:status') {
        await this._editOrSend(chatId, messageId, this._statusText(), {
          inline_keyboard: [[
            { text: '🔄 به‌روزرسانی وضعیت', callback_data: 'menu:status' },
            { text: '🏠 منوی اصلی', callback_data: 'menu:main' },
          ]],
        });
        return;
      }
      if (data === 'menu:users') {
        await this._editOrSend(chatId, messageId, this._usersText(), {
          inline_keyboard: [
            [{ text: '🛡 ساخت مدیر پنل', callback_data: 'wizard:admin' }],
            [{ text: '🏠 منوی اصلی', callback_data: 'menu:main' }],
          ],
        });
        return;
      }
      if (data === 'menu:id') {
        await this._editOrSend(chatId, messageId, `Chat ID شما: ${chatId}`, {
          inline_keyboard: [[{ text: '🏠 منوی اصلی', callback_data: 'menu:main' }]],
        });
        return;
      }
      if (data === 'menu:help') {
        await this._editOrSend(chatId, messageId, HELP_TEXT, mainMenuKeyboard());
        return;
      }
      if (data === 'menu:backup') {
        await this._sendBackup(chatId);
        return;
      }
      if (data === 'wizard:proxy') {
        await this._startProxyWizard(chatId);
        return;
      }
      if (data === 'wizard:admin') {
        await this._startAdminWizard(chatId);
        return;
      }
      if (data === 'restore:start') {
        await this._startRestoreWizard(chatId);
        return;
      }
      if (data.startsWith('wp:in:')) {
        const inboundId = data.slice('wp:in:'.length);
        const inbound = this._findInbound(inboundId);
        if (!inbound) {
          await this.sendMessage(chatId, 'اینباند انتخاب‌شده پیدا نشد؛ لطفاً دوباره دکمهٔ «ساخت کاربر پروکسی» را بزنید.', { reply_markup: mainMenuKeyboard() });
          return;
        }
        const previous = this._wizards.get(chatId);
        if (previous) await this._cleanupWizard(chatId, previous);
        const wizard = this._newWizard('proxy');
        this._wizards.set(chatId, wizard);
        wizard.data.inboundId = inbound.id;
        wizard.step = 'name';
        await this._promptProxyStep(chatId, wizard);
        return;
      }
      const wizard = this._wizards.get(chatId);
      if (!wizard) {
        await this.sendMessage(chatId, 'این عملیات منقضی شده است؛ لطفاً دوباره از منوی اصلی شروع کنید.', { reply_markup: mainMenuKeyboard() });
        return;
      }
      if (data === 'wiz:cancel') {
        await this._cancelWizard(chatId);
        return;
      }
      if (data === 'wiz:skip') {
        if (wizard.flow === 'proxy') {
          await this._consumePrompt(chatId, wizard, messageId);
          const d = wizard.data;
          if (wizard.step === 'name') { d.name = ''; wizard.step = 'username'; }
          else if (wizard.step === 'username') { d.username = ''; wizard.step = inboundProtocolOf(this._findInbound(d.inboundId)) === 'socks5' ? 'password' : 'traffic'; }
          else if (wizard.step === 'password') { d.password = ''; wizard.step = 'traffic'; }
          else if (wizard.step === 'traffic') { d.dataLimitGB = 0; wizard.step = 'expiry'; }
          else if (wizard.step === 'expiry') { d.expiresInDays = 0; d.expiresAt = null; wizard.step = 'devices'; }
          else if (wizard.step === 'devices') { d.maxUsers = 0; wizard.step = 'confirm'; }
          await this._promptProxyStep(chatId, wizard);
        }
        return;
      }
      if (data === 'wiz:genpass') {
        await this._consumePrompt(chatId, wizard, messageId);
        if (wizard.flow === 'proxy' && wizard.step === 'password') {
          wizard.data.password = randomPanelPassword(18);
          wizard.step = 'traffic';
          await this._promptProxyStep(chatId, wizard);
        } else if (wizard.flow === 'admin' && wizard.step === 'password') {
          wizard.data.password = randomPanelPassword(12);
          wizard.step = 'confirm';
          await this._promptAdminStep(chatId, wizard);
        }
        return;
      }
      if (data === 'wiz:confirm') {
        await this._confirmWizard(chatId, wizard);
        return;
      }
      await this.sendMessage(chatId, 'دکمهٔ ناشناخته است؛ لطفاً از منو دوباره شروع کنید.', { reply_markup: mainMenuKeyboard() });
    } catch (err) {
      try {
        await this.sendMessage(chatId, `❌ خطا: ${err.message}`);
      } catch {
        // ignore
      }
    }
  }

  // --------------------------------------------------------------- text

  _statusText() {
    const state = this.store.state;
    const total = state.inbounds.length;
    const enabled = state.inbounds.filter((item) => item.enabled).length;
    let running = 0;
    if (this.runtime) {
      for (const inbound of state.inbounds) {
        const st = this.runtime.getStatus(inbound.id);
        if (st.status === 'running') running += 1;
      }
    }
    const proxyUsers = state.inbounds.reduce((sum, inbound) => sum + (Array.isArray(inbound.users) ? inbound.users.length : 0), 0);
    const proxyUsersEnabled = state.inbounds.reduce(
      (sum, inbound) => sum + (Array.isArray(inbound.users) ? inbound.users.filter((user) => user.enabled !== false).length : 0),
      0,
    );
    const res = this.resourceSampler ? this.resourceSampler.sample() : null;
    const lines = [
      '📊 وضعیت ProxyGate',
      `اینباندها: ${total} | فعال: ${enabled} | در حال اجرا: ${running}`,
      `کاربران پروکسی: ${proxyUsers} (فعال: ${proxyUsersEnabled})`,
      `مدیران پنل: ${state.users.length + 1}`,
      `بکاپ خودکار: ${state.settings.backup.enabled ? `هر ${state.settings.backup.intervalHours} ساعت` : 'غیرفعال'}`,
      `آخرین بکاپ: ${state.settings.backup.lastBackupAt || 'هنوز ساخته نشده'}`,
    ];
    if (res) {
      lines.push('');
      lines.push('🖥 مصرف منابع سرور:');
      const cpu = res.cpu || {};
      const mem = res.memory || {};
      const disk = res.disk || null;
      lines.push(`• پردازنده (CPU): ${formatPercent(cpu.percent)} (${fmtNum(cpu.cores || 1)} هسته)`);
      lines.push(`• حافظه (RAM): ${formatPercent(mem.percent)} — ${fmtBytes(mem.usedBytes)} از ${fmtBytes(mem.totalBytes)}`);
      lines.push(disk
        ? `• دیسک: ${formatPercent(disk.percent)} — ${fmtBytes(disk.usedBytes)} از ${fmtBytes(disk.totalBytes)}`
        : '• دیسک: در دسترس نیست');
    }
    return lines.join('\n');
  }

  _usersText() {
    const state = this.store.state;
    const lines = [`👤 ${ownerUsername(state)} (${ROLE_LABELS.owner}) — مدیر اصلی`];
    for (const user of state.users) {
      lines.push(`• ${user.username} — ${ROLE_LABELS[user.role] || user.role}${user.disabled ? ' — غیرفعال' : ''}`);
    }
    return lines.join('\n');
  }

  async handleUpdate(update) {
    if (update && update.callback_query) {
      await this._handleCallback(update.callback_query);
      return;
    }
    const msg = update && update.message;
    if (!msg || !msg.chat) return;
    const chatId = String(msg.chat.id);
    const rawText = String(msg.text ?? msg.caption ?? '').trim();
    if (!this.isAdmin(chatId)) {
      try {
        await this.sendMessage(
          chatId,
          `⛔ شما مجوز استفاده از این ربات را ندارید.\nChat ID شما: ${chatId}\nمدیر پنل باید این عدد را در بخش «ربات تلگرام» به فهرست مدیران اضافه کند.`,
        );
      } catch {
        // ignore delivery failures to strangers
      }
      return;
    }

    try {
      const wizard = this._wizards.get(chatId);
      if (!rawText.startsWith('/')) {
        const doc = msg.document;
        if (wizard && wizard.flow === 'restore') {
          if (doc) await this._restoreFromDocument(chatId, doc, wizard);
          else await this.sendMessage(chatId, 'برای بازیابی، فایل .pgbackup را بفرستید یا دکمهٔ «انصراف» را بزنید.');
          return;
        }
        if (doc) {
          await this.sendMessage(
            chatId,
            'برای بازیابی این فایل، دکمهٔ «بازیابی بکاپ» را بزنید و سپس فایل .pgbackup را بفرستید.',
            { reply_markup: backupActionsKeyboard() },
          );
          return;
        }
        if (wizard && wizard.flow === 'proxy') {
          await this._handleProxyInput(chatId, wizard, msg, rawText);
          return;
        }
        if (wizard && wizard.flow === 'admin') {
          await this._handleAdminInput(chatId, wizard, msg, rawText);
          return;
        }
        await this.sendMessage(chatId, 'برای شروع یکی از دکمه‌های شیشه‌ای زیر را انتخاب کنید.', {
          reply_markup: mainMenuKeyboard(),
        });
        return;
      }

      const rawCmd = rawText.split(/\s+/)[0] || '';
      const cmd = rawCmd.split('@')[0].toLowerCase();
      const remainder = rawText.slice(rawCmd.length).trim();
      const args = remainder ? remainder.split(/\s+/) : [];

      if (cmd === '/start') {
        await this._cancelWizard(chatId, { silent: true });
        await this.sendMessage(chatId, MAIN_WELCOME, { reply_markup: mainMenuKeyboard() });
        return;
      }
      if (cmd === '/help') {
        await this.sendMessage(chatId, HELP_TEXT, { reply_markup: mainMenuKeyboard() });
        return;
      }
      if (cmd === '/cancel') {
        const cancelled = await this._cancelWizard(chatId);
        if (!cancelled) await this.sendMessage(chatId, 'عملیات فعالی برای لغو وجود ندارد.', { reply_markup: mainMenuKeyboard() });
        return;
      }
      if (cmd === '/id') {
        await this.sendMessage(chatId, `Chat ID شما: ${chatId}`);
        return;
      }
      if (cmd === '/status') {
        await this.sendMessage(chatId, this._statusText(), {
          reply_markup: {
            inline_keyboard: [[
              { text: '🔄 به‌روزرسانی وضعیت', callback_data: 'menu:status' },
              { text: '🏠 منوی اصلی', callback_data: 'menu:main' },
            ]],
          },
        });
        return;
      }
      if (cmd === '/users') {
        await this.sendMessage(chatId, this._usersText());
        return;
      }
      if (cmd === '/backup') {
        await this._sendBackup(chatId);
        return;
      }
      if (cmd === '/adduser') {
        if (args.length < 2) {
          await this.sendMessage(chatId, 'استفاده: /adduser <نام‌کاربری> <رمز>\nنقش همهٔ مدیران فرعی «مدیر (admin)» است؛ برای ساخت مرحله‌به‌مرحله دکمهٔ «ساخت مدیر پنل» را بزنید.');
          return;
        }
        const [username, password, roleArg] = args;
        if (roleArg !== undefined && roleArg.toLowerCase() !== 'admin') {
          await this.sendMessage(chatId, '❌ نقش باید admin باشد؛ نقش‌های operator و viewer حذف شده‌اند.');
          return;
        }
        const state = this.store.state;
        const user = createSubuser(state, { username, password, role: 'admin' });
        addAudit(state, `telegram:${chatId}`, 'user.created', `${user.username} (${user.role}) via Telegram`);
        this.store.save();
        await this.deleteMessage(chatId, msg.message_id);
        await this.sendMessage(
          chatId,
          `✅ مدیر جدید ساخته شد:\nنام کاربری: ${user.username}\nنقش: ${ROLE_LABELS[user.role]}\nورود از پنل با نام کاربری و رمز انجام می‌شود. پیام حاوی رمز حذف شد.`,
        );
        return;
      }
      if (cmd === '/deluser') {
        if (args.length < 1) {
          await this.sendMessage(chatId, 'استفاده: /deluser <نام‌کاربری>');
          return;
        }
        const username = normalizeUsername(args[0]);
        const state = this.store.state;
        const index = state.users.findIndex((user) => user.username === username);
        if (index === -1) {
          await this.sendMessage(chatId, '❌ مدیر پیدا نشد.');
          return;
        }
        const [removed] = state.users.splice(index, 1);
        removeSessionsForUser(state, removed.id);
        addAudit(state, `telegram:${chatId}`, 'user.deleted', `${removed.username} via Telegram`);
        this.store.save();
        await this.sendMessage(chatId, `🗑 مدیر ${removed.username} حذف شد.`);
        return;
      }
      if (cmd === '/restore') {
        await this._handleRestoreCommand(chatId, msg);
        return;
      }
      await this.sendMessage(chatId, 'دستور ناشناخته است؛ از دکمه‌های شیشه‌ای منو استفاده کنید.', { reply_markup: mainMenuKeyboard() });
    } catch (err) {
      try {
        await this.sendMessage(chatId, `❌ خطا: ${err.message}`);
      } catch {
        // ignore
      }
    }
  }
}

function inboundProtocolOf(inbound) {
  return inbound && inbound.protocol ? inbound.protocol : 'socks5';
}

module.exports = {
  TelegramService,
  HELP_TEXT,
  isNumericChatId,
  mainMenuKeyboard,
  backupActionsKeyboard,
};
