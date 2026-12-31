'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DEFAULT_REPO = 'onlyoneiliya/ProxyGate';
const DEFAULT_BRANCH = 'main';
const DEFAULT_SERVICE = 'proxygate';
const DEFAULT_APP_USER = 'proxygate';
const DEFAULT_BACKUP_DIR = '/var/backups/proxygate';
const DEFAULT_BACKUP_KEEP = 5;
const DEFAULT_HEALTH_TIMEOUT_MS = 30000;
const DEFAULT_HEALTH_INTERVAL_MS = 1000;

// Entries owned by ProxyGate releases. Runtime state (data/), environment
// files and Caddy configuration live outside these paths and are never touched.
const MANAGED_DIRS = ['src', 'bin', 'scripts', 'test', 'docs'];
const MANAGED_FILES = ['package.json', 'README.md', 'LICENSE', '.gitignore'];
const REQUIRED_FILES = [
  'package.json',
  'src/cli.js',
  'src/app.js',
  'src/update.js',
  'src/state.js',
  'src/auth.js',
  'bin/proxygate',
  'bin/proxygate-ssl',
  'scripts/install.sh',
];
const SYNTAX_CHECK_FILES = ['src/cli.js', 'src/app.js', 'src/update.js', 'src/state.js', 'src/auth.js'];

function defaultAppDir() {
  return path.resolve(__dirname, '..');
}

function defaultFetch(url, options) {
  if (typeof globalThis.fetch !== 'function') throw new Error('fetch در این نسخهٔ Node.js در دسترس نیست.');
  return globalThis.fetch(url, options);
}

function cleanVersion(value) {
  return String(value ?? '').trim().replace(/^v/i, '');
}

function parseVersion(value) {
  const match = cleanVersion(value).match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Returns -1, 0 or 1 comparing two dotted versions; unparsable versions sort as 0. */
function compareVersions(left, right) {
  const a = parseVersion(left) || [0, 0, 0];
  const b = parseVersion(right) || [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
}

function releaseTag(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return /^v/i.test(raw) ? raw : `v${raw}`;
}

function timestampSlug(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) {
    throw new Error(`اجرای «${command}» ناموفق بود: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${result.stderr || ''}\n${result.stdout || ''}`.trim();
    throw new Error(`دستور «${command} ${args.join(' ')}» با کد ${result.status} متوقف شد${output ? `: ${output.slice(0, 500)}` : ''}`);
  }
  return { stdout: result.stdout || '', stderr: result.stderr || '' };
}

/**
 * Finds the archive to install. Prefers the latest published GitHub release;
 * when release metadata is unavailable it falls back to the repository branch
 * archive (or an explicit --version / --source).
 */
async function resolveRelease(options = {}) {
  const repo = options.repo || DEFAULT_REPO;
  const branch = options.branch || DEFAULT_BRANCH;
  const fetchImpl = options.fetchImpl || defaultFetch;
  const version = options.version ? releaseTag(options.version) : '';
  const sourceUrl = String(options.sourceUrl || '').trim();
  if (sourceUrl) {
    return { sourceUrl, tag: version || '', source: 'custom', warning: '' };
  }
  if (version) {
    return {
      sourceUrl: `https://github.com/${repo}/archive/refs/tags/${encodeURIComponent(version)}.tar.gz`,
      tag: version,
      source: 'tag',
      warning: '',
    };
  }
  const apiUrl = options.apiUrl || `https://api.github.com/repos/${repo}/releases/latest`;
  let warning = '';
  try {
    const res = await fetchImpl(apiUrl, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ProxyGate-Updater' },
    });
    if (res.ok) {
      const data = await res.json();
      const tag = data && typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
      const tarball = data && typeof data.tarball_url === 'string' ? data.tarball_url.trim() : '';
      if (tag || tarball) {
        return {
          sourceUrl: tarball || `https://github.com/${repo}/archive/refs/tags/${encodeURIComponent(tag)}.tar.gz`,
          tag: tag || releaseTag(tarball),
          source: 'release',
          releaseUrl: typeof data.html_url === 'string' ? data.html_url : '',
          warning: '',
        };
      }
      warning = 'پاسخ GitHub اطلاعات انتشار نسخه نداشت.';
    } else {
      warning = `GitHub API کد ${res.status} برگرداند.`;
    }
  } catch (err) {
    warning = err && err.message ? err.message : String(err);
  }
  return {
    sourceUrl: `https://github.com/${repo}/archive/refs/heads/${encodeURIComponent(branch)}.tar.gz`,
    tag: branch,
    source: 'branch',
    releaseUrl: '',
    warning,
  };
}

async function downloadArchive(url, destination, { fetchImpl = defaultFetch } = {}) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'ProxyGate-Updater' }, redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`دانلود بستهٔ به‌روزرسانی ناموفق بود (کد ${res.status}). آدرس: ${url}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0) throw new Error('بستهٔ به‌روزرسانی دانلودشده خالی بود.');
  fs.writeFileSync(destination, bytes, { mode: 0o600 });
  return destination;
}

function extractArchive(archive, destination) {
  fs.mkdirSync(destination, { recursive: true });
  runCommand('tar', ['-xzf', archive, '-C', destination]);
  const entries = fs.readdirSync(destination, { withFileTypes: true });
  const topDirs = entries.filter((entry) => entry.isDirectory());
  if (entries.length === 1 && topDirs.length === 1) {
    return path.join(destination, topDirs[0].name);
  }
  if (fs.existsSync(path.join(destination, 'package.json'))) return destination;
  for (const dir of topDirs) {
    const candidate = path.join(destination, dir.name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
  }
  throw new Error('ساختار بستهٔ به‌روزرسانی معتبر نیست (package.json پیدا نشد).');
}

function validateReleaseRoot(root) {
  for (const rel of REQUIRED_FILES) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error(`بستهٔ به‌روزرسانی کامل نیست (فایل ${rel} پیدا نشد).`);
    }
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch (err) {
    throw new Error(`package.json بستهٔ به‌روزرسانی خوانده نشد: ${err.message}`);
  }
  if (!pkg || pkg.name !== 'proxygate' || !parseVersion(pkg.version)) {
    throw new Error('package.json بستهٔ به‌روزرسانی معتبر نیست.');
  }
  for (const rel of SYNTAX_CHECK_FILES) {
    const res = spawnSync(process.execPath, ['--check', path.join(root, rel)], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error(`بررسی سینتکس ${rel} در بستهٔ به‌روزرسانی ناموفق بود: ${(res.stderr || '').trim().slice(0, 300)}`);
    }
  }
  return pkg;
}

function chownTree(target, uid, gid) {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return;
  const walk = (item) => {
    try { fs.chownSync(item, uid, gid); } catch { /* best effort */ }
    if (fs.lstatSync(item).isDirectory()) {
      for (const name of fs.readdirSync(item)) walk(path.join(item, name));
    }
  };
  walk(target);
}

function setReleasePermissions(root) {
  const walk = (item) => {
    const stat = fs.lstatSync(item);
    if (stat.isDirectory()) {
      try { fs.chmodSync(item, 0o755); } catch { /* ignore */ }
      for (const name of fs.readdirSync(item)) walk(path.join(item, name));
    } else if (stat.isFile()) {
      try { fs.chmodSync(item, 0o644); } catch { /* ignore */ }
    }
  };
  walk(root);
  for (const rel of ['bin/proxygate', 'bin/proxygate-ssl', 'scripts/install.sh', 'scripts/install-https.sh', 'scripts/install-ip.sh']) {
    try { fs.chmodSync(path.join(root, rel), 0o755); } catch { /* ignore */ }
  }
  chownTree(root, 0, 0);
}

function copyManagedFiles(sourceRoot, appDir) {
  fs.mkdirSync(appDir, { recursive: true });
  for (const name of MANAGED_DIRS) {
    const from = path.join(sourceRoot, name);
    const to = path.join(appDir, name);
    if (!fs.existsSync(from)) {
      if (name === 'docs') continue;
      throw new Error(`پوشهٔ ${name} در بستهٔ به‌روزرسانی پیدا نشد.`);
    }
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
  }
  for (const name of MANAGED_FILES) {
    const from = path.join(sourceRoot, name);
    if (!fs.existsSync(from)) continue;
    const to = path.join(appDir, name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.copyFileSync(from, to);
  }
  setReleasePermissions(appDir);
}

function installFileAtomic(source, destination, mode) {
  const dir = path.dirname(destination);
  if (!fs.existsSync(dir)) throw new Error(`پوشهٔ ${dir} برای نصب ابزارها پیدا نشد.`);
  const tmp = `${destination}.proxygate-tmp-${process.pid}`;
  fs.copyFileSync(source, tmp);
  fs.chmodSync(tmp, mode);
  chownTree(tmp, 0, 0);
  fs.renameSync(tmp, destination);
}

function installGlobalBins(sourceRoot, binDir = '/usr/local/bin') {
  installFileAtomic(path.join(sourceRoot, 'bin', 'proxygate'), path.join(binDir, 'proxygate'), 0o755);
  installFileAtomic(path.join(sourceRoot, 'bin', 'proxygate-ssl'), path.join(binDir, 'proxygate-ssl'), 0o755);
}

const MIGRATE_STATE_SCRIPT = `
  const path = require('path');
  const appDir = process.argv[1];
  const stateFile = process.argv[2];
  const { Store } = require(path.join(appDir, 'src', 'state.js'));
  const store = new Store(path.dirname(stateFile), stateFile);
  const state = store.load();
  if (!state) { console.error('state file not found: ' + stateFile); process.exit(1); }
  store.save();
`;

/**
 * Runs the new release's ensureStateShape() against the live state file so
 * migrations happen before the restarted service accepts requests.
 */
function migrateState({ appDir, dataDir, stateFile, appUser = DEFAULT_APP_USER, runAsApp = null, logger = console }) {
  if (typeof runAsApp === 'function') {
    runAsApp({ appDir, dataDir, stateFile, appUser });
    return;
  }
  if (!fs.existsSync(stateFile)) {
    throw new Error(`فایل وضعیت پیدا نشد: ${stateFile}`);
  }
  const nodeArgs = ['-e', MIGRATE_STATE_SCRIPT, appDir, stateFile];
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  let command = process.execPath;
  let args = nodeArgs;
  if (isRoot && process.platform !== 'win32' && appUser) {
    command = 'runuser';
    args = ['-u', appUser, '--', 'env', `PROXYGATE_DATA_DIR=${dataDir}`, process.execPath, ...nodeArgs];
  }
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    env: { ...process.env, PROXYGATE_DATA_DIR: dataDir },
  });
  if (result.error) {
    throw new Error(`به‌روزرسانی وضعیت ناموفق بود: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${result.stderr || ''}\n${result.stdout || ''}`.trim();
    throw new Error(`به‌روزرسانی وضعیت ناموفق بود${output ? `: ${output.slice(0, 400)}` : ''}`);
  }
  if (logger && typeof logger.log === 'function') {
    logger.log('  وضعیت پنل با نسخهٔ جدید همگام شد.');
  }
}

function restartServiceDefault({ service = DEFAULT_SERVICE } = {}) {
  const systemctl = process.env.PROXYGATE_UPDATE_SYSTEMCTL || 'systemctl';
  runCommand(systemctl, ['restart', service]);
}

function panelHealthUrl(state) {
  const s = (state && state.settings) || {};
  const base = String(s.basePath || '').replace(/\/+$/, '');
  const ssl = Boolean(s.sslEnabled && s.sslApplied && s.domain);
  const port = ssl ? Number(s.internalPanelPort) || 18080 : Number(s.panelPort) || 8080;
  return `http://127.0.0.1:${port}${base}/api/meta`;
}

async function waitForPanelHealth({ stateFile, expectedVersion, timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS, intervalMs = DEFAULT_HEALTH_INTERVAL_MS }) {
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return false;
  }
  const url = panelHealthUrl(state);
  const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
  for (;;) {
    try {
      const res = await defaultFetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (data && data.name === 'ProxyGate' && (!data.version || !expectedVersion || compareVersions(data.version, expectedVersion) === 0)) {
          return true;
        }
      }
    } catch {
      // Service may still be restarting; retry until the deadline.
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(0, Number(intervalMs) || 0), remaining)));
  }
  return false;
}

function restoreAppBackup(backupDir, appDir) {
  for (const name of [...MANAGED_DIRS, ...MANAGED_FILES]) {
    const from = path.join(backupDir, name);
    const to = path.join(appDir, name);
    if (fs.existsSync(from)) {
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(from, to, { recursive: true });
    } else {
      fs.rmSync(to, { recursive: true, force: true });
    }
  }
  setReleasePermissions(appDir);
}

function cleanupOldBackups(backupRoot, keep = DEFAULT_BACKUP_KEEP) {
  let entries = [];
  try {
    entries = fs.readdirSync(backupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('update-'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return;
  }
  const remove = entries.slice(0, Math.max(0, entries.length - Math.max(1, keep)));
  for (const name of remove) {
    try { fs.rmSync(path.join(backupRoot, name), { recursive: true, force: true }); } catch { /* ignore */ }
    try { fs.rmSync(path.join(backupRoot, `${name}.state.json`), { force: true }); } catch { /* ignore */ }
  }
}

/**
 * Downloads the newest release, swaps the application files, migrates state,
 * restarts the service and checks /api/meta. Any failure restores the backup.
 */
async function updateProxyGate(options = {}) {
  const appDir = path.resolve(options.appDir || defaultAppDir());
  const dataDir = path.resolve(options.dataDir || process.env.PROXYGATE_DATA_DIR || '/var/lib/proxygate');
  const stateFile = options.stateFile || path.join(dataDir, 'state.json');
  const backupRoot = path.resolve(options.backupDir || process.env.PROXYGATE_UPDATE_BACKUP_DIR || DEFAULT_BACKUP_DIR);
  const logger = options.logger || console;
  const fetchImpl = options.fetchImpl || defaultFetch;
  const service = options.service || process.env.PROXYGATE_UPDATE_SERVICE || DEFAULT_SERVICE;
  const appUser = options.appUser || process.env.PROXYGATE_APP_USER || DEFAULT_APP_USER;
  const keepBackups = options.keepBackups !== undefined ? Number(options.keepBackups) : DEFAULT_BACKUP_KEEP;
  const log = (message) => { if (logger && typeof logger.log === 'function') logger.log(message); };

  const currentPkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  const currentVersion = String(currentPkg.version || '0.0.0');
  log(`نسخهٔ فعلی ProxyGate: ${currentVersion}`);

  log('بررسی آخرین انتشار نسخه...');
  const release = await resolveRelease({
    apiUrl: options.apiUrl,
    repo: options.repo || process.env.PROXYGATE_UPDATE_REPO,
    branch: options.branch,
    version: options.version,
    sourceUrl: options.sourceUrl,
    fetchImpl,
  });
  if (release.warning) log(`  توجه: ${release.warning} — از آرشیو ${release.tag} استفاده می‌شود.`);
  log(`  منبع: ${release.sourceUrl}`);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proxygate-update-'));
  let backupDir = '';
  let stateBackup = '';
  let stateStat = null;
  try {
    const archive = path.join(workDir, 'release.tar.gz');
    log('دانلود بستهٔ به‌روزرسانی...');
    await downloadArchive(release.sourceUrl, archive, { fetchImpl });
    log('استخراج و بررسی بسته...');
    const extractedRoot = extractArchive(archive, path.join(workDir, 'extracted'));
    const nextPkg = validateReleaseRoot(extractedRoot);
    const nextVersion = String(nextPkg.version);
    const comparison = compareVersions(nextVersion, currentVersion);
    log(`نسخهٔ موجود در بسته: ${nextVersion}`);
    if (comparison === 0 && !options.force) {
      log('پنل هم‌اکنون روی آخرین نسخه است؛ تغییری اعمال نشد.');
      return { updated: false, reason: 'up_to_date', currentVersion, nextVersion, release };
    }
    if (options.check) {
      if (comparison < 0) {
        log(`نسخهٔ نصب‌شده (${currentVersion}) جدیدتر از آخرین انتشار (${nextVersion}) است؛ تغییری لازم نیست.`);
        return { updated: false, reason: 'newer_installed', currentVersion, nextVersion, release };
      }
      log(`به‌روزرسانی در دسترس است: ${currentVersion} → ${nextVersion}`);
      return { updated: false, reason: 'check', currentVersion, nextVersion, release };
    }
    if (comparison < 0) {
      throw new Error(`نسخهٔ بسته (${nextVersion}) قدیمی‌تر از نسخهٔ نصب‌شده (${currentVersion}) است؛ اگر واقعاً می‌خواهید نصب کنید از --force استفاده کنید.`);
    }

    // 1) Full application backup (runtime data lives outside appDir and is skipped).
    const baseName = `update-${timestampSlug()}`;
    backupDir = path.join(backupRoot, baseName);
    let suffix = 1;
    while (fs.existsSync(backupDir)) {
      backupDir = path.join(backupRoot, `${baseName}-${suffix}`);
      suffix += 1;
    }
    fs.mkdirSync(backupRoot, { recursive: true });
    const dataDirInsideApp = path.resolve(path.join(appDir, 'data'));
    fs.cpSync(appDir, backupDir, {
      recursive: true,
      filter: (src) => path.resolve(src) !== dataDirInsideApp,
    });
    if (fs.existsSync(stateFile)) {
      stateStat = fs.statSync(stateFile);
      stateBackup = `${backupDir}.state.json`;
      fs.copyFileSync(stateFile, stateBackup);
      try { fs.chmodSync(stateBackup, 0o600); } catch { /* ignore */ }
    }
    log(`  پشتیبان برنامه: ${backupDir}`);

    // 2) Swap only the managed application files; data/env/Caddy stay intact.
    try {
      copyManagedFiles(extractedRoot, appDir);
      if (options.installBins !== false) {
        installGlobalBins(appDir, options.binDir || '/usr/local/bin');
      }
      if (options.migrateState !== false) {
        migrateState({ appDir, dataDir, stateFile, appUser, runAsApp: options.runAsApp, logger });
      }
      log('راه‌اندازی مجدد سرویس...');
      if (typeof options.restartService === 'function') {
        await options.restartService({ service });
      } else {
        restartServiceDefault({ service });
      }
      log('بررسی سلامت پنل...');
      const healthy = typeof options.checkHealth === 'function'
        ? await options.checkHealth({ expectedVersion: nextVersion, appDir, dataDir, stateFile })
        : await waitForPanelHealth({
          stateFile,
          expectedVersion: nextVersion,
          timeoutMs: options.healthTimeoutMs,
          intervalMs: options.healthIntervalMs,
        });
      if (!healthy) throw new Error('پنل پس از به‌روزرسانی در زمان مقرر پاسخ سالم نداد.');
    } catch (err) {
      log(`به‌روزرسانی ناموفق بود: ${err && err.message ? err.message : err}`);
      log('در حال بازگردانی نسخهٔ قبلی...');
      try {
        restoreAppBackup(backupDir, appDir);
        if (stateBackup && fs.existsSync(stateBackup)) {
          fs.copyFileSync(stateBackup, stateFile);
          if (stateStat && typeof process.getuid === 'function' && process.getuid() === 0) {
            try { fs.chownSync(stateFile, stateStat.uid, stateStat.gid); } catch { /* ignore */ }
          }
          try { fs.chmodSync(stateFile, 0o600); } catch { /* ignore */ }
        }
        if (typeof options.restartService === 'function') {
          await options.restartService({ service, rollback: true });
        } else {
          restartServiceDefault({ service });
        }
        log('نسخهٔ قبلی برنامه و وضعیت بازگردانی شد.');
      } catch (rollbackErr) {
        log(`بازگردانی خودکار ناموفق بود: ${rollbackErr && rollbackErr.message ? rollbackErr.message : rollbackErr}`);
        log(`پشتیبان کامل در ${backupDir} موجود است.`);
      }
      throw new Error(`به‌روزرسانی ProxyGate ناموفق بود: ${err && err.message ? err.message : err}`);
    }

    cleanupOldBackups(backupRoot, Number.isFinite(keepBackups) ? keepBackups : DEFAULT_BACKUP_KEEP);
    log(`✅ ProxyGate از ${currentVersion} به ${nextVersion} به‌روزرسانی شد.`);
    return { updated: true, fromVersion: currentVersion, toVersion: nextVersion, backupDir, release };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

module.exports = {
  DEFAULT_REPO,
  DEFAULT_BRANCH,
  DEFAULT_SERVICE,
  DEFAULT_APP_USER,
  DEFAULT_BACKUP_DIR,
  MANAGED_DIRS,
  MANAGED_FILES,
  REQUIRED_FILES,
  cleanVersion,
  parseVersion,
  compareVersions,
  releaseTag,
  resolveRelease,
  downloadArchive,
  extractArchive,
  validateReleaseRoot,
  copyManagedFiles,
  installGlobalBins,
  migrateState,
  panelHealthUrl,
  waitForPanelHealth,
  restoreAppBackup,
  cleanupOldBackups,
  updateProxyGate,
  defaultAppDir,
};
