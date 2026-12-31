'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { TelegramService, HELP_TEXT, mainMenuKeyboard, backupActionsKeyboard } = require('../src/telegram');
const { BackupService, decryptBackup } = require('../src/backup');
const { RuntimeManager } = require('../src/runtime');
const { normalizeInbound, createProxyUser } = require('../src/inbounds');
const { createSubuser, verifyPassword, createSession } = require('../src/auth');
const {
  FAKE_TELEMT, silentLogger, makeTempDir, freePort, initTestState, makeTelegramMock, jsonResponse,
} = require('./helpers');

const TOKEN = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij';
const ADMIN_CHAT = '999';

function setupTelegram({ adminChatIds = [ADMIN_CHAT], setupMock = null } = {}) {
  const dataDir = makeTempDir();
  const init = initTestState(dataDir);
  const config = { ...init.config, telegramApiBase: 'http://telegram.invalid' };
  const issued = [];
  let nextMessageId = 500;
  // Every outgoing message gets a unique id so tests can verify which prompts
  // (and which password messages) the bot deletes after a wizard finishes.
  const recorder = makeTelegramMock({
    sendMessage(call) {
      nextMessageId += 1;
      issued.push({ id: nextMessageId, method: 'sendMessage', call });
      return jsonResponse({ ok: true, result: { message_id: nextMessageId } });
    },
    sendDocument(call) {
      nextMessageId += 1;
      issued.push({ id: nextMessageId, method: 'sendDocument', call });
      return jsonResponse({ ok: true, result: { message_id: nextMessageId } });
    },
    editMessageText: () => jsonResponse({ ok: true, result: { message_id: 0 } }),
    answerCallbackQuery: () => jsonResponse({ ok: true, result: true }),
  });
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = String(url).split('/').pop();
    let payload = null;
    if (typeof options.body === 'string') {
      try {
        payload = JSON.parse(options.body);
      } catch {
        payload = options.body;
      }
    }
    const call = { method, url: String(url), options, payload };
    calls.push(call);
    if (setupMock && setupMock.before) {
      const res = await setupMock.before(call);
      if (res !== undefined) return res;
    }
    if (setupMock && setupMock.after) {
      const res = await setupMock.after(call);
      if (res !== undefined) return res;
    }
    return recorder.fetchImpl(url, options);
  };
  const mock = { calls, fetchImpl };
  const tg = new TelegramService({
    config,
    store: init.store,
    logger: silentLogger,
    fetchImpl: mock.fetchImpl,
    pollTimeoutSec: 0,
    emptyPollDelayMs: 5,
  });
  const backups = new BackupService({ config, store: init.store, logger: silentLogger, telegram: tg });
  tg.backups = backups;
  const runtime = new RuntimeManager({ config, logger: silentLogger, telemtCommand: [process.execPath, FAKE_TELEMT, 'run'], autoRestart: false });
  tg.runtime = runtime;
  const state = init.store.state;
  state.settings.telegram.enabled = true;
  state.settings.telegram.botToken = TOKEN;
  state.settings.telegram.adminChatIds = adminChatIds.slice();
  init.store.save();
  return { ...init, config, tg, backups, runtime, mock, state, issued };
}

function textUpdate(chatId, text, extra = {}) {
  return {
    update_id: 1,
    message: { message_id: 77, chat: { id: Number(chatId), type: 'private' }, text, ...extra },
  };
}

function docUpdate(chatId, fileId, { messageId = 90, caption = '', updateId = 3 } = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      chat: { id: Number(chatId), type: 'private' },
      ...(caption ? { caption } : {}),
      document: { file_id: fileId, file_name: 'backup.pgbackup' },
    },
  };
}

function callbackUpdate(chatId, data, { id = 'cb-1', messageId = 50 } = {}) {
  return {
    update_id: 2,
    callback_query: {
      id,
      from: { id: Number(chatId), is_bot: false, first_name: 'Admin' },
      message: { message_id: messageId, chat: { id: Number(chatId), type: 'private' } },
      chat_instance: '-1',
      data,
    },
  };
}

function callsOf(mock, method) {
  return mock.calls.filter((call) => call.method === method);
}

function lastCall(mock, method) {
  const list = callsOf(mock, method);
  return list.length ? list[list.length - 1] : null;
}

function sentMessages(mock) {
  return callsOf(mock, 'sendMessage');
}

function lastSent(mock) {
  return lastCall(mock, 'sendMessage');
}

function lastSentText(mock) {
  const sent = sentMessages(mock);
  return sent.length ? String(sent[sent.length - 1].payload.text) : '';
}

function lastIssued(issued) {
  return issued.length ? issued[issued.length - 1] : null;
}

function deletedIds(mock) {
  return callsOf(mock, 'deleteMessage').map((call) => call.payload.message_id);
}

function flatButtons(replyMarkup) {
  const markup = typeof replyMarkup === 'string' ? JSON.parse(replyMarkup) : replyMarkup;
  return (markup && markup.inline_keyboard ? markup.inline_keyboard : []).flat();
}

function buttonData(replyMarkup) {
  return flatButtons(replyMarkup).map((button) => button.callback_data);
}

function getUpdatesAllowed(call) {
  return call.payload.allowed_updates;
}

// ------------------------------------------------------------------ guards

test('telegram: strangers are refused for messages, inline buttons and files', async () => {
  const { tg, mock, state } = setupTelegram();
  await tg.handleUpdate(textUpdate(111, '/adduser hacker hackerpass123 admin'));
  assert.equal(state.users.length, 0);
  assert.equal(mock.calls.filter((c) => c.method === 'sendMessage').length, 1);
  const message = sentMessages(mock)[0];
  assert.equal(message.payload.chat_id, '111');
  assert.match(message.payload.text, /مجوز استفاده/);
  assert.match(message.payload.text, /111/);

  await tg.handleUpdate(textUpdate(111, '/id'));
  assert.match(lastSentText(mock), /111/);
  await tg.handleUpdate(textUpdate(111, '/backup'));
  assert.equal(mock.calls.filter((c) => c.method === 'sendDocument').length, 0);
  assert.equal(state.backups.length, 0);
  await tg.handleUpdate(textUpdate(111, '/start'));
  assert.equal(sentMessages(mock).length, 4, 'strangers only get refusals/chat-id, never the main menu');

  // Tapping an inline button from a stranger is answered with an alert and nothing else.
  const before = mock.calls.length;
  await tg.handleUpdate(callbackUpdate(111, 'menu:backup', { id: 'cb-stranger' }));
  const answer = callsOf(mock, 'answerCallbackQuery').pop();
  assert.equal(answer.payload.callback_query_id, 'cb-stranger');
  assert.equal(answer.payload.show_alert, true);
  assert.match(answer.payload.text, /مجوز استفاده/);
  assert.match(answer.payload.text, /111/);
  assert.equal(callsOf(mock, 'editMessageText').length, 0);
  assert.equal(callsOf(mock, 'sendDocument').length, 0);
  assert.equal(mock.calls.length, before + 1, 'only answerCallbackQuery is called for strangers');

  // A stranger's uploaded document is never downloaded or restored.
  await tg.handleUpdate(docUpdate(111, 'file-1', { messageId: 12 }));
  assert.equal(callsOf(mock, 'getFile').length, 0);
});

// ------------------------------------------------------------- text commands

test('telegram: button-only help, id and status (with CPU/RAM/disk) for admins use inline buttons and inbounds command is gone', async () => {
  const { tg, mock, state, store } = setupTelegram();
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/help@pg_test_bot'));
  assert.equal(lastSentText(mock), HELP_TEXT);
  // Help is purely a guide to the inline buttons: no slash-command listings at all.
  assert.equal(/\/[a-z]/i.test(HELP_TEXT), false, 'help text lists no slash commands');
  assert.match(HELP_TEXT, /دکمه‌های شیشه‌ای/);
  assert.match(HELP_TEXT, /وضعیت سامانه/);
  assert.match(HELP_TEXT, /پردازنده \(CPU\)/);
  assert.match(HELP_TEXT, /حافظه \(RAM\)/);
  assert.match(HELP_TEXT, /دیسک/);
  assert.match(HELP_TEXT, /بازیابی بکاپ/);
  assert.match(HELP_TEXT, /ساخت کاربر پروکسی/);
  assert.equal(HELP_TEXT.includes('فهرست اینباندها'), false, 'help text has no inbounds option');
  assert.equal(HELP_TEXT.includes('/inbounds'), false);
  assert.equal(/عبارت عبور بکاپ/.test(HELP_TEXT), false, 'help text has no backup passphrase');
  const helpButtons = flatButtons(lastSent(mock).payload.reply_markup).map((b) => b.callback_data);
  assert.ok(helpButtons.includes('wizard:proxy'));
  assert.equal(helpButtons.includes('menu:inbounds'), false, 'the bot menus have no inbounds option');

  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/id'));
  assert.match(lastSentText(mock), /Chat ID شما: 999/);

  // The inbounds command and menu were removed: the bot treats them as unknown input.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/inbounds'));
  assert.match(lastSentText(mock), /دستور ناشناخته است؛ از دکمه‌های شیشه‌ای منو استفاده کنید/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  state.inbounds.push(normalizeInbound({ name: 'Socks One', protocol: 'socks5', port: 1080, mode: 'direct' }));
  state.inbounds.push(normalizeInbound({ name: 'MT Two', protocol: 'mtproto', port: 4443, mode: 'tunnel', upstream: { type: 'socks5', host: '203.0.113.9', port: 1080, username: 'u', password: 'p' } }));
  // Proxy users live under each inbound: one enabled + one disabled on the
  // first, one enabled on the second.
  createProxyUser(state.inbounds[0], { name: 'Ali', username: 'ali' });
  createProxyUser(state.inbounds[0], { name: 'Off', username: 'off', enabled: false });
  createProxyUser(state.inbounds[1], { name: 'Telegram' });
  store.save();

  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/status'));
  const statusText = lastSentText(mock);
  assert.match(statusText, /وضعیت ProxyGate/);
  assert.match(statusText, /اینباندها: 2 \| فعال: 2/);
  assert.match(statusText, /کاربران پروکسی: 3 \(فعال: 2\)/);
  assert.match(statusText, /مدیران پنل: 1/);
  assert.match(statusText, /مصرف منابع سرور:/);
  assert.match(statusText, /پردازنده \(CPU\): [\d.]+٪ \(\d+ هسته\)/);
  assert.match(statusText, /حافظه \(RAM\): [\d.]+٪ — .+ از .+/);
  assert.match(statusText, /دیسک: ([\d.]+٪ — .+ از .+|در دسترس نیست)/);
  assert.equal(statusText.includes('ali'), false, 'status never prints proxy-user credentials');
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), ['menu:status', 'menu:main']);

  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/nonsense'));
  assert.match(lastSentText(mock), /دستور ناشناخته/);
});

test('telegram: /adduser, /users and /deluser manage panel admins only and delete the password message', async () => {
  const { tg, mock, state } = setupTelegram();

  // Removed roles are rejected and never create accounts.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser bob StrongPass123 operator'));
  assert.match(lastSentText(mock), /نقش باید admin باشد/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser bob StrongPass123 viewer'));
  assert.match(lastSentText(mock), /نقش باید admin باشد/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser carol StrongPass123 root'));
  assert.match(lastSentText(mock), /نقش باید admin باشد/);
  assert.equal(state.users.length, 0);
  assert.equal(callsOf(mock, 'deleteMessage').length, 0);

  // Admin role (explicit or default) works and the password message is removed.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser bob StrongPass123'));
  assert.equal(state.users.length, 1);
  const bob = state.users[0];
  assert.equal(bob.username, 'bob');
  assert.equal(bob.role, 'admin');
  assert.equal(verifyPassword('StrongPass123', bob.passwordHash), true);
  const deleted = callsOf(mock, 'deleteMessage');
  assert.equal(deleted.length, 1);
  assert.deepEqual(deleted[0].payload, { chat_id: ADMIN_CHAT, message_id: 77 });
  assert.match(lastSentText(mock), /مدیر جدید ساخته شد/);
  assert.match(lastSentText(mock), /bob/);
  assert.match(lastSentText(mock), /نقش: مدیر/);
  assert.equal(lastSentText(mock).includes('StrongPass123'), false);
  const audit = state.audit[state.audit.length - 1];
  assert.equal(audit.action, 'user.created');
  assert.equal(audit.actor, `telegram:${ADMIN_CHAT}`);

  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser carol StrongPass123 admin'));
  assert.equal(state.users.length, 2);
  assert.equal(state.users[1].role, 'admin');

  // Invalid inputs do not create users and do not delete messages.
  const deletesBefore = callsOf(mock, 'deleteMessage').length;
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser dave short admin'));
  assert.match(lastSentText(mock), /حداقل ۸/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser admin StrongPass123 admin'));
  assert.match(lastSentText(mock), /رزرو/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser carol StrongPass123 admin'));
  assert.match(lastSentText(mock), /قبلاً ثبت شده/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/adduser dave'));
  assert.match(lastSentText(mock), /استفاده: \/adduser/);
  assert.equal(state.users.length, 2);
  assert.equal(callsOf(mock, 'deleteMessage').length, deletesBefore);

  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/users'));
  const usersText = lastSentText(mock);
  assert.match(usersText, /admin \(مدیر اصلی\) — مدیر اصلی/);
  assert.match(usersText, /bob — مدیر/);
  assert.equal(/اپراتور|مشاهده‌گر/.test(usersText), false);

  // Sessions belonging to a deleted user are revoked as well.
  createSession(state, { id: bob.id }, 60_000);
  assert.equal(state.sessions.length, 1);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/deluser bob'));
  assert.equal(state.users.length, 1);
  assert.equal(state.sessions.length, 0);
  assert.match(lastSentText(mock), /مدیر bob حذف شد/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/deluser bob'));
  assert.match(lastSentText(mock), /مدیر پیدا نشد/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/deluser'));
  assert.match(lastSentText(mock), /استفاده: \/deluser/);
});

// ------------------------------------------------------------------ backup

test('telegram: /backup creates an internal-key encrypted backup and uploads it with a glass keyboard', async () => {
  const { tg, mock, state, backups } = setupTelegram();
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/backup'));

  assert.equal(state.backups.length, 1);
  const record = state.backups[0];
  assert.equal(record.kind, 'telegram');
  assert.equal(record.createdBy, `telegram:${ADMIN_CHAT}`);
  assert.equal(record.encrypted, 'aes-256-gcm');
  const filePath = `${backups.backupsDir}/${record.file}`;
  assert.equal(fs.existsSync(filePath), true);
  assert.equal('backupPassphrase' in state.settings, false);
  const payload = decryptBackup(fs.readFileSync(filePath), state.settings.backupKey);
  assert.equal(payload.state.owner.passwordHash, state.owner.passwordHash);
  assert.equal('backupPassphrase' in payload.state.settings, false);

  const docs = callsOf(mock, 'sendDocument');
  assert.equal(docs.length, 1);
  assert.match(docs[0].url, new RegExp(`/bot${TOKEN}/sendDocument$`));
  assert.equal(docs[0].options.body instanceof FormData, true);
  assert.equal(docs[0].options.body.get('chat_id'), ADMIN_CHAT);
  const doc = docs[0].options.body.get('document');
  assert.equal(doc.name, record.file);
  assert.equal(doc.size, record.size);
  const caption = String(docs[0].options.body.get('caption'));
  assert.match(caption, /کلید داخلی همین سرور/);
  assert.match(caption, /بازیابی بکاپ/);
  const markup = JSON.parse(String(docs[0].options.body.get('reply_markup')));
  assert.deepEqual(markup, backupActionsKeyboard());
  const data = flatButtons(markup).map((b) => b.callback_data);
  assert.ok(data.includes('restore:start') && data.includes('menu:backup') && data.includes('menu:main'));
});

// ---------------------------------------------------------- menu callbacks

test('telegram: /start and inline menu buttons open panels, wizards and backup with glass buttons', async () => {
  const { tg, mock, state, store } = setupTelegram();
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/start'));
  let last = lastSent(mock);
  assert.match(last.payload.text, /به ربات مدیریت ProxyGate خوش آمدید/);
  const buttons = flatButtons(last.payload.reply_markup);
  const datas = buttons.map((b) => b.callback_data);
  for (const data of ['menu:status', 'wizard:proxy', 'wizard:admin', 'menu:users', 'menu:id', 'menu:backup', 'restore:start', 'menu:help']) {
    assert.ok(datas.includes(data), `main menu has ${data}`);
  }
  assert.equal(datas.includes('menu:inbounds'), false, 'main menu has no inbounds option');
  assert.equal(HELP_TEXT.includes('/inbounds'), false);
  assert.ok(buttons.some((b) => b.text.includes('ساخت کاربر پروکسی')));
  assert.ok(buttons.some((b) => b.text.includes('ساخت مدیر پنل')));
  assert.ok(buttons.some((b) => b.text.includes('بازیابی بکاپ')));
  assert.ok(buttons.some((b) => b.text.includes('ساخت بکاپ')));
  assert.equal(buttons.some((b) => /اینباند/.test(b.text)), false, 'no button opens an inbounds panel');
  assert.deepEqual(last.payload.reply_markup, mainMenuKeyboard());

  // Every callback is answered; panels are edited in place.
  const tap = async (data, id, messageId = 50) => {
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, data, { id, messageId }));
    const answer = callsOf(mock, 'answerCallbackQuery').pop();
    assert.equal(answer.payload.callback_query_id, id, `${data} is acknowledged`);
  };

  await tap('menu:status', 'cb-1', 61);
  let edit = lastCall(mock, 'editMessageText');
  assert.equal(edit.payload.message_id, 61);
  assert.match(edit.payload.text, /وضعیت ProxyGate/);
  assert.deepEqual(buttonData(edit.payload.reply_markup), ['menu:status', 'menu:main']);

  // The old inbounds panel button is gone: a stale callback falls back to the main menu.
  await tap('menu:inbounds', 'cb-2', 61);
  assert.match(lastSentText(mock), /این عملیات منقضی شده است/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  // No inbounds yet: the proxy wizard explains what to do first.
  await tap('wizard:proxy', 'cb-3', 61);
  assert.match(lastSentText(mock), /هنوز هیچ اینباندی ساخته نشده است/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);

  await tap('menu:users', 'cb-4', 61);
  edit = lastCall(mock, 'editMessageText');
  assert.match(edit.payload.text, /admin \(مدیر اصلی\) — مدیر اصلی/);
  assert.deepEqual(buttonData(edit.payload.reply_markup), ['wizard:admin', 'menu:main']);

  await tap('menu:id', 'cb-5', 61);
  edit = lastCall(mock, 'editMessageText');
  assert.equal(edit.payload.text, 'Chat ID شما: 999');
  assert.deepEqual(buttonData(edit.payload.reply_markup), ['menu:main']);

  await tap('menu:help', 'cb-6', 61);
  edit = lastCall(mock, 'editMessageText');
  assert.equal(edit.payload.text, HELP_TEXT);
  assert.deepEqual(buttonData(edit.payload.reply_markup), buttonData(mainMenuKeyboard()));

  await tap('menu:main', 'cb-7', 61);
  edit = lastCall(mock, 'editMessageText');
  assert.match(edit.payload.text, /به ربات مدیریت ProxyGate خوش آمدید/);
  assert.deepEqual(buttonData(edit.payload.reply_markup), buttonData(mainMenuKeyboard()));

  // With an inbound, the create-user wizard opens its inbound picker directly.
  const inbound = normalizeInbound({ name: 'Socks One', protocol: 'socks5', port: 1080, mode: 'direct' });
  state.inbounds.push(inbound);
  store.save();
  await tap('wizard:proxy', 'cb-8', 61);
  const picker = lastSent(mock);
  assert.match(picker.payload.text, /اینباندی که کاربر پروکسی در آن ساخته می‌شود را انتخاب کنید/);
  assert.ok(buttonData(picker.payload.reply_markup).includes(`wp:in:${inbound.id}`));
  await tap('wiz:cancel', 'cb-8b', picker.payload.message_id || 61);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);

  // The backup button creates a backup and sends the file with action buttons.
  const docsBefore = callsOf(mock, 'sendDocument').length;
  await tap('menu:backup', 'cb-9', 61);
  assert.equal(callsOf(mock, 'sendDocument').length, docsBefore + 1);
  assert.equal(state.backups.length, 1);
  const docCall = callsOf(mock, 'sendDocument').pop();
  assert.deepEqual(flatButtons(docCall.options.body.get('reply_markup')).map((b) => b.callback_data), ['restore:start', 'menu:backup', 'menu:main']);

  // A stale inline button (no active wizard) is explained with the main menu.
  await tap('wiz:skip', 'cb-10', 61);
  assert.match(lastSentText(mock), /این عملیات منقضی شده است/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);
});

test('telegram: menu panels fall back to a new message when editing fails', async () => {
  const setup = setupTelegram({
    setupMock: {
      after(call) {
        if (call.method === 'editMessageText') {
          return jsonResponse({ ok: false, error_code: 400, description: 'Bad Request: message to edit not found' }, 400);
        }
        return undefined;
      },
    },
  });
  const { tg, mock } = setup;
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'menu:status', { id: 'cb-f1', messageId: 77 }));
  const edit = lastCall(mock, 'editMessageText');
  assert.equal(edit.payload.message_id, 77);
  assert.match(edit.payload.text, /وضعیت ProxyGate/);
  const sent = lastSent(mock);
  assert.match(sent.payload.text, /وضعیت ProxyGate/);
  assert.deepEqual(buttonData(sent.payload.reply_markup), ['menu:status', 'menu:main']);
  assert.equal(callsOf(mock, 'answerCallbackQuery').pop().payload.callback_query_id, 'cb-f1');
});

// ----------------------------------------------------------------- restore

function telegramFileMock(getBuffer) {
  return {
    after(call) {
      if (call.method === 'getFile') {
        const data = getBuffer();
        return jsonResponse({ ok: true, result: { file_id: 'file-1', file_path: 'backups/file.pgbackup', file_size: data.length } });
      }
      if (call.url.includes('/file/bot')) {
        return new Response(getBuffer(), { status: 200 });
      }
      return undefined;
    },
  };
}

test('telegram: the restore-backup button restores from the next uploaded .pgbackup file without a passphrase', async () => {
  let restoreFile = Buffer.from('not a backup');
  const setup = setupTelegram({ setupMock: telegramFileMock(() => restoreFile) });
  const { tg, mock, state, store, backups, issued } = setup;

  // Snapshot a state that contains user "alice" only, plus one SOCKS5 container
  // with a single proxy user.
  createSubuser(state, { username: 'alice', password: 'alicepass1', role: 'admin' });
  const snapInbound = normalizeInbound({ name: 'snap-socks', protocol: 'socks5', port: 1080 });
  createProxyUser(snapInbound, { name: 'Ali', username: 'ali', password: 'ali-pass-123' });
  state.inbounds.push(snapInbound);
  store.save();
  const backup = await backups.createBackup({ kind: 'manual', actor: 'admin' });
  const snapshotFile = fs.readFileSync(backup.filePath);
  const keyAtBackup = state.settings.backupKey;

  // Diverge the live state afterwards: add user "bob", change public IP and add
  // another inbound with its own proxy user.
  createSubuser(state, { username: 'bob', password: 'bobpass12', role: 'admin' });
  state.settings.publicIp = '198.51.100.99';
  const laterInbound = normalizeInbound({ name: 'after-backup', protocol: 'socks5', port: 1081 });
  createProxyUser(laterInbound, { name: 'Bob Proxy', username: 'bobproxy' });
  state.inbounds.push(laterInbound);
  store.save();

  // Tap the «بازیابی بکاپ» button: the bot asks for the file, not for a passphrase.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'restore:start', { id: 'cb-r1' }));
  const promptEntry = lastIssued(issued);
  assert.match(promptEntry.call.payload.text, /فایل بکاپ \(\.pgbackup\)/);
  assert.match(promptEntry.call.payload.text, /نیازی به وارد کردن عبارت عبور نیست/);
  assert.equal(promptEntry.call.payload.text.includes('عبارت عبور بکاپ'), false);
  assert.deepEqual(buttonData(promptEntry.call.payload.reply_markup), ['wiz:cancel']);
  assert.equal(tg._wizards.get(ADMIN_CHAT).flow, 'restore');
  assert.equal(callsOf(mock, 'answerCallbackQuery').pop().payload.callback_query_id, 'cb-r1');

  // A plain text message while the restore wizard is open reminds the admin to send the file.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'hello'));
  assert.match(lastSentText(mock), /برای بازیابی، فایل \.pgbackup را بفرستید یا دکمهٔ «انصراف» را بزنید/);
  assert.equal(lastSentText(mock).includes('/cancel'), false, 'restore prompts do not tell users to type commands');

  // A broken upload keeps the wizard open, explains the retry and leaves the state untouched.
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 301 }));
  assert.match(lastSentText(mock), /بازیابی ناموفق بود/);
  assert.match(lastSentText(mock), /دوباره فایل \.pgbackup را بفرستید یا دکمهٔ «انصراف» را بزنید/);
  assert.equal(store.state.users.some((u) => u.username === 'bob'), true);
  assert.equal(store.state.inbounds.length, 2);
  assert.equal(tg._wizards.has(ADMIN_CHAT), true);
  assert.equal(tg._restoringFromBot, false);

  // A file that is not a usable backup is rejected without touching live data.
  restoreFile = Buffer.from('PGBK1' + 'x'.repeat(120));
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 302 }));
  assert.match(lastSentText(mock), /بازیابی ناموفق بود/);
  assert.match(lastSentText(mock), /معتبر نیست|سازگار نیست/);
  assert.equal(store.state.users.some((u) => u.username === 'bob'), true);
  assert.equal(tg._wizards.has(ADMIN_CHAT), true);

  // The real backup file restores everything on the very next upload (no passphrase step).
  const promptIds = tg._wizards.get(ADMIN_CHAT).promptIds.slice();
  restoreFile = snapshotFile;
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 303 }));
  // The bot-restore flag is cleared once the update handler finishes.
  assert.equal(tg._restoringFromBot, false);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);

  const users = store.state.users.map((u) => u.username);
  assert.deepEqual(users, ['alice']);
  assert.equal(store.state.users[0].role, 'admin');
  assert.equal(store.state.inbounds.length, 1);
  assert.equal(store.state.inbounds[0].name, 'snap-socks');
  assert.equal(store.state.inbounds[0].users.length, 1);
  assert.equal(store.state.inbounds[0].users[0].username, 'ali');
  assert.equal(store.state.inbounds[0].users[0].password, 'ali-pass-123');
  // The snapshot message reports proxy users separately from panel users.
  const restoreMsg = lastSent(mock);
  assert.match(restoreMsg.payload.text, /بکاپ با موفقیت بازیابی شد/);
  assert.match(restoreMsg.payload.text, /اینباندها: 1/);
  assert.match(restoreMsg.payload.text, /مدیران پنل: 1/);
  assert.match(restoreMsg.payload.text, /کاربران پروکسی: 1/);
  assert.deepEqual(buttonData(restoreMsg.payload.reply_markup), buttonData(mainMenuKeyboard()));
  // Deployment-specific access settings and the backup key stay with the live server.
  assert.equal(store.state.settings.publicIp, '198.51.100.99');
  assert.equal(store.state.settings.basePath, '/pg-testpanel');
  assert.equal(store.state.settings.backupKey, keyAtBackup);
  assert.equal('backupPassphrase' in store.state.settings, false);
  assert.equal(store.state.settings.telegram.status, 'running');
  assert.equal(store.state.settings.telegram.lastError, '');
  assert.equal(store.state.audit.some((a) => a.action === 'backup.restored'), true);
  assert.equal(store.state.sessions.length, 0);
  // The restore prompt is cleaned up; the confirmation message with the menu is kept.
  const deleted = deletedIds(mock);
  for (const id of promptIds) assert.ok(deleted.includes(id), `restore prompt ${id} is deleted`);
  assert.equal(deleted.includes(lastIssued(issued).id), false, 'the success message is not deleted');
});

test('telegram: /restore with a caption or reply document restores directly and rejects invalid files', async () => {
  let restoreFile = Buffer.from('garbage');
  const setup = setupTelegram({ setupMock: telegramFileMock(() => restoreFile) });
  const { tg, mock, state, store, backups, issued } = setup;

  createSubuser(state, { username: 'alice', password: 'alicepass1', role: 'admin' });
  const snapInbound = normalizeInbound({ name: 'snap-socks', protocol: 'socks5', port: 1080 });
  createProxyUser(snapInbound, { name: 'Ali', username: 'ali', password: 'ali-pass-123' });
  state.inbounds.push(snapInbound);
  store.save();
  const backup = await backups.createBackup({ kind: 'manual', actor: 'admin' });
  const snapshotFile = fs.readFileSync(backup.filePath);
  createSubuser(state, { username: 'bob', password: 'bobpass12', role: 'admin' });
  state.settings.publicIp = '198.51.100.99';
  store.save();

  // /restore without a document opens the same file prompt (never a passphrase prompt).
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/restore'));
  const promptEntry = lastIssued(issued);
  assert.match(promptEntry.call.payload.text, /فایل بکاپ \(\.pgbackup\)/);
  assert.match(promptEntry.call.payload.text, /نیازی به وارد کردن عبارت عبور نیست/);
  assert.equal(promptEntry.call.payload.text.includes('عبارت عبور بکاپ'), false);
  assert.deepEqual(buttonData(promptEntry.call.payload.reply_markup), ['wiz:cancel']);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/cancel'));
  assert.match(lastSentText(mock), /عملیات لغو شد/);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);

  // A document without caption or active wizard gets the restore-button hint and is not downloaded.
  restoreFile = snapshotFile;
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 310 }));
  const hint = lastSent(mock);
  assert.equal(hint.payload.text, 'برای بازیابی این فایل، دکمهٔ «بازیابی بکاپ» را بزنید و سپس فایل .pgbackup را بفرستید.');
  assert.equal(hint.payload.text.includes('/restore'), false, 'document hints point to the button, not a command');
  assert.deepEqual(buttonData(hint.payload.reply_markup), ['restore:start', 'menu:backup', 'menu:main']);
  assert.equal(callsOf(mock, 'getFile').length, 0);
  assert.equal(store.state.users.length, 2);

  // An invalid file with the /restore caption fails gracefully and leaves state untouched.
  restoreFile = Buffer.from('PGBK1' + 'y'.repeat(100));
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 311, caption: '/restore' }));
  assert.match(lastSentText(mock), /بازیابی ناموفق بود/);
  assert.match(lastSentText(mock), /معتبر نیست|سازگار نیست/);
  assert.equal(store.state.users.length, 2);
  assert.equal(tg._restoringFromBot, false);

  // /restore as the caption of the real backup restores it directly.
  restoreFile = snapshotFile;
  await tg.handleUpdate(docUpdate(ADMIN_CHAT, 'file-1', { messageId: 312, caption: '/restore' }));
  assert.equal(tg._restoringFromBot, false);
  assert.deepEqual(store.state.users.map((u) => u.username), ['alice']);
  assert.equal(store.state.inbounds.length, 1);
  assert.equal(store.state.inbounds[0].users[0].username, 'ali');
  assert.match(lastSentText(mock), /بکاپ با موفقیت بازیابی شد/);
  assert.equal(store.state.settings.publicIp, '198.51.100.99');
  assert.equal(tg._wizards.size, 0);

  // Diverge again, then use the reply-to-document form.
  createSubuser(store.state, { username: 'carol', password: 'carolpass1', role: 'admin' });
  store.save();
  restoreFile = snapshotFile;
  await tg.handleUpdate({
    update_id: 9,
    message: {
      message_id: 313,
      chat: { id: Number(ADMIN_CHAT), type: 'private' },
      text: '/restore',
      reply_to_message: { document: { file_id: 'file-1' } },
    },
  });
  assert.deepEqual(store.state.users.map((u) => u.username), ['alice']);
  assert.match(lastSentText(mock), /بکاپ با موفقیت بازیابی شد/);
  assert.equal(tg._restoringFromBot, false);
});

// ----------------------------------------------------------- proxy wizard

test('telegram: proxy-user wizard creates a SOCKS5 user step by step with inline buttons and validation', async () => {
  const setup = setupTelegram();
  const { tg, mock, state, store, runtime, issued } = setup;
  const port = await freePort();
  const inbound = normalizeInbound({ name: 'Socks Main', protocol: 'socks5', port, mode: 'direct' });
  createProxyUser(inbound, { name: 'Existing', username: 'taken', password: 'takenpass1' });
  state.inbounds.push(inbound);
  store.save();

  try {
    // Open the wizard: step 1 lists the inbounds as inline buttons.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:proxy', { id: 'cb-w1' }));
    assert.equal(callsOf(mock, 'answerCallbackQuery').pop().payload.callback_query_id, 'cb-w1');
    let prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 1 — اینباندی که کاربر پروکسی در آن ساخته می‌شود را انتخاب کنید/);
    let buttons = flatButtons(prompt.payload.reply_markup);
    const inboundButton = buttons.find((b) => b.callback_data === `wp:in:${inbound.id}`);
    assert.ok(inboundButton);
    assert.match(inboundButton.text, /Socks Main — SOCKS5 · پورت /);
    assert.ok(buttons.some((b) => b.callback_data === 'wiz:cancel'));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'inbound');

    // Pick the inbound: step 2 asks for the display name.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, `wp:in:${inbound.id}`, { id: 'cb-w2', messageId: lastIssued(issued).id }));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 2 از 8 — نام نمایشی کاربر را وارد کنید/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:skip', 'wiz:cancel']);

    // Display name -> step 3 asks for the SOCKS5 username.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'Ali Rezaei'));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 3 از 8 — نام کاربری SOCKS5 را وارد کنید/);
    assert.match(prompt.payload.text, /اگر خالی بماند، خودکار ساخته می‌شود/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:skip', 'wiz:cancel']);

    // Invalid and duplicate usernames are rejected without moving forward.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'bad name!'));
    assert.match(lastSentText(mock), /❌ نام کاربری SOCKS5 باید ۱ تا ۶۴ کاراکتر/);
    assert.match(lastSentText(mock), /دوباره پاسخ دهید یا دکمهٔ «انصراف» را بزنید/);
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'username');
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'taken'));
    assert.match(lastSentText(mock), /نام کاربری «taken» قبلاً در این اینباند استفاده شده است/);
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'username');

    // Valid username -> step 4 asks for the password (random/skip/cancel buttons).
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'ali2'));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 4 از 8 — رمز عبور SOCKS5 را وارد کنید/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:genpass', 'wiz:skip', 'wiz:cancel']);

    // Too long password is rejected; the valid password message is tracked for deletion.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'x'.repeat(129)));
    assert.match(lastSentText(mock), /رمز عبور باید بین ۱ تا ۱۲۸ کاراکتر باشد/);
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'S3cretPass!', { message_id: 205 }));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 5 از 8 — محدودیت حجم مصرفی را به گیگابایت وارد کنید/);
    assert.deepEqual(tg._wizards.get(ADMIN_CHAT).data.secretMessageIds, [205]);

    // Traffic: non-numeric fails; Persian digits and decimal separator are accepted.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'abc'));
    assert.match(lastSentText(mock), /محدودیت حجم باید عددی نامنفی بر حسب گیگابایت باشد/);
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, '۲٫۵'));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 6 از 8 — کاربر چند روز دیگر منقضی شود/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:skip', 'wiz:cancel']);
    assert.equal(tg._wizards.get(ADMIN_CHAT).data.dataLimitGB, 2.5);

    // Expiry: fractions are rejected; Persian digits work.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, '1.5'));
    assert.match(lastSentText(mock), /مدت انقضا باید عدد صحیحی بین ۰ تا ۳۶۵۰ روز باشد/);
    const beforeExpiry = Date.now();
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, '۳۰'));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 7 از 8 — حداکثر تعداد دستگاه \/ IP همزمان/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:skip', 'wiz:cancel']);

    // Devices: out-of-range fails; a valid number leads to the summary.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, '1001'));
    assert.match(lastSentText(mock), /حداکثر دستگاه همزمان باید عدد صحیحی بین ۰ تا ۱۰۰۰ باشد/);
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, '3'));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /خلاصهٔ کاربر پروکسی جدید/);
    assert.match(prompt.payload.text, /اینباند: Socks Main \(SOCKS5 · پورت \d+\)/);
    assert.match(prompt.payload.text, /نام نمایشی: Ali Rezaei/);
    assert.match(prompt.payload.text, /نام کاربری SOCKS5: ali2/);
    assert.match(prompt.payload.text, /رمز عبور: S3cretPass!/);
    assert.match(prompt.payload.text, /محدودیت حجم مصرفی: 2\.5 گیگابایت/);
    assert.match(prompt.payload.text, /انقضا: 30 روز \(تا \d{4}-\d{2}-\d{2}\)/);
    assert.match(prompt.payload.text, /حداکثر دستگاه \/ IP همزمان: 3/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:confirm', 'wiz:cancel']);
    assert.equal(inbound.users.length, 1, 'nothing is created before the confirm button');
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'confirm');

    const wizard = tg._wizards.get(ADMIN_CHAT);
    const promptIds = wizard.promptIds.slice();
    const summaryPromptId = lastIssued(issued).id;

    // Confirm: the user is created, the engine is applied and credentials + links are sent.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-w3', messageId: summaryPromptId }));
    assert.equal(callsOf(mock, 'answerCallbackQuery').pop().payload.callback_query_id, 'cb-w3');
    assert.equal(tg._wizards.has(ADMIN_CHAT), false);
    assert.equal(inbound.users.length, 2);
    const created = inbound.users[1];
    assert.equal(created.name, 'Ali Rezaei');
    assert.equal(created.username, 'ali2');
    assert.equal(created.password, 'S3cretPass!');
    assert.equal(created.dataLimitBytes, Math.round(2.5 * (1024 ** 3)));
    assert.equal(created.maxUsers, 3);
    assert.equal(created.enabled, true);
    const expiresAt = Date.parse(created.expiresAt);
    assert.ok(expiresAt >= beforeExpiry + 30 * 86400000 - 2000 && expiresAt <= Date.now() + 30 * 86400000 + 2000, 'expiry is ~30 days from now');
    const audit = state.audit[state.audit.length - 1];
    assert.equal(audit.action, 'proxy_user.created');
    assert.equal(audit.actor, `telegram:${ADMIN_CHAT}`);
    assert.match(audit.details, /ali2/);
    assert.match(audit.details, /via Telegram/);
    assert.equal(runtime.getStatus(inbound.id).status, 'running');

    const finalMsg = lastSent(mock);
    assert.match(finalMsg.payload.text, /کاربر پروکسی جدید ساخته شد/);
    assert.match(finalMsg.payload.text, /نام نمایشی: Ali Rezaei/);
    assert.match(finalMsg.payload.text, /نام کاربری SOCKS5: ali2/);
    assert.match(finalMsg.payload.text, /رمز عبور: S3cretPass!/);
    assert.match(finalMsg.payload.text, /محدودیت حجم مصرفی: 2\.5 گیگابایت/);
    assert.match(finalMsg.payload.text, /لینک اتصال تلگرام/);
    assert.match(finalMsg.payload.text, /tg:\/\/socks/);
    assert.deepEqual(buttonData(finalMsg.payload.reply_markup), ['wizard:proxy', 'menu:main']);
    assert.ok(flatButtons(finalMsg.payload.reply_markup).some((b) => b.text.includes('ساخت کاربر پروکسی دیگر')));

    // All wizard prompts (including the approval summary with the password) and the password message are deleted.
    const deleted = deletedIds(mock);
    assert.equal(deleted.includes(205), true, 'the user password message is deleted');
    for (const id of promptIds) assert.ok(deleted.includes(id), `wizard prompt ${id} is deleted`);
    assert.equal(deleted.includes(lastIssued(issued).id), false, 'the credentials result message is kept for the admin');
  } finally {
    await runtime.shutdown();
  }
});

test('telegram: proxy wizard skip buttons and random-password button work for SOCKS5', async () => {
  const setup = setupTelegram();
  const { tg, mock, state, store, runtime, issued } = setup;
  const port = await freePort();
  const inbound = normalizeInbound({ name: 'Socks Skip', protocol: 'socks5', port, mode: 'direct' });
  state.inbounds.push(inbound);
  store.save();

  try {
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:proxy', { id: 'cb-p1' }));
    const listPromptId = lastIssued(issued).id;
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, `wp:in:${inbound.id}`, { id: 'cb-p2', messageId: listPromptId }));
    // Skip the display name.
    let promptId = lastIssued(issued).id;
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-p3', messageId: promptId }));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'username');
    assert.match(lastSentText(mock), /گام 3 از 8 — نام کاربری SOCKS5/);
    assert.ok(deletedIds(mock).includes(promptId), 'the skipped prompt is removed');

    // Skip the username -> password step.
    promptId = lastIssued(issued).id;
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-p4', messageId: promptId }));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'password');
    assert.match(lastSentText(mock), /گام 4 از 8 — رمز عبور SOCKS5/);

    // The random-password button fills an 18-character password and advances to traffic.
    promptId = lastIssued(issued).id;
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:genpass', { id: 'cb-p5', messageId: promptId }));
    const generated = tg._wizards.get(ADMIN_CHAT).data.password;
    assert.equal(generated.length, 18);
    assert.match(generated, /[A-Za-z]/);
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'traffic');
    assert.match(lastSentText(mock), /گام 5 از 8 — محدودیت حجم مصرفی/);
    assert.ok(deletedIds(mock).includes(promptId), 'the password prompt is removed after generating');

    // Skip traffic, expiry and devices -> summary shows the generated password and defaults.
    for (const expectedStep of ['expiry', 'devices', 'confirm']) {
      promptId = lastIssued(issued).id;
      await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: `cb-skip-${expectedStep}`, messageId: promptId }));
      assert.equal(tg._wizards.get(ADMIN_CHAT).step, expectedStep);
    }
    const summary = lastSent(mock);
    assert.match(summary.payload.text, /نام نمایشی: همان نام کاربری \(خودکار\)/);
    assert.match(summary.payload.text, /نام کاربری SOCKS5: تولید خودکار/);
    assert.match(summary.payload.text, new RegExp(`رمز عبور: ${generated.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.match(summary.payload.text, /محدودیت حجم مصرفی: نامحدود/);
    assert.match(summary.payload.text, /انقضا: بدون انقضا/);
    assert.match(summary.payload.text, /حداکثر دستگاه \/ IP همزمان: نامحدود/);

    // Confirm creates a user with generated credentials and no limits.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-p6', messageId: lastIssued(issued).id }));
    assert.equal(inbound.users.length, 1);
    const user = inbound.users[0];
    assert.equal(user.password, generated);
    assert.equal(user.name, user.username, 'display name falls back to the generated username');
    assert.match(user.username, /^[a-z0-9_.-]+$/);
    assert.equal(user.dataLimitBytes, 0);
    assert.equal(user.expiresAt, null);
    assert.equal(user.maxUsers, 0);
    assert.match(lastSent(mock).payload.text, new RegExp(`نام کاربری SOCKS5: ${user.username}`));
    assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  } finally {
    await runtime.shutdown();
  }
});

test('telegram: MTProto wizard uses skip buttons, has no password step and creates the user', async () => {
  const setup = setupTelegram();
  const { tg, mock, state, store, runtime, issued } = setup;
  const port = await freePort();
  const inbound = normalizeInbound({ name: 'MT Main', protocol: 'mtproto', port, mode: 'direct' });
  state.inbounds.push(inbound);
  store.save();

  try {
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:proxy', { id: 'cb-m1' }));
    let prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 1 — /);
    const inButton = flatButtons(prompt.payload.reply_markup).find((b) => b.callback_data === `wp:in:${inbound.id}`);
    assert.ok(inButton);
    assert.match(inButton.text, /MT Main — MTProto · پورت /);

    // Pick the MTProto inbound: 7 steps because there is no password step.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, `wp:in:${inbound.id}`, { id: 'cb-m2', messageId: lastIssued(issued).id }));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 2 از 7 — نام نمایشی کاربر/);
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-m3', messageId: lastIssued(issued).id }));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 3 از 7 — شناسهٔ کاربر MTProto را وارد کنید/);
    assert.match(prompt.payload.text, /اختیاری/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:skip', 'wiz:cancel']);

    // Skipping the MTProto username goes straight to traffic — no password prompt.
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-m4', messageId: lastIssued(issued).id }));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'traffic');
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /گام 4 از 7 — محدودیت حجم مصرفی/);

    // Invalid traffic is rejected, then skipping zeroes it out.
    await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'xyz'));
    assert.match(lastSentText(mock), /محدودیت حجم باید عددی نامنفی/);
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-m5', messageId: lastIssued(issued).id }));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'expiry');
    assert.match(lastSentText(mock), /گام 5 از 7 — کاربر چند روز دیگر منقضی شود/);
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-m6', messageId: lastIssued(issued).id }));
    assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'devices');
    assert.match(lastSentText(mock), /گام 6 از 7 — حداکثر تعداد دستگاه/);
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:skip', { id: 'cb-m7', messageId: lastIssued(issued).id }));
    prompt = lastSent(mock);
    assert.match(prompt.payload.text, /خلاصهٔ کاربر پروکسی جدید/);
    assert.match(prompt.payload.text, /نام نمایشی: همان نام کاربری \(خودکار\)/);
    assert.match(prompt.payload.text, /شناسهٔ کاربر MTProto: تولید خودکار/);
    assert.match(prompt.payload.text, /سکرت: تولید خودکار \(۳۲ کاراکتری\)/);
    assert.match(prompt.payload.text, /محدودیت حجم مصرفی: نامحدود/);
    assert.match(prompt.payload.text, /انقضا: بدون انقضا/);
    assert.match(prompt.payload.text, /حداکثر دستگاه \/ IP همزمان: نامحدود/);
    assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:confirm', 'wiz:cancel']);

    // Confirm creates an MTProto user with generated username/secret and links.
    const promptId = lastIssued(issued).id;
    await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-m8', messageId: promptId }));
    assert.equal(inbound.users.length, 1);
    const user = inbound.users[0];
    assert.match(user.username, /^[A-Za-z0-9_]+$/);
    assert.match(user.secret, /^[0-9a-f]{32}$/);
    assert.equal(user.password, undefined);
    assert.equal(user.name, user.username);
    assert.equal(user.dataLimitBytes, 0);
    assert.equal(user.expiresAt, null);
    assert.equal(user.maxUsers, 0);
    assert.equal(runtime.getStatus(inbound.id).status, 'running');
    assert.equal(state.audit[state.audit.length - 1].action, 'proxy_user.created');
    assert.equal(state.audit[state.audit.length - 1].actor, `telegram:${ADMIN_CHAT}`);

    const finalMsg = lastSent(mock);
    assert.match(finalMsg.payload.text, /کاربر پروکسی جدید ساخته شد/);
    assert.match(finalMsg.payload.text, new RegExp(`شناسهٔ کاربر MTProto: ${user.username}`));
    assert.match(finalMsg.payload.text, new RegExp(`سکرت: ${user.secret}`));
    assert.match(finalMsg.payload.text, /لینک اتصال تلگرام/);
    assert.match(finalMsg.payload.text, /tg:\/\/proxy/);
    assert.deepEqual(buttonData(finalMsg.payload.reply_markup), ['wizard:proxy', 'menu:main']);
    assert.ok(deletedIds(mock).includes(promptId), 'summary prompt with secret is deleted');
    assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  } finally {
    await runtime.shutdown();
  }
});

// ----------------------------------------------------------- admin wizard

test('telegram: admin wizard asks one field at a time and creates an admin with the random password button', async () => {
  const { tg, mock, state, store, issued } = setupTelegram();
  createSubuser(state, { username: 'bob', password: 'bobpass12', role: 'admin' });
  store.save();

  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:admin', { id: 'cb-a1' }));
  assert.equal(callsOf(mock, 'answerCallbackQuery').pop().payload.callback_query_id, 'cb-a1');
  let prompt = lastSent(mock);
  assert.match(prompt.payload.text, /گام 1 از 3 — نام کاربری مدیر پنل را وارد کنید/);
  assert.match(prompt.payload.text, /نقش همهٔ مدیران فرعی «مدیر \(admin\)» است/);
  assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:cancel']);

  // Invalid, reserved and duplicate usernames are rejected in place.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'ab'));
  assert.match(lastSentText(mock), /❌ نام کاربری باید ۳ تا ۳۲ کاراکتر/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'admin'));
  assert.match(lastSentText(mock), /این نام کاربری رزرو شده است/);
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'BOB'));
  assert.match(lastSentText(mock), /این نام کاربری قبلاً ثبت شده است/);
  assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'username');

  // Valid username -> step 2 asks for the password and offers the random-password button.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'Carol'));
  prompt = lastSent(mock);
  const passwordPromptId = lastIssued(issued).id;
  assert.match(prompt.payload.text, /گام 2 از 3 — رمز عبور مدیر «carol» را وارد کنید/);
  assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:genpass', 'wiz:cancel']);
  assert.equal(tg._wizards.get(ADMIN_CHAT).data.username, 'carol');

  // Too-short password fails; the wizard stays on the password step.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'short'));
  assert.match(lastSentText(mock), /❌ رمز عبور باید حداقل ۸ کاراکتر باشد/);
  assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'password');

  // Pressing «ساخت رمز رندوم» generates a 12-character password and advances to the summary.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:genpass', { id: 'cb-a2', messageId: passwordPromptId }));
  const generated = tg._wizards.get(ADMIN_CHAT).data.password;
  assert.equal(generated.length, 12);
  assert.match(generated, /[a-z]/);
  assert.match(generated, /[A-Z]/);
  assert.match(generated, /[0-9]/);
  assert.equal(tg._wizards.get(ADMIN_CHAT).step, 'confirm');
  assert.ok(deletedIds(mock).includes(passwordPromptId), 'password prompt is deleted after generating');
  prompt = lastSent(mock);
  const summaryPromptId = lastIssued(issued).id;
  assert.match(prompt.payload.text, /خلاصهٔ مدیر جدید/);
  assert.match(prompt.payload.text, /نام کاربری: carol/);
  assert.match(prompt.payload.text, /نقش: مدیر \(admin\)/);
  assert.match(prompt.payload.text, new RegExp(`رمز عبور: ${generated}`));
  assert.deepEqual(buttonData(prompt.payload.reply_markup), ['wiz:confirm', 'wiz:cancel']);
  assert.equal(state.users.length, 1, 'nothing is created before the confirm button');

  // Confirm creates the admin with the admin role only.
  const promptIds = tg._wizards.get(ADMIN_CHAT).promptIds.slice();
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-a3', messageId: summaryPromptId }));
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  assert.equal(state.users.length, 2);
  const carol = state.users.find((u) => u.username === 'carol');
  assert.ok(carol);
  assert.equal(carol.role, 'admin');
  assert.equal(verifyPassword(generated, carol.passwordHash), true);
  const audit = state.audit[state.audit.length - 1];
  assert.equal(audit.action, 'user.created');
  assert.equal(audit.actor, `telegram:${ADMIN_CHAT}`);
  assert.match(audit.details, /carol \(admin\) via Telegram/);

  const finalMsg = lastSent(mock);
  assert.match(finalMsg.payload.text, /مدیر جدید ساخته شد/);
  assert.match(finalMsg.payload.text, /نام کاربری: carol/);
  assert.match(finalMsg.payload.text, /نقش: مدیر/);
  assert.match(finalMsg.payload.text, new RegExp(`رمز عبور: ${generated}`));
  assert.match(finalMsg.payload.text, /پیام حاوی رمز حذف شد/);
  assert.deepEqual(buttonData(finalMsg.payload.reply_markup), ['wizard:admin', 'menu:main']);
  const deleted = deletedIds(mock);
  for (const id of promptIds) assert.ok(deleted.includes(id), `admin wizard prompt ${id} is deleted`);
  assert.equal(deleted.includes(lastIssued(issued).id), false, 'the result message is not deleted');
});

test('telegram: admin wizard accepts a typed password and rejects a duplicate at confirm time', async () => {
  const { tg, mock, state, store, issued } = setupTelegram();
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:admin', { id: 'cb-t1' }));
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'dave'));
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'TypedPass123', { message_id: 401 }));
  let prompt = lastSent(mock);
  assert.match(prompt.payload.text, /خلاصهٔ مدیر جدید/);
  assert.match(prompt.payload.text, /رمز عبور: TypedPass123/);
  const summaryId = lastIssued(issued).id;
  assert.deepEqual(tg._wizards.get(ADMIN_CHAT).data.secretMessageIds, [401]);

  // Another session creates "dave" before the admin presses confirm: the wizard reports the error and keeps the wizard.
  createSubuser(state, { username: 'dave', password: 'OtherPass123', role: 'admin' });
  store.save();
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-t2', messageId: summaryId }));
  assert.match(lastSentText(mock), /❌ این نام کاربری قبلاً ثبت شده است/);
  assert.equal(state.users.length, 1);
  assert.equal(tg._wizards.has(ADMIN_CHAT), true);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), ['wiz:cancel']);
  // Cancel cleans up the prompts and the typed-password message.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/cancel'));
  assert.match(lastSentText(mock), /عملیات لغو شد/);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  const deleted = deletedIds(mock);
  assert.ok(deleted.includes(summaryId));
  assert.ok(deleted.includes(401));
});

// --------------------------------------------------------------- cancelling

test('telegram: /cancel and wiz:cancel abort wizards, stale buttons are explained and /start reopens the menu', async () => {
  const { tg, mock, issued } = setupTelegram();
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/cancel'));
  assert.match(lastSentText(mock), /عملیات فعالی برای لغو وجود ندارد/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  // A stale wizard button with no active wizard explains how to restart.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:confirm', { id: 'cb-s1' }));
  assert.match(lastSentText(mock), /این عملیات منقضی شده است/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  // Cancel through the inline button: prompt messages are deleted and the menu returns.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:admin', { id: 'cb-s2' }));
  const firstPromptId = lastIssued(issued).id;
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, 'eve')); // -> password prompt
  const secondPromptId = lastIssued(issued).id;
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wiz:cancel', { id: 'cb-s3', messageId: secondPromptId }));
  assert.match(lastSentText(mock), /عملیات لغو شد/);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  const deleted = deletedIds(mock);
  assert.ok(deleted.includes(firstPromptId) && deleted.includes(secondPromptId));
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  // Unknown button while a wizard is active.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:admin', { id: 'cb-s4' }));
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'nonsense', { id: 'cb-s5' }));
  assert.match(lastSentText(mock), /دکمهٔ ناشناخته است/);
  assert.equal(tg._wizards.has(ADMIN_CHAT), true);

  // /cancel via text aborts the same wizard.
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/cancel'));
  assert.match(lastSentText(mock), /عملیات لغو شد/);
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);

  // /start clears any active wizard silently and re-opens the main glass menu.
  await tg.handleUpdate(callbackUpdate(ADMIN_CHAT, 'wizard:admin', { id: 'cb-s6' }));
  const messagesBefore = sentMessages(mock).length;
  await tg.handleUpdate(textUpdate(ADMIN_CHAT, '/start'));
  assert.equal(tg._wizards.has(ADMIN_CHAT), false);
  assert.equal(sentMessages(mock).length, messagesBefore + 1, '/start sends only the welcome menu');
  assert.match(lastSentText(mock), /به ربات مدیریت ProxyGate خوش آمدید/);
  assert.deepEqual(buttonData(lastSent(mock).payload.reply_markup), buttonData(mainMenuKeyboard()));

  // Every callback from this test was answered exactly once.
  const answered = callsOf(mock, 'answerCallbackQuery').map((c) => c.payload.callback_query_id);
  assert.deepEqual(answered, ['cb-s1', 'cb-s2', 'cb-s3', 'cb-s4', 'cb-s5', 'cb-s6']);
});

// ------------------------------------------------------------- long polling

test('telegram: long-polling loop fetches message and callback updates, advances offset and stops cleanly', async () => {
  let getUpdatesCalls = 0;
  const setup = setupTelegram({
    setupMock: {
      after(call) {
        if (call.method === 'getUpdates') {
          getUpdatesCalls += 1;
          if (getUpdatesCalls === 1) {
            return jsonResponse({
              ok: true,
              result: [
                { update_id: 7, message: { message_id: 5, chat: { id: Number(ADMIN_CHAT), type: 'private' }, text: '/id' } },
                {
                  update_id: 8,
                  callback_query: {
                    id: 'cb-loop',
                    from: { id: Number(ADMIN_CHAT), is_bot: false, first_name: 'Admin' },
                    message: { message_id: 60, chat: { id: Number(ADMIN_CHAT), type: 'private' } },
                    data: 'menu:id',
                  },
                },
              ],
            });
          }
          return jsonResponse({ ok: true, result: [] });
        }
        return undefined;
      },
    },
  });
  const { tg, store, mock } = setup;
  await tg.start();
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (store.state.settings.telegram.lastUpdateId === 8 && callsOf(mock, 'editMessageText').length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  assert.equal(store.state.settings.telegram.lastUpdateId, 8);
  assert.equal(store.state.settings.telegram.username, 'pg_test_bot');
  assert.equal(store.state.settings.telegram.status, 'running');
  assert.match(sentMessages(mock)[0].payload.text, /Chat ID شما: 999/);
  const answer = callsOf(mock, 'answerCallbackQuery').find((c) => c.payload.callback_query_id === 'cb-loop');
  assert.ok(answer, 'callback_query updates from getUpdates are handled');
  const edit = callsOf(mock, 'editMessageText').find((c) => c.payload.message_id === 60);
  assert.ok(edit);
  assert.equal(edit.payload.text, 'Chat ID شما: 999');
  const firstUpdateCall = callsOf(mock, 'getUpdates')[0];
  assert.equal(firstUpdateCall.payload.offset, 1);
  assert.deepEqual(getUpdatesAllowed(firstUpdateCall), ['message', 'callback_query']);

  await tg.stop();
  assert.equal(tg._running, false);
  const callsAfterStop = mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(mock.calls.length, callsAfterStop, 'polling loop must not continue after stop()');
});
