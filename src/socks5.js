'use strict';

const net = require('node:net');
const { safeEqual, normalizeIp, nowIso } = require('./util');
const { proxyUserBlockReason } = require('./inbounds');

const SOCKS_VERSION = 5;
const METHOD_NO_AUTH = 0x00;
const METHOD_USER_PASS = 0x02;
const METHOD_NO_ACCEPTABLE = 0xff;
const CMD_CONNECT = 0x01;
const ATYP_IPV4 = 0x01;
const ATYP_DOMAIN = 0x03;
const ATYP_IPV6 = 0x04;

const REPLY = {
  SUCCESS: 0x00,
  GENERAL_FAILURE: 0x01,
  NOT_ALLOWED: 0x02,
  NETWORK_UNREACHABLE: 0x03,
  HOST_UNREACHABLE: 0x04,
  CONNECTION_REFUSED: 0x05,
  TTL_EXPIRED: 0x06,
  COMMAND_NOT_SUPPORTED: 0x07,
  ADDRESS_TYPE_NOT_SUPPORTED: 0x08,
};

class SocksError extends Error {
  constructor(message, socksCode = REPLY.GENERAL_FAILURE) {
    super(message);
    this.name = 'SocksError';
    this.socksCode = socksCode;
  }
}

/** Pull exactly n bytes from a paused net.Socket, leaving any extra bytes buffered. */
function readExact(socket, n, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (n === 0) {
      resolve(Buffer.alloc(0));
      return;
    }
    const chunks = [];
    let got = 0;
    let settled = false;
    let timer = null;
    const cleanup = () => {
      socket.removeListener('readable', onReadable);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      socket.removeListener('end', onEnd);
      if (timer) clearTimeout(timer);
    };
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(value);
    };
    const tryRead = () => {
      try {
        while (got < n) {
          const chunk = socket.read(n - got);
          if (chunk === null) break;
          chunks.push(chunk);
          got += chunk.length;
        }
      } catch (err) {
        finish(err);
        return;
      }
      if (got >= n) finish(null, Buffer.concat(chunks, n));
    };
    const onReadable = () => tryRead();
    const onError = (err) => finish(err);
    const onClose = () => finish(new SocksError('اتصال پیش از پایان دست‌دهی بسته شد.', REPLY.GENERAL_FAILURE));
    const onEnd = () => finish(new SocksError('اتصال پیش از پایان دست‌دهی تمام شد.', REPLY.GENERAL_FAILURE));
    if (timeoutMs > 0) {
      timer = setTimeout(() => finish(new SocksError('مهلت دست‌دهی پروکسی تمام شد.', REPLY.TTL_EXPIRED)), timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    socket.on('readable', onReadable);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once('end', onEnd);
    tryRead();
  });
}

function ipv4ToBuffer(ip) {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    throw new SocksError('آدرس IPv4 معتبر نیست.', REPLY.GENERAL_FAILURE);
  }
  return Buffer.from(parts);
}

function bufferToIpv4(buf) {
  return `${buf[0]}.${buf[1]}.${buf[2]}.${buf[3]}`;
}

function ipv6ToBuffer(ip) {
  let input = ip;
  // Convert an embedded dotted-quad tail (e.g. ::ffff:127.0.0.1) to two hex groups.
  const v4Match = /(\d+\.\d+\.\d+\.\d+)$/.exec(input);
  if (v4Match) {
    const v4 = ipv4ToBuffer(v4Match[1]);
    input = `${input.slice(0, -v4Match[1].length)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = input.split('::');
  if (halves.length > 2) throw new SocksError('آدرس IPv6 معتبر نیست.', REPLY.GENERAL_FAILURE);
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) throw new SocksError('آدرس IPv6 معتبر نیست.', REPLY.GENERAL_FAILURE);
  if (halves.length === 2 && missing < 0) throw new SocksError('آدرس IPv6 معتبر نیست.', REPLY.GENERAL_FAILURE);
  const groups = [...left, ...new Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8) throw new SocksError('آدرس IPv6 معتبر نیست.', REPLY.GENERAL_FAILURE);
  const out = Buffer.alloc(16);
  groups.forEach((group, index) => {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) throw new SocksError('آدرس IPv6 معتبر نیست.', REPLY.GENERAL_FAILURE);
    out.writeUInt16BE(Number.parseInt(group, 16), index * 2);
  });
  return out;
}

function bufferToIpv6(buf) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push(buf.readUInt16BE(i).toString(16));
  return groups.join(':');
}

/** Encode ATYP + destination address + port for a SOCKS5 request. */
function encodeAddress(host, port) {
  const bare = String(host).startsWith('[') && String(host).endsWith(']') ? String(host).slice(1, -1) : String(host);
  let addr;
  const family = net.isIP(bare);
  if (family === 4) {
    addr = Buffer.concat([Buffer.from([ATYP_IPV4]), ipv4ToBuffer(bare)]);
  } else if (family === 6) {
    addr = Buffer.concat([Buffer.from([ATYP_IPV6]), ipv6ToBuffer(bare)]);
  } else {
    const domain = Buffer.from(bare, 'utf8');
    if (domain.length === 0 || domain.length > 255) throw new SocksError('طول دامنه مقصد معتبر نیست.', REPLY.GENERAL_FAILURE);
    addr = Buffer.concat([Buffer.from([ATYP_DOMAIN, domain.length]), domain]);
  }
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port, 0);
  return Buffer.concat([addr, portBuf]);
}

function buildReply(code, host = '0.0.0.0', port = 0) {
  return Buffer.concat([Buffer.from([SOCKS_VERSION, code, 0x00]), encodeAddress(normalizeIp(host) || '0.0.0.0', port || 0)]);
}

async function readAddress(socket, atyp, timeoutMs = 15000) {
  if (atyp === ATYP_IPV4) return bufferToIpv4(await readExact(socket, 4, timeoutMs));
  if (atyp === ATYP_IPV6) return bufferToIpv6(await readExact(socket, 16, timeoutMs));
  if (atyp === ATYP_DOMAIN) {
    const len = (await readExact(socket, 1, timeoutMs))[0];
    if (len === 0) throw new SocksError('دامنه مقصد خالی است.', REPLY.GENERAL_FAILURE);
    return (await readExact(socket, len, timeoutMs)).toString('utf8');
  }
  throw new SocksError('نوع آدرس پشتیبانی نمی‌شود.', REPLY.ADDRESS_TYPE_NOT_SUPPORTED);
}

function mapConnectError(err) {
  if (err instanceof SocksError) return err;
  const code = err && err.code;
  let reply = REPLY.GENERAL_FAILURE;
  if (code === 'ECONNREFUSED') reply = REPLY.CONNECTION_REFUSED;
  else if (code === 'ENETUNREACH') reply = REPLY.NETWORK_UNREACHABLE;
  else if (code === 'EHOSTUNREACH' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') reply = REPLY.HOST_UNREACHABLE;
  else if (code === 'ETIMEDOUT') reply = REPLY.TTL_EXPIRED;
  return new SocksError((err && err.message) || 'خطای ناشناخته', reply);
}

/** Open a plain TCP connection and resolve once connected. */
function tcpConnect(host, port, { timeoutMs = 10000, localAddress = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, localAddress });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const err = new Error('connect timeout');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    // Keep this listener attached after resolution: it prevents unhandled
    // 'error' events during the short gap before the relay handlers are added.
    socket.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(socket);
    });
  });
}

async function dialViaSocks5(upstream, targetHost, targetPort, timeoutMs = 10000) {
  const socket = await tcpConnect(upstream.host, upstream.port, { timeoutMs });
  try {
    const hasAuth = Boolean(upstream.username);
    const methods = hasAuth ? [METHOD_NO_AUTH, METHOD_USER_PASS] : [METHOD_NO_AUTH];
    socket.write(Buffer.from([SOCKS_VERSION, methods.length, ...methods]));
    const greeting = await readExact(socket, 2, timeoutMs);
    if (greeting[0] !== SOCKS_VERSION) throw new SocksError('پاسخ اوتباند SOCKS5 معتبر نیست.');
    if (greeting[1] === METHOD_USER_PASS) {
      if (!hasAuth) throw new SocksError('اوتباند SOCKS5 رمز عبور می‌خواهد.', REPLY.NOT_ALLOWED);
      const user = Buffer.from(String(upstream.username), 'utf8');
      const pass = Buffer.from(String(upstream.password || ''), 'utf8');
      if (user.length > 255 || pass.length > 255) throw new SocksError('اطلاعات ورود اوتباند طولانی است.');
      socket.write(Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([pass.length]), pass]));
      const authReply = await readExact(socket, 2, timeoutMs);
      if (authReply[1] !== 0x00) throw new SocksError('احراز هویت اوتباند SOCKS5 ناموفق بود.', REPLY.NOT_ALLOWED);
    } else if (greeting[1] !== METHOD_NO_AUTH) {
      throw new SocksError('اوتباند SOCKS5 روش احراز هویت قابل قبولی پیشنهاد نداد.', REPLY.NOT_ALLOWED);
    }
    socket.write(Buffer.concat([Buffer.from([SOCKS_VERSION, CMD_CONNECT, 0x00]), encodeAddress(targetHost, targetPort)]));
    const head = await readExact(socket, 4, timeoutMs);
    if (head[0] !== SOCKS_VERSION) throw new SocksError('پاسخ CONNECT اوتباند معتبر نیست.');
    if (head[1] !== REPLY.SUCCESS) {
      const code = head[1] >= 1 && head[1] <= 8 ? head[1] : REPLY.GENERAL_FAILURE;
      throw new SocksError(`اوتباند اتصال را رد کرد (کد ${code}).`, code);
    }
    await readAddress(socket, head[3], timeoutMs);
    await readExact(socket, 2, timeoutMs);
    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

function readHttpHead(socket, maxBytes = 16384, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let settled = false;
    let timer = null;
    const cleanup = () => {
      socket.removeListener('readable', onReadable);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      if (timer) clearTimeout(timer);
    };
    const finish = (err, head) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(head);
    };
    const onReadable = () => {
      try {
        let chunk;
        while ((chunk = socket.read()) !== null) {
          buffer = Buffer.concat([buffer, chunk]);
          const idx = buffer.indexOf('\r\n\r\n');
          if (idx !== -1) {
            const rest = buffer.subarray(idx + 4);
            if (rest.length > 0) socket.unshift(rest);
            finish(null, buffer.subarray(0, idx).toString('latin1'));
            return;
          }
          if (buffer.length > maxBytes) {
            finish(new SocksError('پاسخ اوتباند HTTP بیش از حد بزرگ بود.'));
            return;
          }
        }
      } catch (err) {
        finish(err);
      }
    };
    const onError = (err) => finish(err);
    const onClose = () => finish(new SocksError('اوتباند HTTP اتصال را بست.'));
    if (timeoutMs > 0) {
      timer = setTimeout(() => finish(new SocksError('مهلت پاسخ اوتباند HTTP تمام شد.', REPLY.TTL_EXPIRED)), timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    socket.on('readable', onReadable);
    socket.once('error', onError);
    socket.once('close', onClose);
    onReadable();
  });
}

async function dialViaHttp(upstream, targetHost, targetPort, timeoutMs = 10000) {
  const socket = await tcpConnect(upstream.host, upstream.port, { timeoutMs });
  try {
    const authorityHost = net.isIPv6(targetHost) ? `[${targetHost}]` : targetHost;
    const authority = `${authorityHost}:${targetPort}`;
    let request = `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Connection: Keep-Alive\r\n`;
    if (upstream.username) {
      const token = Buffer.from(`${upstream.username}:${upstream.password || ''}`, 'utf8').toString('base64');
      request += `Proxy-Authorization: Basic ${token}\r\n`;
    }
    request += '\r\n';
    socket.write(request);
    const head = await readHttpHead(socket, 16384, timeoutMs);
    const statusLine = head.split('\r\n')[0] || '';
    const match = /^HTTP\/1\.[01]\s+(\d{3})\b/.exec(statusLine);
    if (!match) throw new SocksError('پاسخ اوتباند HTTP معتبر نیست.');
    const status = Number.parseInt(match[1], 10);
    if (status < 200 || status >= 300) {
      const code = status === 407 || status === 403 ? REPLY.NOT_ALLOWED : REPLY.GENERAL_FAILURE;
      throw new SocksError(`اوتباند HTTP CONNECT را رد کرد (HTTP ${status}).`, code);
    }
    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

class Socks5Server {
  /**
   * @param {object} inbound normalized inbound container (socks5 protocol)
   * @param {object} [options]
   */
  constructor(inbound, options = {}) {
    this.inbound = inbound;
    this.id = inbound.id;
    this.host = inbound.listenHost || '0.0.0.0';
    this.port = Number(inbound.port);
    // An inbound is a container: every enabled proxy user can authenticate
    // with its own username/password. There is no unauthenticated mode.
    this.users = new Map();
    const rawUsers = Array.isArray(options.users) ? options.users : (Array.isArray(inbound.users) ? inbound.users : []);
    for (const user of rawUsers) {
      if (!user || user.enabled === false) continue;
      const username = String(user.username || '');
      const password = String(user.password || '');
      if (!username || !password) continue;
      const quota = Number(user.dataLimitBytes);
      const dataLimitBytes = Number.isInteger(quota) && quota > 0 ? quota : 0;
      const used = Number(user.usedBytes);
      const usedBytes = Number.isInteger(used) && used > 0 ? used : 0;
      const maxRaw = Number(user.maxUsers);
      const maxUsers = Number.isInteger(maxRaw) && maxRaw > 0 ? maxRaw : 0;
      const expiresAt = typeof user.expiresAt === 'string' && user.expiresAt ? user.expiresAt : null;
      const expiresParsed = expiresAt ? Date.parse(expiresAt) : NaN;
      this.users.set(username, {
        id: String(user.id || ''),
        name: String(user.name || ''),
        username,
        password,
        dataLimitBytes,
        usedBytes,
        expiresAt,
        expiresAtMs: Number.isFinite(expiresParsed) ? expiresParsed : null,
        maxUsers,
        activeIps: new Map(),
        connections: new Set(),
        reportTimer: null,
        reportedBytes: usedBytes,
        blockedLogged: '',
      });
    }
    this.mode = inbound.mode || 'direct';
    this.upstream = inbound.upstream || null;
    this.handshakeTimeoutMs = options.handshakeTimeoutMs || 15000;
    this.connectTimeoutMs = options.connectTimeoutMs || 10000;
    this.onUsage = typeof options.onUsage === 'function' ? options.onUsage : null;
    const reportInterval = Number(options.usageReportIntervalMs);
    this.usageReportIntervalMs = Number.isFinite(reportInterval) && reportInterval > 0 ? reportInterval : 1000;
    const sweepInterval = Number(options.sweepIntervalMs);
    this.sweepIntervalMs = Number.isFinite(sweepInterval) && sweepInterval > 0 ? sweepInterval : 1000;
    this.logs = [];
    this.lastError = '';
    this.startedAt = null;
    this.status = 'stopped';
    this._server = null;
    this._sockets = new Set();
    this._sweepTimer = null;
    this._stopped = false;
    this.stats = {
      totalConnections: 0,
      activeConnections: 0,
      successfulConnections: 0,
      authFailures: 0,
      errors: 0,
      bytesUp: 0,
      bytesDown: 0,
    };
  }

  _log(message) {
    this.logs.push(`${nowIso()} ${String(message).slice(0, 400)}`);
    if (this.logs.length > 40) this.logs.splice(0, this.logs.length - 40);
  }

  start() {
    if (this._server) return Promise.resolve();
    this._stopped = false;
    return new Promise((resolve, reject) => {
      const server = net.createServer({ pauseOnConnect: true }, (client) => {
        this._handleConnection(client).catch((err) => {
          // Client-level failures (bad credentials, unreachable targets, ...)
          // are operational noise, not engine errors: keep lastError for
          // listener/server problems so the panel card does not flag a healthy
          // inbound after a single failed login attempt.
          this.stats.errors += 1;
          this._log(`connection error: ${err.message}`);
          client.destroy();
        });
      });
      this._server = server;
      const onError = (err) => {
        server.removeListener('listening', onListening);
        this._server = null;
        this.status = 'error';
        this.lastError = err.message;
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        server.on('error', (err) => {
          this.lastError = err.message;
          this._log(`server error: ${err.message}`);
        });
        this.status = 'running';
        this.startedAt = nowIso();
        if (!this._sweepTimer) {
          this._sweepTimer = setInterval(() => this._sweepLimits(), this.sweepIntervalMs);
          if (typeof this._sweepTimer.unref === 'function') this._sweepTimer.unref();
        }
        this._log(`SOCKS5 listening on ${this.host}:${this.port} (${this.mode}${this.mode === 'tunnel' && this.upstream ? ` via ${this.upstream.type}://${this.upstream.host}:${this.upstream.port}` : ''}, ${this.users.size} user(s))`);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen({ host: this.host, port: this.port });
    });
  }

  async stop() {
    const server = this._server;
    this._server = null;
    if (this._sweepTimer) {
      clearInterval(this._sweepTimer);
      this._sweepTimer = null;
    }
    // Flush final cumulative usage counters before closing connections and
    // suppress any further reporting once the server is stopped.
    if (!this._stopped) {
      for (const record of this.users.values()) this._flushUsage(record);
      this._stopped = true;
    }
    for (const user of this.users.values()) {
      for (const conn of Array.from(user.connections)) {
        try {
          conn.remote?.destroy();
        } catch {
          // ignore
        }
        try {
          conn.client?.destroy();
        } catch {
          // ignore
        }
      }
    }
    for (const socket of this._sockets) {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
    this._sockets.clear();
    if (this.status === 'running') this.status = 'stopped';
    if (!server) return;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 500);
      try {
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
      } catch {
        clearTimeout(timer);
        resolve();
      }
      // Rejected/failed handshakes keep their client socket open (paused and
      // half-closed) until the peer goes away. Close every remaining accepted
      // connection so server.close() completes promptly on all platforms.
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
  }

  // ------------------------------------------------------- limits & usage

  _reportUsage(record) {
    if (!this.onUsage) return;
    if (record.reportedBytes === record.usedBytes) return;
    record.reportedBytes = record.usedBytes;
    try {
      this.onUsage(record.id, record.usedBytes);
    } catch {
      // Usage persistence must never break proxying.
    }
  }

  _scheduleUsageReport(record) {
    if (!this.onUsage || record.reportTimer || this._stopped) return;
    record.reportTimer = setTimeout(() => {
      record.reportTimer = null;
      if (this._stopped) return;
      this._reportUsage(record);
    }, this.usageReportIntervalMs);
    if (typeof record.reportTimer.unref === 'function') record.reportTimer.unref();
  }

  _flushUsage(record) {
    if (record.reportTimer) {
      clearTimeout(record.reportTimer);
      record.reportTimer = null;
    }
    this._reportUsage(record);
  }

  /** Reserves a concurrent unique-IP slot for the user; returns the connection entry or null. */
  _acquireSlot(record, ip, client) {
    const existing = record.activeIps.get(ip) || 0;
    if (existing === 0 && record.maxUsers > 0 && record.activeIps.size >= record.maxUsers) {
      return null;
    }
    const conn = { client, remote: null, ip, release: null };
    record.activeIps.set(ip, existing + 1);
    record.connections.add(conn);
    conn.release = () => {
      if (!record.connections.delete(conn)) return;
      const count = (record.activeIps.get(ip) || 1) - 1;
      if (count <= 0) record.activeIps.delete(ip);
      else record.activeIps.set(ip, count);
    };
    client.once('close', conn.release);
    return conn;
  }

  _disconnectUser(record, reason) {
    if (!record) return;
    const key = reason || 'blocked';
    if (record.blockedLogged !== key) {
      record.blockedLogged = key;
      this._log(`user "${record.username}" blocked (${key === 'quota' ? 'traffic quota exhausted' : 'expired'}) and disconnected`);
    }
    for (const conn of Array.from(record.connections)) {
      try {
        conn.remote?.destroy();
      } catch {
        // ignore
      }
      try {
        conn.client?.destroy();
      } catch {
        // ignore
      }
    }
    this._flushUsage(record);
  }

  _sweepLimits() {
    if (this._stopped) return;
    const now = Date.now();
    for (const record of this.users.values()) {
      if (record.connections.size === 0) continue;
      const reason = proxyUserBlockReason(record, now);
      if (reason) this._disconnectUser(record, reason);
    }
  }

  getStatus() {
    return {
      status: this.status,
      pid: this.status === 'running' ? process.pid : null,
      startedAt: this.startedAt,
      lastError: this.lastError,
      logs: this.logs.slice(-40),
      stats: { ...this.stats },
    };
  }

  async _authenticate(client) {
    const greeting = await readExact(client, 2, this.handshakeTimeoutMs);
    if (greeting[0] !== SOCKS_VERSION) throw new SocksError('نسخه SOCKS پشتیبانی نمی‌شود.');
    const methods = await readExact(client, greeting[1], this.handshakeTimeoutMs);
    if (!methods.includes(METHOD_USER_PASS)) {
      client.end(Buffer.from([SOCKS_VERSION, METHOD_NO_ACCEPTABLE]));
      this.stats.authFailures += 1;
      throw new SocksError('کلاینت روش نام کاربری/رمز را پیشنهاد نداد.', REPLY.NOT_ALLOWED);
    }
    client.write(Buffer.from([SOCKS_VERSION, METHOD_USER_PASS]));
    const authHead = await readExact(client, 2, this.handshakeTimeoutMs);
    if (authHead[0] !== 0x01) throw new SocksError('نسخه احراز هویت SOCKS پشتیبانی نمی‌شود.', REPLY.NOT_ALLOWED);
    const username = (await readExact(client, authHead[1], this.handshakeTimeoutMs)).toString('utf8');
    const password = (await readExact(client, (await readExact(client, 1, this.handshakeTimeoutMs))[0], this.handshakeTimeoutMs)).toString('utf8');
    const record = this.users.get(username);
    // Compare the password even for unknown usernames so both cases take a similar path.
    const ok = Boolean(record) && safeEqual(password, record ? record.password : '') && safeEqual(username, record ? record.username : '');
    if (!ok) {
      client.end(Buffer.from([0x01, 0x01]));
      this.stats.authFailures += 1;
      throw new SocksError('نام کاربری یا رمز SOCKS5 نادرست است.', REPLY.NOT_ALLOWED);
    }
    const blockReason = proxyUserBlockReason(record);
    if (blockReason) {
      client.end(Buffer.from([0x01, 0x01]));
      this.stats.authFailures += 1;
      if (record.blockedLogged !== blockReason) {
        record.blockedLogged = blockReason;
        this._log(`user "${record.username}" rejected (${blockReason === 'quota' ? 'traffic quota exhausted' : 'expired'})`);
      }
      throw new SocksError(
        blockReason === 'expired' ? 'اعتبار کاربر منقضی شده است.' : 'حجم مصرفی کاربر تمام شده است.',
        REPLY.NOT_ALLOWED,
      );
    }
    const ip = normalizeIp(client.remoteAddress) || String(client.remoteAddress || 'unknown');
    const conn = this._acquireSlot(record, ip, client);
    if (!conn) {
      client.end(Buffer.from([0x01, 0x01]));
      this.stats.authFailures += 1;
      throw new SocksError('حداکثر تعداد کاربر همزمان این پروکسی پر شده است.', REPLY.NOT_ALLOWED);
    }
    record.blockedLogged = '';
    client.write(Buffer.from([0x01, 0x00]));
    return { record, conn };
  }

  async _handleConnection(client) {
    this.stats.totalConnections += 1;
    client.on('error', () => {});
    let remote = null;
    let replied = false;
    let conn = null;
    try {
      const auth = await this._authenticate(client);
      conn = auth.conn;
      const record = auth.record;

      const head = await readExact(client, 4, this.handshakeTimeoutMs);
      if (head[0] !== SOCKS_VERSION) throw new SocksError('درخواست SOCKS5 معتبر نیست.');
      if (head[1] !== CMD_CONNECT) {
        throw new SocksError('فقط دستور CONNECT پشتیبانی می‌شود (UDP و BIND پشتیبانی نمی‌شوند).', REPLY.COMMAND_NOT_SUPPORTED);
      }
      const targetHost = await readAddress(client, head[3], this.handshakeTimeoutMs);
      const targetPort = (await readExact(client, 2, this.handshakeTimeoutMs)).readUInt16BE(0);
      if (!targetPort) throw new SocksError('پورت مقصد نامعتبر است.', REPLY.GENERAL_FAILURE);

      if (this.mode === 'tunnel') {
        if (!this.upstream) throw new SocksError('اوتباند برای حالت تانل تنظیم نشده است.');
        if (this.upstream.type === 'http') remote = await dialViaHttp(this.upstream, targetHost, targetPort, this.connectTimeoutMs);
        else remote = await dialViaSocks5(this.upstream, targetHost, targetPort, this.connectTimeoutMs);
      } else {
        remote = await tcpConnect(targetHost, targetPort, { timeoutMs: this.connectTimeoutMs });
      }
      remote.on('error', () => {});

      if (client.destroyed) {
        remote.destroy();
        return;
      }
      if (conn) conn.remote = remote;

      const boundHost = normalizeIp(remote.localAddress) || '0.0.0.0';
      const boundPort = remote.localPort || 0;
      client.write(buildReply(REPLY.SUCCESS, boundHost, boundPort));
      replied = true;
      this.stats.successfulConnections += 1;
      this.stats.activeConnections += 1;
      this._sockets.add(client);
      this._sockets.add(remote);

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.stats.activeConnections = Math.max(0, this.stats.activeConnections - 1);
        this._sockets.delete(client);
        this._sockets.delete(remote);
        if (conn) conn.release();
      };
      const countTraffic = (chunk, direction) => {
        if (this._stopped) return;
        const n = chunk.length;
        this.stats[direction] += n;
        record.usedBytes += n;
        this._scheduleUsageReport(record);
        if (record.dataLimitBytes > 0 && record.usedBytes >= record.dataLimitBytes) {
          this._disconnectUser(record, 'quota');
        } else if (record.expiresAtMs !== null && Date.now() >= record.expiresAtMs) {
          this._disconnectUser(record, 'expired');
        }
      };
      client.on('data', (chunk) => countTraffic(chunk, 'bytesUp'));
      remote.on('data', (chunk) => countTraffic(chunk, 'bytesDown'));
      client.once('close', () => { release(); remote.destroy(); });
      remote.once('close', () => { release(); client.destroy(); });
      client.on('error', () => { release(); remote.destroy(); client.destroy(); });
      remote.on('error', () => { release(); client.destroy(); remote.destroy(); });
      client.pipe(remote);
      remote.pipe(client);
    } catch (err) {
      const mapped = mapConnectError(err);
      this.stats.errors += 1;
      if (!replied) {
        this._log(`connection error: ${mapped.message}`);
        if (remote) remote.destroy();
        if (!client.destroyed && !client.writableEnded) {
          try {
            client.end(buildReply(mapped.socksCode, '0.0.0.0', 0));
          } catch {
            client.destroy();
          }
        }
        if (!client.destroyed) {
          // The socket was accepted in paused mode: resume it so the peer's
          // FIN is consumed and the rejected connection closes instead of
          // lingering half-open, and reap it if the peer never goes away.
          client.resume();
          const linger = setTimeout(() => client.destroy(), 2000);
          if (typeof linger.unref === 'function') linger.unref();
          client.once('close', () => clearTimeout(linger));
        }
      } else {
        if (remote) remote.destroy();
        client.destroy();
      }
    }
  }
}

module.exports = {
  Socks5Server,
  SocksError,
  encodeAddress,
  buildReply,
  REPLY,
  readExact,
};
