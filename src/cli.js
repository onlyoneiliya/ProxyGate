#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { loadConfig } = require('./config');
const { Store, createInitialState, generateBasePath, normalizeBasePathInput } = require('./state');
const {
  hashPassword,
  validatePassword,
  issueOwnerActivation,
  ownerActivationRequired,
  DEFAULT_ACTIVATION_TTL_HOURS,
} = require('./auth');
const { normalizeDomain, normalizePublicIp } = require('./mtproto');
const { buildLoginUrls, effectiveLoginMode, LOGIN_MODES } = require('./ssl');
const { updateProxyGate } = require('./update');
const { HttpError } = require('./util');

const LOGIN_MODE_LABELS = {
  domain: 'فقط دامنه',
  ip: 'فقط آی‌پی',
  both: 'هر دو (دامنه و آی‌پی)',
};

function printHelp() {
  const lines = [
    'ProxyGate — پنل مدیریت پروکسی SOCKS5 و MTProto',
    '',
    'دستورها:',
    '  init             ساخت فایل وضعیت اولیه (کد فعال‌سازی موقت یا رمز مدیر اصلی، پورت، مسیر پنل، دامنه و IP)',
    '  serve            اجرای پنل و همه اینباندهای فعال',
    '  info             نمایش مسیر پنل، پورت، وضعیت فعال‌سازی و لینک‌های ورود',
    '  validate         بررسی سلامت فایل وضعیت و تنظیمات محیطی',
    '  activation-code  ساخت کد فعال‌سازی موقت جدید برای مدیر اصلی (تا اولین ورود)',
    '  update           به‌روزرسانی پنل از آخرین انتشار GitHub (با پشتیبان‌گیری و بازگردانی خودکار)',
    '',
    'گزینه‌های init:',
    '  --activation            ساخت حساب مدیر اصلی در حالت فعال‌سازی با کد موقت (بدون رمز عبور)',
    '  --activation-ttl-hours  مدت اعتبار کد فعال‌سازی (۱ تا ۷۲۰ ساعت؛ پیش‌فرض ۷۲)',
    '  --login-mode <mode>     روش ورود اولیه: domain، ip یا both (پیش‌فرض: با SSL → domain، وگرنه both)',
    '  --password-stdin        خواندن رمز مدیر اصلی از ورودی استاندارد (حالت رمز عبور)',
    '  --password <value>      تعیین رمز مدیر اصلی در آرگومان (توصیه نمی‌شود؛ حالت رمز عبور)',
    '  --port <1-65535>        پورت پنل (پیش‌فرض 8080 یا PROXYGATE_PORT)',
    '  --base-path </path>     مسیر مخفی پنل (پیش‌فرض: تولید تصادفی /pg-xxxxxxxxxxxxxxxx)',
    '  --public-ip <ip>        IP عمومی سرور برای لینک ورود',
    '  --domain <name>         دامنه پنل؛ مثلاً panel.example.com',
    '  --ssl                   فعال‌سازی HTTPS خودکار برای دامنه (نیازمند نصب Caddy و ابزار proxygate-ssl)',
    '  --force                 بازنویسی فایل وضعیت موجود (با احتیاط)',
    '  --force-base-path       هنگام بازنویسی، مسیر جدید تولید شود',
    '',
    'گزینه‌های activation-code:',
    '  --ttl-hours <1-720>     مدت اعتبار کد جدید (پیش‌فرض ۷۲ ساعت)',
    '',
    'گزینه‌های update:',
    '  --check                 فقط بررسی وجود نسخهٔ جدید (بدون تغییر)',
    '  --version <tag>         نصب نسخهٔ مشخص، مثلاً v1.1.0 (به‌جای آخرین انتشار)',
    '  --source <url>          دانلود بسته از آدرس دلخواه (فایل tar.gz)',
    '  --force                 نصب حتی اگر نسخهٔ بسته مساوی یا قدیمی‌تر باشد',
    '',
    'محیط:',
    '  PROXYGATE_DATA_DIR      پوشه داده‌ها (پیش‌فرض: data کنار پروژه یا /var/lib/proxygate)',
    '  PROXYGATE_HOST          آدرس شنود پنل (پیش‌فرض 0.0.0.0)',
    '  PROXYGATE_PORT          پورت پنل (پیش‌فرض 8080)',
    '  PROXYGATE_TELEMT_BIN    مسیر باینری Telemt (پیش‌فرض /usr/local/bin/telemt)',
    '  PROXYGATE_SSL_HELPER    مسیر ابزار SSL (پیش‌فرض /usr/local/bin/proxygate-ssl)',
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      args._.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const key = (eq === -1 ? token.slice(2) : token.slice(2, eq)).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (eq !== -1) {
      args[key] = token.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[key] = argv[i + 1];
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

function readHiddenLine(promptText) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    const originalWrite = rl._writeToOutput ? rl._writeToOutput.bind(rl) : null;
    if (originalWrite) {
      rl._writeToOutput = (text) => {
        if (!muted) originalWrite(text);
      };
    }
    process.stdout.write(promptText);
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
    rl.on('error', reject);
  });
}

function normalizePortInput(value, fallback) {
  const raw = value === undefined || value === null || value === '' ? fallback : value;
  const port = Number.parseInt(String(raw), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('پورت پنل باید بین ۱ تا ۶۵۵۳۵ باشد.');
  return port;
}

function parseTtlHours(value, fallback = DEFAULT_ACTIVATION_TTL_HOURS) {
  if (value === undefined || value === null || value === '') return fallback;
  const hours = Number.parseInt(String(value), 10);
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
    throw new Error('مدت اعتبار کد فعال‌سازی باید بین ۱ تا ۷۲۰ ساعت باشد.');
  }
  return hours;
}

function printActivationLines(lines, activation) {
  lines.push(
    '',
    '🔐 حساب مدیر اصلی هنوز فعال نشده است.',
    `کد فعال‌سازی موقت: ${activation.code}`,
    `انقضای کد فعال‌سازی: ${activation.expiresAt} (${activation.ttlHours} ساعت)`,
    'برای ورود، لینک بالا را باز کنید؛ در اولین ورود این کد را وارد کنید و نام کاربری و رمز عبور دلخواه خود را برای مدیر اصلی انتخاب کنید.',
    'این کد فقط یک‌بار قابل استفاده است و فقط هش آن ذخیره می‌شود. برای ساخت کد جدید: sudo proxygate activation-code',
  );
  return lines;
}

async function cmdInit(args) {
  const config = loadConfig(process.env);
  const store = new Store(config.dataDir, config.stateFile);
  const exists = store.exists();
  if (exists && !args.force) {
    throw new Error(`فایل وضعیت از قبل وجود دارد: ${config.stateFile}\nبرای جلوگیری از پاک‌شدن اطلاعات، init دوباره اجرا نمی‌شود. برای بازنویسی آگاهانه از --force استفاده کنید.`);
  }

  const passwordSupplied = Boolean((typeof args.password === 'string' && args.password) || args.passwordStdin);
  const activationMode = Boolean(args.activation);
  if (activationMode && passwordSupplied) {
    throw new Error('گزینهٔ --activation با --password/--password-stdin هم‌زمان قابل استفاده نیست.');
  }
  const ttlHours = parseTtlHours(args.activationTtlHours);

  let password = '';
  if (!activationMode) {
    if (typeof args.password === 'string' && args.password) {
      password = args.password;
    } else if (args.passwordStdin) {
      password = (await readStdin()).replace(/\r?\n$/, '');
      if (!password) throw new Error('رمز عبور از ورودی استاندارد دریافت نشد.');
    } else if (process.stdin.isTTY) {
      const first = await readHiddenLine('رمز عبور مدیر اصلی (حداقل ۸ کاراکتر): ');
      const second = await readHiddenLine('تکرار رمز عبور: ');
      if (first !== second) throw new Error('رمز عبور و تکرار آن یکسان نیستند.');
      password = first;
    } else {
      throw new Error('رمز عبور را با --password-stdin (یا --password) مشخص کنید؛ یا برای حالت کد فعال‌سازی از --activation استفاده کنید.');
    }
    password = password.replace(/\r?\n$/, '');
    const passwordError = validatePassword(password);
    if (passwordError) throw new Error(passwordError);
  }

  const panelPort = normalizePortInput(args.port, config.port || 8080);
  let basePath;
  if (args.force && exists && !args.forceBasePath) {
    try {
      basePath = store.load().settings.basePath;
    } catch {
      // A corrupt state file cannot provide a base path.
    }
  }
  if (args.basePath) basePath = normalizeBasePathInput(args.basePath);
  if (!basePath) basePath = generateBasePath();

  let domain = '';
  try {
    domain = normalizeDomain(args.domain ?? '');
  } catch (err) {
    throw new Error(`دامنه معتبر نیست: ${err.message}`);
  }
  let publicIp = '';
  try {
    publicIp = normalizePublicIp(args.publicIp ?? '');
  } catch (err) {
    throw new Error(`آی‌پی عمومی معتبر نیست: ${err.message}`);
  }
  const sslEnabled = Boolean(args.ssl);
  if (sslEnabled && !domain) throw new Error('برای فعال‌سازی SSL خودکار باید دامنه (--domain) وارد کنید.');

  // Initial login method: HTTPS always means domain-only; otherwise the
  // installer/CLI can choose domain, IP or both. Defaults stay compatible.
  let loginMode = sslEnabled ? 'domain' : 'both';
  if (args.loginMode !== undefined && args.loginMode !== true) {
    const requested = String(args.loginMode).trim().toLowerCase();
    if (!LOGIN_MODES.includes(requested)) {
      throw new Error('روش ورود باید یکی از domain، ip یا both باشد.');
    }
    loginMode = requested;
  }
  if (sslEnabled) loginMode = 'domain';
  if (loginMode === 'domain' && !domain) {
    throw new Error('برای ورود فقط با دامنه باید دامنه (--domain) وارد کنید.');
  }
  if (loginMode === 'ip' && !publicIp) {
    throw new Error('برای ورود فقط با آی‌پی باید آی‌پی عمومی (--public-ip) وارد کنید.');
  }

  const state = createInitialState({
    passwordHash: activationMode ? '' : hashPassword(password),
    basePath,
    panelPort,
    publicIp,
    domain,
    sslEnabled,
  });
  state.settings.loginMode = loginMode;
  state.settings.sslApplied = false;
  let activation = null;
  if (activationMode) {
    activation = issueOwnerActivation(state, { ttlHours });
  }
  store.setState(state);
  store.save();

  const urls = buildLoginUrls(state.settings);
  const lines = [
    '✅ ProxyGate با موفقیت راه‌اندازی شد.',
    `فایل وضعیت: ${config.stateFile}`,
    `پورت پنل: ${panelPort}`,
    `مسیر مخفی پنل: ${basePath}`,
    `روش ورود: ${LOGIN_MODE_LABELS[loginMode] || loginMode}`,
    '',
    'لینک ورود:',
    ...(urls.length > 0 ? urls.map((item) => `  ${item.label}: ${item.url}`) : [`  http://<SERVER-IP>:${panelPort}${basePath}/`]),
  ];
  if (activation) {
    printActivationLines(lines, activation);
  } else {
    lines.push(
      '',
      sslEnabled
        ? 'برای اعمال HTTPS خودکار، پس از نصب Caddy و ابزار proxygate-ssl پنل را اجرا کرده و در بخش «دسترسی و دامنه» یک‌بار ذخیره کنید.'
        : 'برای فعال‌سازی HTTPS خودکار، دامنه را در بخش «دسترسی و دامنه» تنظیم کنید (نیازمند Caddy).',
      'رمز عبور مدیر اصلی فقط به‌صورت هش ذخیره شده است؛ آن را در جای امن نگه دارید.',
    );
  }
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function cmdActivationCode(args) {
  const config = loadConfig(process.env);
  const store = new Store(config.dataDir, config.stateFile);
  const state = store.load();
  if (!state) throw new Error(`فایل وضعیت پیدا نشد: ${config.stateFile}`);
  if (!ownerActivationRequired(state)) {
    throw new Error('حساب مدیر اصلی قبلاً فعال شده است و کد فعال‌سازی لازم نیست. برای تغییر رمز، وارد پنل شوید.');
  }
  const ttlHours = parseTtlHours(args.ttlHours);
  const activation = issueOwnerActivation(state, { ttlHours });
  store.save();
  const urls = buildLoginUrls(state.settings);
  const lines = [
    '✅ کد فعال‌سازی موقت جدید ساخته شد (کد قبلی دیگر معتبر نیست).',
    ...(urls.length > 0 ? ['', 'لینک ورود:', ...urls.map((item) => `  ${item.label}: ${item.url}`)] : []),
  ];
  printActivationLines(lines, activation);
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function cmdUpdate(args) {
  const isRoot = typeof process.getuid !== 'function' || process.getuid() === 0;
  if (!isRoot && process.env.PROXYGATE_UPDATE_SKIP_ROOT_CHECK !== '1') {
    throw new Error('به‌روزرسانی ProxyGate باید با دسترسی root اجرا شود (مثلاً: sudo proxygate update).');
  }
  const dataDir = path.resolve(process.env.PROXYGATE_DATA_DIR || '/var/lib/proxygate');
  const result = await updateProxyGate({
    appDir: process.env.PROXYGATE_APP_DIR || path.resolve(__dirname, '..'),
    dataDir,
    stateFile: path.join(dataDir, 'state.json'),
    backupDir: process.env.PROXYGATE_UPDATE_BACKUP_DIR || undefined,
    apiUrl: process.env.PROXYGATE_UPDATE_API || undefined,
    repo: process.env.PROXYGATE_UPDATE_REPO || undefined,
    version: typeof args.version === 'string' ? args.version : undefined,
    sourceUrl: typeof args.source === 'string' ? args.source : undefined,
    check: Boolean(args.check),
    force: Boolean(args.force),
    service: process.env.PROXYGATE_UPDATE_SERVICE || undefined,
    appUser: process.env.PROXYGATE_APP_USER || undefined,
  });
  return result;
}

function waitForShutdown(app, logger) {
  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.log?.(`\nدریافت ${signal} — در حال توقف پنل و موتورها...`);
    try {
      await app.close();
    } catch (err) {
      logger.error?.(`shutdown error: ${err.message}`);
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
  process.on('SIGHUP', () => { shutdown('SIGHUP'); });
  process.on('unhandledRejection', (err) => {
    logger.error?.(`unhandled rejection: ${err && err.stack ? err.stack : err}`);
  });
  process.on('uncaughtException', (err) => {
    logger.error?.(`uncaught exception: ${err && err.stack ? err.stack : err}`);
  });
}

async function cmdServe() {
  const { Application } = require('./app');
  const config = loadConfig(process.env);
  const app = new Application({ config });
  await app.initialize();
  const address = await app.listen();
  const state = app.state;
  const urls = buildLoginUrls(state.settings);
  const logger = console;
  logger.log?.('🚀 ProxyGate در حال اجراست.');
  logger.log?.(`   شنود: ${typeof address === 'string' ? address : `${address.address}:${address.port}`}`);
  logger.log?.(`   مسیر مخفی پنل: ${state.settings.basePath}/`);
  if (urls.length > 0) {
    for (const item of urls) logger.log?.(`   ${item.label}: ${item.url}`);
  } else {
    logger.log?.(`   لینک ورود: http://<SERVER-IP>:${state.settings.panelPort}${state.settings.basePath}/`);
  }
  logger.log?.(`   اینباندهای فعال: ${state.inbounds.filter((item) => item.enabled).length} از ${state.inbounds.length}`);
  if (ownerActivationRequired(state)) {
    logger.log?.('   🔐 حساب مدیر اصلی در انتظار فعال‌سازی است؛ کد موقت را در اولین ورود وارد کنید (ساخت کد جدید: sudo proxygate activation-code).');
  }
  waitForShutdown(app, logger);
}

async function cmdInfo() {
  const config = loadConfig(process.env);
  const store = new Store(config.dataDir, config.stateFile);
  const state = store.load();
  if (!state) throw new Error(`فایل وضعیت پیدا نشد: ${config.stateFile}`);
  const urls = buildLoginUrls(state.settings);
  const loginMode = effectiveLoginMode(state.settings);
  const loginModeLabel = LOGIN_MODE_LABELS[loginMode] || loginMode;
  const activationPending = ownerActivationRequired(state);
  const activation = state.owner && state.owner.activation ? state.owner.activation : null;
  const ownerLines = activationPending
    ? [
      'وضعیت مدیر اصلی: فعال‌سازی‌نشده (در انتظار ورود کد فعال‌سازی موقت)',
      `انقضای کد فعال‌سازی: ${activation && activation.expiresAt ? activation.expiresAt : '—'}`,
      'ساخت کد جدید: sudo proxygate activation-code',
    ]
    : ['وضعیت مدیر اصلی: فعال'];
  const lines = [
    `فایل وضعیت: ${config.stateFile}`,
    `پورت پنل: ${state.settings.panelPort}`,
    `مسیر مخفی پنل: ${state.settings.basePath}/`,
    `دامنه: ${state.settings.domain || '—'}`,
    `IP عمومی: ${state.settings.publicIp || '—'}`,
    `SSL خودکار: ${state.settings.sslEnabled ? 'فعال' : 'غیرفعال'}`,
    `روش ورود: ${loginModeLabel}`,
    ...ownerLines,
    `تعداد اینباندها: ${state.inbounds.length}`,
    `تعداد مدیران فرعی: ${state.users.length}`,
    `آخرین بکاپ: ${state.settings.backup.lastBackupAt || 'هنوز ساخته نشده'}`,
    '',
    'لینک‌های ورود:',
    ...(urls.length > 0 ? urls.map((item) => `  ${item.label}: ${item.url}`) : [`  http://<SERVER-IP>:${state.settings.panelPort}${state.settings.basePath}/`]),
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function cmdValidate() {
  const config = loadConfig(process.env);
  const store = new Store(config.dataDir, config.stateFile);
  const state = store.load();
  if (!state) throw new Error(`فایل وضعیت پیدا نشد: ${config.stateFile}`);
  const problems = [];
  if (ownerActivationRequired(state)) {
    const activation = state.owner && state.owner.activation;
    if (!activation || typeof activation.codeHash !== 'string' || !activation.codeHash.startsWith('scrypt$')) {
      problems.push('هش کد فعال‌سازی مدیر اصلی موجود نیست؛ با «sudo proxygate activation-code» کد جدید بسازید.');
    }
  } else if (!state.owner || typeof state.owner.passwordHash !== 'string' || !state.owner.passwordHash.startsWith('scrypt$')) {
    problems.push('هش رمز مدیر اصلی موجود نیست.');
  }
  if (!/^\/[A-Za-z0-9._~/-]+$/.test(state.settings.basePath || '')) problems.push('مسیر پنل معتبر نیست.');
  const seenPorts = new Set();
  for (const inbound of state.inbounds) {
    if (seenPorts.has(inbound.port)) problems.push(`پورت تکراری ${inbound.port} در اینباندها.`);
    seenPorts.add(inbound.port);
    if (inbound.protocol === 'mtproto') {
      try {
        fs.accessSync(config.telemtBin, fs.constants.X_OK);
      } catch {
        problems.push(`باینری Telemt در «${config.telemtBin}» در دسترس نیست (برای اینباند ${inbound.name}).`);
      }
    }
  }
  if (state.settings.sslEnabled) {
    if (!state.settings.domain) problems.push('SSL فعال است اما دامنه ثبت نشده.');
    if (config.sslHelper && !fs.existsSync(config.sslHelper)) {
      problems.push(`ابزار SSL در «${config.sslHelper}» پیدا نشد.`);
    }
  }
  if (problems.length > 0) {
    process.stderr.write(`⚠️ مشکلات یافت‌شده:\n${problems.map((p) => ` - ${p}`).join('\n')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('✅ فایل وضعیت و تنظیمات محیطی سالم به نظر می‌رسد.\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || '';
  if (!command || command === 'help' || args.help) {
    printHelp();
    return;
  }
  if (command === 'init') return cmdInit(args);
  if (command === 'serve') return cmdServe();
  if (command === 'info') return cmdInfo();
  if (command === 'validate') return cmdValidate();
  if (command === 'activation-code') return cmdActivationCode(args);
  if (command === 'update') return cmdUpdate(args);
  throw new Error(`دستور ناشناخته: ${command}`);
}

main().catch((err) => {
  const message = err instanceof HttpError || err instanceof Error ? err.message : String(err);
  process.stderr.write(`❌ خطا: ${message}\n`);
  process.exit(1);
});
