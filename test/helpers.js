'use strict';

const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { once } = require('node:events');
const { loadConfig } = require('../src/config');
const { Store, createInitialState } = require('../src/state');
const { hashPassword } = require('../src/auth');
const { Application } = require('../src/app');

const FAKE_TELEMT = path.join(__dirname, 'fixtures', 'fake-telemt.js');

const silentLogger = {
  log() {},
  error() {},
  warn() {},
  info() {},
};

function makeTempDir(prefix = 'pg-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Pick a currently free TCP port on loopback (best-effort, sufficient for tests). */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function initTestState(dataDir, overrides = {}) {
  const {
    password = 'TestPassword123!',
    basePath = '/pg-testpanel',
    panelPort = 8080,
    publicIp = '203.0.113.10',
    domain = '',
    sslEnabled = false,
    sslApplied = false,
    internalPanelPort,
    inbounds = [],
    users = [],
  } = overrides;
  const config = loadConfig({ PROXYGATE_DATA_DIR: dataDir, PROXYGATE_PORT: String(panelPort) });
  const store = new Store(config.dataDir, config.stateFile);
  const state = createInitialState({
    passwordHash: hashPassword(password),
    basePath,
    panelPort,
    ...(internalPanelPort !== undefined ? { internalPanelPort } : {}),
    publicIp,
    domain,
    sslEnabled,
  });
  state.inbounds = inbounds;
  state.users = users;
  store.setState(state);
  if (sslApplied && sslEnabled && domain) state.settings.sslApplied = true;
  store.save();
  return { config, store, state };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A Telegram Bot API mock that records calls and returns empty update batches. */
function makeTelegramMock(overrides = {}) {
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
    const call = { method, url: String(url), payload, options };
    calls.push(call);
    if (typeof overrides.onCall === 'function') {
      const custom = await overrides.onCall(call);
      if (custom !== undefined) return custom;
    }
    if (overrides[method]) return overrides[method](call);
    if (method === 'getUpdates') return jsonResponse({ ok: true, result: [] });
    if (method === 'getMe') return jsonResponse({ ok: true, result: { id: 1, is_bot: true, username: 'pg_test_bot' } });
    if (method === 'sendMessage') return jsonResponse({ ok: true, result: { message_id: 100 } });
    if (method === 'sendDocument') return jsonResponse({ ok: true, result: { message_id: 101 } });
    if (method === 'deleteMessage') return jsonResponse({ ok: true, result: true });
    return jsonResponse({ ok: true, result: true });
  };
  return { fetchImpl, calls };
}

async function startTestApp(options = {}) {
  const dataDir = options.dataDir || makeTempDir();
  const needsInit = !fs.existsSync(path.join(dataDir, 'state.json'));
  if (needsInit) initTestState(dataDir, options.init || {});
  const env = {
    PROXYGATE_DATA_DIR: dataDir,
    PROXYGATE_HOST: '127.0.0.1',
    PROXYGATE_PORT: '0',
    PROXYGATE_TELEGRAM_API: 'http://telegram.invalid',
    ...(options.env || {}),
  };
  const config = loadConfig(env);
  const sslRunner = options.sslRunner || (async () => ({ ok: true, output: 'stub' }));
  let appRef = null;
  const portOverride = options.portOverride !== undefined ? options.portOverride : 0;
  const app = new Application({
    config,
    portOverride,
    autoRestart: false,
    logger: silentLogger,
    sslRunner,
    // Tests never touch real DNS/TLS; the DNS stub follows the state's publicIp
    // so access updates with any test IP still pass the DNS check.
    dnsLookup: async (hostname, expectedIp) => {
      const stateIp = appRef && appRef.state ? String(appRef.state.settings.publicIp || '') : '';
      const ip = expectedIp || stateIp;
      const family = ip ? net.isIP(ip) : 0;
      return ip && family ? [{ address: ip, family }] : [{ address: '203.0.113.10', family: 4 }];
    },
    certProbe: async () => ({ ok: true, subject: 'stub', issuer: 'stub' }),
    httpsProbe: async () => ({ ok: true, status: 200 }),
    dnsTimeoutMs: 500,
    sslProbeTimeoutMs: 500,
    httpsProbeTimeoutMs: 500,
    sslProbeIntervalMs: 20,
    telegramFetch: makeTelegramMock().fetchImpl,
    telegramPollTimeoutSec: 0,
    telegramEmptyPollDelayMs: 20,
    readyTimeoutMs: 6000,
    ...options.appOptions,
  });
  appRef = app;
  await app.initialize();
  const address = await app.listen();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const basePath = app.state.settings.basePath;
  return {
    app,
    dataDir,
    baseUrl,
    basePath,
    config,
    async close() {
      await app.close();
    },
  };
}

class Client {
  constructor(baseUrl, basePath) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.basePath = basePath;
    this.cookie = '';
  }

  async raw(method, urlPath, { body, headers = {}, csrf = true } = {}) {
    const h = { ...headers };
    if (this.cookie && !('Cookie' in h)) h.Cookie = this.cookie;
    if (csrf && !['GET', 'HEAD'].includes(method) && !('X-Requested-With' in h)) {
      h['X-Requested-With'] = 'ProxyGate';
    }
    let payload;
    if (body !== undefined) {
      if (Buffer.isBuffer(body) || typeof body === 'string') {
        payload = body;
      } else {
        h['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, { method, headers: h, body: payload, redirect: 'manual' });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const first = line.split(';')[0];
      const eq = first.indexOf('=');
      if (eq === -1) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (name === 'pg_session') {
        if (!value || /Max-Age=0/i.test(line)) this.cookie = '';
        else this.cookie = `pg_session=${value}`;
      }
    }
    return res;
  }

  /** Call the panel API under the secret base path and parse JSON. */
  async api(method, apiPath, options = {}) {
    const res = await this.raw(method, `${this.basePath}${apiPath}`, options);
    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, headers: res.headers, data, setCookies: res.headers.getSetCookie ? res.headers.getSetCookie() : [] };
  }

  async login(password, username = 'admin') {
    return this.api('POST', '/api/auth/login', { body: { username, password } });
  }
}

async function loginClient(env, password = 'TestPassword123!', username = 'admin') {
  const client = new Client(env.baseUrl, env.basePath);
  const res = await client.login(password, username);
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.data)}`);
  return client;
}

/**
 * Minimal non-pooling HTTP client for tests that rebind listeners or need to
 * control the Host header (fetch/undici may reuse stale keep-alive sockets and
 * does not reliably send a custom Host header).
 */
class RawClient {
  constructor(baseUrl, basePath, options = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.basePath = basePath;
    this.cookie = '';
    this.hostHeader = options.hostHeader || '';
  }

  request(method, urlPath, { body, headers = {} } = {}) {
    const http = require('node:http');
    return new Promise((resolve, reject) => {
      const h = { Connection: 'close', ...(this.hostHeader ? { Host: this.hostHeader } : {}), ...headers };
      if (this.cookie && !('Cookie' in h)) h.Cookie = this.cookie;
      if (!['GET', 'HEAD'].includes(method) && !('X-Requested-With' in h)) h['X-Requested-With'] = 'ProxyGate';
      let payload;
      if (body !== undefined) {
        payload = JSON.stringify(body);
        h['Content-Type'] = 'application/json';
        h['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = http.request(`${this.baseUrl}${urlPath}`, { method, headers: h, agent: false }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const setCookies = res.headers['set-cookie'] || [];
          for (const line of setCookies) {
            if (!line.startsWith('pg_session=')) continue;
            const value = line.slice('pg_session='.length).split(';')[0];
            if (!value || /Max-Age=0/i.test(line)) this.cookie = '';
            else this.cookie = `pg_session=${value}`;
          }
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            data = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, data, text, setCookies });
        });
      });
      req.on('error', reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }

  api(method, apiPath, options = {}) {
    return this.request(method, `${this.basePath}${apiPath}`, options);
  }

  login(password = 'TestPassword123!', username = 'admin') {
    return this.api('POST', '/api/auth/login', { body: { username, password } });
  }
}

async function loginRawClient(env, { password = 'TestPassword123!', username = 'admin', hostHeader = '', baseUrl } = {}) {
  const client = new RawClient(baseUrl || env.baseUrl, env.basePath, { hostHeader });
  const res = await client.login(password, username);
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.data)}`);
  return client;
}

/** Simple TCP echo server for proxy data-path tests. */
function startEchoServer() {
  return new Promise((resolve) => {
    const sockets = new Set();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('data', (chunk) => socket.write(chunk));
      socket.on('error', () => {});
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        close() {
          for (const socket of sockets) socket.destroy();
          return new Promise((done) => server.close(() => done()));
        },
      });
    });
  });
}

/** Buffered reader for SOCKS5 test clients; avoids losing data events. */
class SocketReader {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.waiters = [];
    this.closed = false;
    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this._drain();
    });
    socket.on('close', () => {
      this.closed = true;
      this._drain();
    });
    socket.on('error', () => {});
  }

  _drain() {
    while (this.waiters.length > 0) {
      const waiter = this.waiters[0];
      if (this.buffer.length >= waiter.n) {
        this.waiters.shift();
        clearTimeout(waiter.timer);
        const out = this.buffer.subarray(0, waiter.n);
        this.buffer = this.buffer.subarray(waiter.n);
        waiter.resolve(out);
      } else if (this.closed) {
        this.waiters.shift();
        clearTimeout(waiter.timer);
        waiter.reject(new Error('socket closed'));
      } else {
        break;
      }
    }
  }

  readN(n, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const waiter = { n, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index !== -1) this.waiters.splice(index, 1);
        reject(new Error('read timeout'));
      }, timeoutMs);
      if (typeof waiter.timer.unref === 'function') waiter.timer.unref();
      this.waiters.push(waiter);
      this._drain();
    });
  }
}

/**
 * Minimal SOCKS5 client (RFC1928 + RFC1929) used to exercise the panel's
 * inbound SOCKS5 server end-to-end.
 */
async function socks5Connect({
  proxyHost = '127.0.0.1',
  proxyPort,
  proxyLocalAddress,
  username = '',
  password = '',
  targetHost = '127.0.0.1',
  targetPort,
}) {
  // proxyLocalAddress lets tests pick a distinct loopback source IP (127.0.0.0/8)
  // so the server sees them as different devices.
  const socket = net.connect({
    host: proxyHost,
    port: proxyPort,
    ...(proxyLocalAddress ? { localAddress: proxyLocalAddress } : {}),
  });
  await once(socket, 'connect');
  const reader = new SocketReader(socket);
  const hasAuth = Boolean(username);
  const methods = hasAuth ? [0x00, 0x02] : [0x00];
  socket.write(Buffer.from([5, methods.length, ...methods]));
  const greeting = await reader.readN(2);
  if (greeting[0] !== 5) throw new Error('bad socks version');
  if (greeting[1] === 0xff) throw new Error('no acceptable auth method');
  if (greeting[1] === 0x02) {
    const user = Buffer.from(username, 'utf8');
    const pass = Buffer.from(password, 'utf8');
    socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]));
    const authReply = await reader.readN(2);
    if (authReply[1] !== 0x00) throw new Error('socks auth rejected');
  }
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(targetPort, 0);
  let addr;
  if (net.isIPv4(targetHost)) {
    addr = Buffer.from([0x01, ...targetHost.split('.').map((part) => Number(part))]);
  } else {
    const domain = Buffer.from(targetHost, 'utf8');
    addr = Buffer.concat([Buffer.from([0x03, domain.length]), domain]);
  }
  socket.write(Buffer.concat([Buffer.from([5, 1, 0]), addr, portBuf]));
  const head = await reader.readN(4);
  if (head[0] !== 5) throw new Error('bad socks reply');
  if (head[1] !== 0x00) throw new Error(`CONNECT failed with code ${head[1]}`);
  if (head[3] === 0x01) await reader.readN(6);
  else if (head[3] === 0x04) await reader.readN(18);
  else {
    const len = (await reader.readN(1))[0];
    await reader.readN(len + 2);
  }
  return { socket, reader };
}

/** Quick one-shot echo through a SOCKS5 endpoint, returning the echoed text. */
async function socks5Echo(connectOptions, payload = 'hello-proxygate') {
  const { socket, reader } = await socks5Connect(connectOptions);
  const data = Buffer.from(payload, 'utf8');
  socket.write(data);
  const reply = await reader.readN(data.length);
  socket.destroy();
  return reply.toString('utf8');
}

module.exports = {
  FAKE_TELEMT,
  silentLogger,
  makeTempDir,
  freePort,
  initTestState,
  jsonResponse,
  makeTelegramMock,
  startTestApp,
  Client,
  loginClient,
  RawClient,
  loginRawClient,
  startEchoServer,
  SocketReader,
  socks5Connect,
  socks5Echo,
};
