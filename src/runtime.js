'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { Socks5Server } = require('./socks5');
const { buildTelemtConfig } = require('./mtproto');
const { activeProxyUsers } = require('./inbounds');
const { nowIso } = require('./util');

const NO_ACTIVE_USERS_MESSAGE = 'هیچ کاربر فعالی برای این اینباند وجود ندارد؛ برای اجرای موتور حداقل یک کاربر فعال بسازید.';
// Real Telemt performs a STUN quorum probe before binding its listener, which
// routinely takes 6-8 seconds on a VPS (and longer on slow networks). Keep
// enough headroom so a healthy engine is not killed mid-startup.
const DEFAULT_READY_TIMEOUT_MS = 30000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function probeTcp(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function readyHostFor(listenHost) {
  if (listenHost === '0.0.0.0') return '127.0.0.1';
  if (listenHost === '::' || listenHost === '0:0:0:0:0:0:0:0') return '::1';
  return listenHost;
}

function describeEngineError(err, inbound) {
  const code = err && err.code;
  if (code === 'EADDRINUSE') return `پورت ${inbound.port} در حال استفاده است و موتور نمی‌تواند روی آن گوش دهد.`;
  if (code === 'EACCES') return `دسترسی کافی برای گوش دادن روی پورت ${inbound.port} وجود ندارد (پورت‌های زیر ۱۰۲۴ نیاز به دسترسی ویژه دارند).`;
  if (code === 'EADDRNOTAVAIL') return `آدرس شنود ${inbound.listenHost} روی این سرور وجود ندارد.`;
  return (err && err.message) || 'راه‌اندازی موتور پروکسی ناموفق بود.';
}

class RuntimeManager {
  constructor({ config, logger = console, telemtCommand = null, telemtBin = null, readyTimeoutMs = DEFAULT_READY_TIMEOUT_MS, autoRestart = true, socksOptions = {}, onUsage = null }) {
    this.config = config;
    this.logger = logger;
    this.dataDir = config.dataDir;
    this.enginesDir = config.enginesDir || path.join(config.dataDir, 'engines');
    this.telemtCommand = telemtCommand || config.telemtCommand || null;
    this.telemtBin = telemtBin || config.telemtBin || 'telemt';
    const timeout = Number(readyTimeoutMs);
    this.readyTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_READY_TIMEOUT_MS;
    this.autoRestart = autoRestart;
    this.socksOptions = socksOptions;
    this.onUsage = typeof onUsage === 'function' ? onUsage : null;
    this.entries = new Map();
    this.shuttingDown = false;
  }

  _entryStatus(entry) {
    if (entry.server) {
      const status = entry.server.getStatus();
      return { ...status, logs: status.logs.slice(-40) };
    }
    return {
      status: entry.status,
      pid: entry.pid,
      startedAt: entry.startedAt,
      lastError: entry.lastError,
      logs: entry.logs.slice(-40),
      stats: null,
    };
  }

  getStatus(id) {
    const entry = this.entries.get(id);
    if (!entry) {
      return { status: 'stopped', pid: null, startedAt: null, lastError: '', logs: [], stats: null };
    }
    return this._entryStatus(entry);
  }

  listStatuses() {
    const out = {};
    for (const id of this.entries.keys()) out[id] = this.getStatus(id);
    return out;
  }

  /** Start (or restart) an inbound using the latest stored configuration. */
  async start(inbound) {
    const id = inbound.id;
    await this.stop(id);
    const entry = {
      id,
      protocol: inbound.protocol,
      inbound: JSON.parse(JSON.stringify(inbound)),
      status: 'starting',
      pid: null,
      startedAt: null,
      lastError: '',
      logs: [],
      server: null,
      child: null,
      configPath: null,
      stopping: false,
      restartTimer: null,
      restartAttempts: 0,
    };
    this.entries.set(id, entry);
    // Inbounds are containers: without at least one enabled proxy user there
    // is nothing to authenticate, so the engine stays down instead of failing.
    if (activeProxyUsers(inbound).length === 0) {
      entry.status = 'no_users';
      entry.lastError = NO_ACTIVE_USERS_MESSAGE;
      entry.logs.push(`${nowIso()} ${NO_ACTIVE_USERS_MESSAGE}`);
      return;
    }
    if (inbound.protocol === 'socks5') {
      return this._startSocks(entry);
    }
    return this._launchTelemt(entry);
  }

  async _startSocks(entry) {
    const server = new Socks5Server(entry.inbound, {
      ...this.socksOptions,
      onUsage: (userId, usedBytes) => {
        if (this.onUsage) this.onUsage(entry.id, userId, usedBytes);
      },
    });
    entry.server = server;
    try {
      await server.start();
      entry.status = 'running';
      entry.startedAt = server.startedAt;
      entry.lastError = '';
    } catch (err) {
      const message = describeEngineError(err, entry.inbound);
      entry.status = 'error';
      entry.lastError = message;
      server.lastError = message;
      server._log(`failed to start: ${message}`);
      throw new Error(message);
    }
  }

  _appendLog(entry, line) {
    const text = String(line ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim();
    if (!text) return;
    entry.logs.push(`${nowIso()} ${text.slice(0, 500)}`);
    if (entry.logs.length > 80) entry.logs.splice(0, entry.logs.length - 80);
  }

  _engineCommand() {
    if (this.telemtCommand && this.telemtCommand.length > 0) return this.telemtCommand.slice();
    return [this.telemtBin, 'run'];
  }

  async _launchTelemt(entry) {
    const inbound = entry.inbound;
    const id = inbound.id;
    const dir = path.join(this.enginesDir, 'mtproto', id);
    const configPath = path.join(dir, 'telemt.toml');
    entry.configPath = configPath;

    try {
      fs.mkdirSync(dir, { recursive: true });
      const toml = buildTelemtConfig(inbound);
      fs.writeFileSync(configPath, `${toml}\n`, { mode: 0o600 });
    } catch (err) {
      const message = `نوشتن فایل تنظیمات Telemt ناموفق بود: ${err.message}`;
      entry.status = 'error';
      entry.lastError = message;
      this._appendLog(entry, message);
      throw new Error(message);
    }

    if (!this.telemtCommand) {
      try {
        fs.accessSync(this.telemtBin, fs.constants.X_OK);
      } catch {
        const message = `موتور Telemt نصب نشده یا مسیر «${this.telemtBin}» پیدا نشد. نصب‌کننده را اجرا کنید یا PROXYGATE_TELEMT_BIN را تنظیم کنید.`;
        entry.status = 'error';
        entry.lastError = message;
        this._appendLog(entry, message);
        throw new Error(message);
      }
    }

    const host = inbound.listenHost || '0.0.0.0';
    const probeHost = readyHostFor(host);
    // A port that is already occupied can never be bound by Telemt. Detect it
    // before spawning; otherwise the readiness probe below would get a positive
    // TCP connect from the other listener and falsely report a healthy start.
    if (await probeTcp(probeHost, inbound.port, 250)) {
      const message = `پورت ${inbound.port} در حال استفاده است و موتور نمی‌تواند روی آن گوش دهد.`;
      entry.status = 'error';
      entry.lastError = message;
      this._appendLog(entry, message);
      throw new Error(message);
    }

    const cmd = this._engineCommand();
    const args = [...cmd.slice(1), configPath];
    let child;
    try {
      child = spawn(cmd[0], args, {
        cwd: dir,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, NO_COLOR: '1' },
      });
    } catch (err) {
      const message = `اجرای موتور Telemt ناموفق بود: ${err.message}`;
      entry.status = 'error';
      entry.lastError = message;
      this._appendLog(entry, message);
      throw new Error(message);
    }

    entry.child = child;
    entry.pid = child.pid || null;
    entry.status = 'starting';
    entry.stopping = false;
    entry.lastError = '';
    this._appendLog(entry, `starting Telemt on ${inbound.listenHost}:${inbound.port}`);

    let exited = false;
    let exitInfo = null;
    let spawnError = null;
    let resolveExit;
    const exitPromise = new Promise((resolve) => { resolveExit = resolve; });

    const wireLines = (stream, prefix) => {
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
      rl.on('line', (line) => {
        this._appendLog(entry, prefix ? `${prefix}${line}` : line);
      });
      rl.on('error', () => {});
    };
    if (child.stdout) wireLines(child.stdout, '');
    if (child.stderr) wireLines(child.stderr, '[stderr] ');

    child.once('error', (err) => {
      spawnError = err;
      this._appendLog(entry, `engine error: ${err.message}`);
      if (entry.child === child) {
        entry.child = null;
        entry.pid = null;
      }
      resolveExit();
    });

    child.once('exit', (code, signal) => {
      exited = true;
      exitInfo = { code, signal };
      this._appendLog(entry, `Telemt exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
      resolveExit();
      if (entry.child !== child) return;
      entry.child = null;
      entry.pid = null;
      if (entry.stopping) {
        entry.status = 'stopped';
        return;
      }
      if (entry.status === 'running') {
        entry.status = 'error';
        entry.lastError = `پروسه Telemt به‌طور غیرمنتظره متوقف شد (کد ${code ?? '?'}، سیگنال ${signal ?? '-'}).`;
        this._scheduleRestart(entry);
      }
    });

    const started = Date.now();
    while (Date.now() - started < this.readyTimeoutMs) {
      if (spawnError || exited) break;
      if (await probeTcp(probeHost, inbound.port, 250)) {
        // Give Telemt a brief moment to report an immediate bind/runtime error.
        await sleep(140);
        if (!exited && !spawnError && entry.child === child) {
          entry.status = 'running';
          entry.startedAt = nowIso();
          entry.restartAttempts = 0;
          entry.lastError = '';
          this._appendLog(entry, `Telemt is listening on ${inbound.listenHost}:${inbound.port}`);
          return;
        }
        break;
      }
      if (!exited && !spawnError) {
        // Wake early when the child exits instead of waiting out the polling interval.
        await Promise.race([sleep(110), exitPromise]);
      }
    }

    let message;
    if (spawnError) {
      if (spawnError.code === 'ENOENT') message = `موتور Telemt پیدا نشد («${cmd[0]}»). نصب‌کننده را اجرا کنید.`;
      else if (spawnError.code === 'EACCES') message = `اجازه اجرای موتور Telemt وجود ندارد («${cmd[0]}»).`;
      else message = `اجرای موتور Telemt ناموفق بود: ${spawnError.message}`;
    } else if (exited) {
      const tail = entry.logs.slice(-3).map((line) => line.replace(/^\S+\s+/, '')).join(' | ');
      message = `موتور Telemt هنگام راه‌اندازی خارج شد (کد ${exitInfo ? exitInfo.code : '?'}). ${tail}`;
    } else {
      message = `موتور Telemt در ${Math.round(this.readyTimeoutMs / 1000)} ثانیه روی پورت ${inbound.port} آماده نشد.`;
    }
    entry.status = 'error';
    entry.lastError = message.slice(0, 700);
    this._appendLog(entry, message);
    if (entry.child === child && !exited) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    entry.child = null;
    entry.pid = null;
    throw new Error(entry.lastError);
  }

  _scheduleRestart(entry) {
    if (!this.autoRestart || this.shuttingDown) return;
    if (entry.restartTimer) return;
    if (entry.restartAttempts >= 5) return;
    entry.restartTimer = setTimeout(async () => {
      entry.restartTimer = null;
      if (this.shuttingDown || this.entries.get(entry.id) !== entry) return;
      if (!entry.inbound.enabled) return;
      if (activeProxyUsers(entry.inbound).length === 0) return;
      entry.restartAttempts += 1;
      this._appendLog(entry, `auto-restart attempt ${entry.restartAttempts}`);
      try {
        // Reset transient state but keep the same entry so logs survive.
        entry.stopping = false;
        await this._launchTelemt(entry);
      } catch {
        if (entry.status === 'error') this._scheduleRestart(entry);
      }
    }, 5000);
    if (typeof entry.restartTimer.unref === 'function') entry.restartTimer.unref();
  }

  async stop(id) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.stopping = true;
    if (entry.restartTimer) {
      clearTimeout(entry.restartTimer);
      entry.restartTimer = null;
    }
    if (entry.server) {
      await entry.server.stop();
      entry.status = 'stopped';
      return;
    }
    const child = entry.child;
    entry.child = null;
    entry.pid = null;
    entry.status = 'stopped';
    if (child && child.exitCode === null) {
      await new Promise((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(killTimer);
          clearTimeout(giveUpTimer);
          resolve();
        };
        child.once('exit', finish);
        child.once('error', finish);
        const killTimer = setTimeout(() => {
          if (!finished) {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 4000);
        if (typeof killTimer.unref === 'function') killTimer.unref();
        const giveUpTimer = setTimeout(finish, 4500);
        if (typeof giveUpTimer.unref === 'function') giveUpTimer.unref();
        try {
          child.kill('SIGTERM');
        } catch {
          finish();
        }
      });
    }
  }

  async apply(inbound) {
    if (inbound.enabled) {
      await this.start(inbound);
    } else {
      await this.stop(inbound.id);
    }
  }

  async stopAll() {
    const ids = Array.from(this.entries.keys());
    await Promise.all(ids.map((id) => this.stop(id).catch((err) => this.logger.error(`failed to stop ${id}: ${err.message}`))));
  }

  async shutdown() {
    this.shuttingDown = true;
    await this.stopAll();
  }
}

module.exports = { RuntimeManager, probeTcp, readyHostFor, describeEngineError, NO_ACTIVE_USERS_MESSAGE, DEFAULT_READY_TIMEOUT_MS };
