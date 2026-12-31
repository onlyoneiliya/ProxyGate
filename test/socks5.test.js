'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');

const { Socks5Server } = require('../src/socks5');
const { normalizeInbound, createProxyUser } = require('../src/inbounds');
const { freePort, startEchoServer, socks5Connect, socks5Echo, SocketReader } = require('./helpers');

function startHttpConnectProxy({ username = '', password = '' } = {}) {
  return new Promise((resolve) => {
    const sockets = new Set();
    const server = http.createServer((req, res) => {
      res.writeHead(405);
      res.end();
    });
    server.on('connect', (req, clientSocket) => {
      clientSocket.on('error', () => {});
      sockets.add(clientSocket);
      if (username) {
        const expected = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
        if (req.headers['proxy-authorization'] !== expected) {
          clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="test"\r\nContent-Length: 0\r\n\r\n');
          return;
        }
      }
      const idx = req.url.lastIndexOf(':');
      const host = req.url.slice(0, idx).replace(/^\[|\]$/g, '');
      const port = Number(req.url.slice(idx + 1));
      if (!host || !Number.isInteger(port)) {
        clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return;
      }
      const upstream = net.connect(port, host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      sockets.add(upstream);
      upstream.on('error', () => {
        try {
          clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        } catch {
          clientSocket.destroy();
        }
      });
      clientSocket.on('close', () => upstream.destroy());
      upstream.on('close', () => clientSocket.destroy());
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

/**
 * Starts a Socks5Server for an inbound container with the given proxy users.
 * Inbounds themselves carry no credentials; every test user lives in `inbound.users`.
 */
async function startSocks(inboundInput, users = [], options = {}) {
  const inbound = normalizeInbound(inboundInput);
  for (const user of users) createProxyUser(inbound, user);
  const server = new Socks5Server(inbound, { handshakeTimeoutMs: 3000, connectTimeoutMs: 3000, ...options });
  await server.start();
  return { inbound, server };
}

/** Polls a synchronous condition until it becomes truthy (or times out). */
async function waitFor(condition, timeoutMs = 2000, intervalMs = 10) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (condition()) return;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** Opens a TCP connection and completes the SOCKS5 greeting + RFC1929 auth. */
async function openAuthed(port, username, password) {
  const socket = net.connect(port, '127.0.0.1');
  await new Promise((resolve) => socket.once('connect', resolve));
  const reader = new SocketReader(socket);
  socket.write(Buffer.from([5, 1, 2]));
  const greeting = await reader.readN(2);
  assert.deepEqual([...greeting], [5, 2]);
  const user = Buffer.from(username, 'utf8');
  const pass = Buffer.from(password, 'utf8');
  socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]));
  const authReply = await reader.readN(2);
  assert.deepEqual([...authReply], [1, 0]);
  return { socket, reader };
}

test('socks5: direct relay with per-user authentication supports IPv4/domain targets and tracks stats', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const { server } = await startSocks(
    {
      name: 'direct-auth',
      protocol: 'socks5',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
      // Legacy container credentials are ignored; users come from inbound.users.
      socks5: { auth: true, username: 'legacy', password: 'ignored' },
    },
    [{ username: 'alice', password: 'alice-pass-1' }],
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });

  const creds = { proxyPort: port, username: 'alice', password: 'alice-pass-1' };
  assert.equal(await socks5Echo({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port }, 'hello-direct'), 'hello-direct');
  assert.equal(await socks5Echo({ ...creds, targetHost: 'localhost', targetPort: echo.port }, 'hello-domain'), 'hello-domain');

  // 64 KiB random payload must arrive byte-for-byte in both directions.
  const payload = crypto.randomBytes(64 * 1024);
  const { socket, reader } = await socks5Connect({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port });
  socket.write(payload);
  const echoed = await reader.readN(payload.length, 10000);
  socket.destroy();
  assert.equal(Buffer.compare(echoed, payload), 0);

  const status = server.getStatus();
  assert.equal(status.status, 'running');
  assert.equal(status.stats.successfulConnections, 3);
  assert.equal(status.stats.totalConnections, 3);
  assert.equal(status.stats.authFailures, 0);
  assert.ok(status.stats.activeConnections <= 1);
  assert.ok(status.stats.bytesUp >= 64 * 1024);
  assert.ok(status.stats.bytesDown >= 64 * 1024);
  assert.ok(status.logs.some((line) => line.includes(`127.0.0.1:${port}`) && line.includes('direct') && line.includes('1 user(s)')));
});

test('socks5: multiple proxy users authenticate independently; wrong, unknown and disabled users are rejected', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const { server } = await startSocks(
    {
      name: 'direct-multi-user',
      protocol: 'socks5',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [
      { name: 'Alice', username: 'alice', password: 's3cret-pass' },
      { name: 'Bob', username: 'bob', password: 'bob-pass-2' },
      { name: 'Carol (disabled)', username: 'carol', password: 'carol-pass-3', enabled: false },
    ],
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });

  // Each enabled user has its own credentials and both work on the same listener.
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'alice', password: 's3cret-pass', targetPort: echo.port }, 'authed-alice'),
    'authed-alice',
  );
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'bob', password: 'bob-pass-2', targetPort: echo.port }, 'authed-bob'),
    'authed-bob',
  );

  // Wrong password is rejected in the RFC1929 sub-negotiation.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'alice', password: 'wrong', targetPort: echo.port }),
    /socks auth rejected/,
  );
  // One user's password never works for another user.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'alice', password: 'bob-pass-2', targetPort: echo.port }),
    /socks auth rejected/,
  );
  // Disabled users are rejected even with their correct password.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'carol', password: 'carol-pass-3', targetPort: echo.port }),
    /socks auth rejected/,
  );
  // Unknown user with the right password is rejected too.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'nobody', password: 's3cret-pass', targetPort: echo.port }),
    /socks auth rejected/,
  );

  // A client that offers only "no authentication" gets 0xFF and a closed socket.
  const bare = net.connect(port, '127.0.0.1');
  await new Promise((resolve) => bare.once('connect', resolve));
  const bareReader = new SocketReader(bare);
  bare.write(Buffer.from([5, 1, 0]));
  const methodReply = await bareReader.readN(2);
  assert.deepEqual([...methodReply], [5, 0xff]);
  bare.destroy();

  assert.equal(server.getStatus().stats.authFailures, 5);
  assert.equal(server.getStatus().stats.successfulConnections, 2);
  assert.equal(server.users.size, 2, 'disabled users are not loaded into the authenticator');
});

test('socks5: command/address errors and refused targets map to protocol reply codes', async (t) => {
  const port = await freePort();
  const closedPort = await freePort();
  const { server } = await startSocks(
    {
      name: 'errors',
      protocol: 'socks5',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [{ username: 'alice', password: 'alice-pass-1' }],
  );
  t.after(async () => server.stop());

  // BIND (0x02) is not supported -> reply 0x07.
  {
    const { socket, reader } = await openAuthed(port, 'alice', 'alice-pass-1');
    socket.write(Buffer.from([5, 2, 0, 1, 127, 0, 0, 1, 0x04, 0x38]));
    const reply = await reader.readN(10);
    assert.equal(reply[0], 5);
    assert.equal(reply[1], 0x07);
    socket.destroy();
  }

  // UDP ASSOCIATE (0x03) is not supported either -> reply 0x07.
  {
    const { socket, reader } = await openAuthed(port, 'alice', 'alice-pass-1');
    socket.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]));
    const reply = await reader.readN(10);
    assert.equal(reply[1], 0x07);
    socket.destroy();
  }

  // Unsupported address type ATYP=0x09 -> reply 0x08.
  {
    const { socket, reader } = await openAuthed(port, 'alice', 'alice-pass-1');
    socket.write(Buffer.from([5, 1, 0, 0x09, 0, 0, 0, 0, 0, 0]));
    const reply = await reader.readN(10);
    assert.equal(reply[1], 0x08);
    socket.destroy();
  }

  // A non-SOCKS greeting (e.g. an HTTP request sent to the SOCKS port) receives
  // a general-failure reply and the connection is closed.
  {
    const socket = net.connect(port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    const reader = new SocketReader(socket);
    socket.write(Buffer.from('GET / HTTP/1.1\r\n\r\n'));
    const reply = await reader.readN(10, 2000);
    assert.equal(reply[0], 5);
    assert.equal(reply[1], 0x01);
    socket.destroy();
  }

  // Connecting to a closed port on loopback returns "connection refused" (0x05).
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: closedPort }),
    /CONNECT failed with code 5/,
  );

  const stats = server.getStatus().stats;
  assert.equal(stats.errors, 5);
  assert.equal(stats.totalConnections, 5);
  assert.equal(stats.successfulConnections, 0);
});

test('socks5: tunnel mode chains through an authenticated upstream SOCKS5 proxy', async (t) => {
  const echo = await startEchoServer();
  const upstreamPort = await freePort();
  const downstreamPort = await freePort();

  const upstream = await startSocks(
    {
      name: 'upstream',
      protocol: 'socks5',
      port: upstreamPort,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [{ username: 'chainuser', password: 'chainpass' }],
  );
  const downstream = await startSocks(
    {
      name: 'downstream',
      protocol: 'socks5',
      port: downstreamPort,
      listenHost: '127.0.0.1',
      mode: 'tunnel',
      upstream: { type: 'socks5', host: '127.0.0.1', port: upstreamPort, username: 'chainuser', password: 'chainpass' },
    },
    [{ username: 'duser', password: 'dpass-123' }],
  );
  t.after(async () => {
    await downstream.server.stop();
    await upstream.server.stop();
    await echo.close();
  });

  const creds = { proxyPort: downstreamPort, username: 'duser', password: 'dpass-123' };
  assert.equal(
    await socks5Echo({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port }, 'through-chain'),
    'through-chain',
  );
  assert.equal(
    await socks5Echo({ ...creds, targetHost: 'localhost', targetPort: echo.port }, 'domain-via-chain'),
    'domain-via-chain',
  );
  // Random payload through both hops.
  const payload = crypto.randomBytes(32 * 1024);
  const { socket, reader } = await socks5Connect({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port });
  socket.write(payload);
  const echoed = await reader.readN(payload.length, 10000);
  socket.destroy();
  assert.equal(Buffer.compare(echoed, payload), 0);

  // The echo server saw only the upstream proxy (downstream -> upstream -> echo).
  assert.equal(upstream.server.getStatus().stats.successfulConnections, 3);
  assert.equal(downstream.server.getStatus().stats.successfulConnections, 3);
  assert.ok(downstream.server.getStatus().stats.bytesUp >= 32 * 1024);
  assert.equal(downstream.server.getStatus().stats.errors, 0);

  // Wrong upstream credentials surface as a failed CONNECT to the downstream client.
  const badUpstreamPort = await freePort();
  const badUpstream = await startSocks(
    {
      name: 'upstream-bad',
      protocol: 'socks5',
      port: badUpstreamPort,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [{ username: 'chainuser', password: 'rightpass' }],
  );
  const badDownstream = await startSocks(
    {
      name: 'downstream-bad',
      protocol: 'socks5',
      port: await freePort(),
      listenHost: '127.0.0.1',
      mode: 'tunnel',
      upstream: { type: 'socks5', host: '127.0.0.1', port: badUpstreamPort, username: 'chainuser', password: 'wrongpass' },
    },
    [{ username: 'duser', password: 'dpass-123' }],
  );
  try {
    await assert.rejects(
      socks5Connect({ proxyPort: badDownstream.inbound.port, username: 'duser', password: 'dpass-123', targetHost: '127.0.0.1', targetPort: echo.port }),
      /CONNECT failed with code 2/,
    );
  } finally {
    await badDownstream.server.stop();
    await badUpstream.server.stop();
  }
});

test('socks5: tunnel mode chains through an HTTP CONNECT upstream with Basic auth', async (t) => {
  const echo = await startEchoServer();
  const httpProxy = await startHttpConnectProxy({ username: 'httpuser', password: 'httppass' });
  const downstreamPort = await freePort();
  const downstream = await startSocks(
    {
      name: 'http-upstream',
      protocol: 'socks5',
      port: downstreamPort,
      listenHost: '127.0.0.1',
      mode: 'tunnel',
      upstream: { type: 'http', host: '127.0.0.1', port: httpProxy.port, username: 'httpuser', password: 'httppass' },
    },
    [{ username: 'duser', password: 'dpass-123' }],
  );
  t.after(async () => {
    await downstream.server.stop();
    await httpProxy.close();
    await echo.close();
  });

  const creds = { proxyPort: downstreamPort, username: 'duser', password: 'dpass-123' };
  assert.equal(
    await socks5Echo({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port }, 'via-http-connect'),
    'via-http-connect',
  );
  assert.equal(downstream.server.getStatus().stats.errors, 0);

  // Missing/wrong upstream credentials -> HTTP 407 -> SOCKS reply "not allowed" (0x02).
  const badProxy = await startHttpConnectProxy({ username: 'httpuser', password: 'rightpass' });
  const badDownstreamPort = await freePort();
  const badDownstream = await startSocks(
    {
      name: 'http-upstream-bad',
      protocol: 'socks5',
      port: badDownstreamPort,
      listenHost: '127.0.0.1',
      mode: 'tunnel',
      upstream: { type: 'http', host: '127.0.0.1', port: badProxy.port, username: 'httpuser', password: 'wrongpass' },
    },
    [{ username: 'duser', password: 'dpass-123' }],
  );
  try {
    await assert.rejects(
      socks5Connect({ proxyPort: badDownstreamPort, username: 'duser', password: 'dpass-123', targetHost: '127.0.0.1', targetPort: echo.port }),
      /CONNECT failed with code 2/,
    );
  } finally {
    await badDownstream.server.stop();
    await badProxy.close();
  }
});

test('socks5: starting on an occupied port fails and stop() closes the listener', async () => {
  const echo = await startEchoServer();
  const port = await freePort();
  const { server } = await startSocks(
    {
      name: 'lifecycle',
      protocol: 'socks5',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [{ username: 'alice', password: 'alice-pass-1' }],
  );

  const duplicate = new Socks5Server(normalizeInbound({
    name: 'duplicate',
    protocol: 'socks5',
    port,
    listenHost: '127.0.0.1',
    mode: 'direct',
  }));
  await assert.rejects(duplicate.start(), (err) => err.code === 'EADDRINUSE');
  assert.equal(duplicate.getStatus().status, 'error');
  assert.ok(duplicate.getStatus().lastError);

  await server.stop();
  assert.equal(server.getStatus().status, 'stopped');
  // After stop the port is free again.
  const reborn = await startSocks(
    {
      name: 'reborn',
      protocol: 'socks5',
      port,
      listenHost: '127.0.0.1',
      mode: 'direct',
    },
    [{ username: 'alice', password: 'alice-pass-1' }],
  );
  assert.equal(
    await socks5Echo({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }, 'reborn-ok'),
    'reborn-ok',
  );
  await reborn.server.stop();
  await echo.close();
});

test('socks5: traffic quota blocks authentication and terminates active connections', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const usage = [];
  const quota = 128;
  const { inbound, server } = await startSocks(
    { name: 'quota', protocol: 'socks5', port, listenHost: '127.0.0.1', mode: 'direct' },
    [{ username: 'alice', password: 'alice-pass-1', dataLimitBytes: quota }],
    { usageReportIntervalMs: 20, onUsage: (userId, usedBytes) => usage.push({ userId, usedBytes }) },
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });
  const creds = { proxyPort: port, username: 'alice', password: 'alice-pass-1' };
  const { socket, reader } = await socks5Connect({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port });
  socket.write(Buffer.alloc(1024, 0x61));
  // Crossing the quota tears down the active session instead of relaying more data.
  await assert.rejects(reader.readN(1024, 4000), /socket closed/);
  socket.destroy();

  const record = server.users.get('alice');
  assert.ok(record.usedBytes >= quota, `expected usage to cross the quota, got ${record.usedBytes}`);
  assert.ok(record.usedBytes <= 1024);
  // The cumulative counter is reported for the right user id and matches what was counted.
  assert.ok(usage.length >= 1);
  assert.equal(usage[usage.length - 1].userId, inbound.users[0].id);
  assert.equal(usage[usage.length - 1].usedBytes, record.usedBytes);
  const logs = server.getStatus().logs;
  assert.ok(logs.some((line) => line.includes('traffic quota exhausted') && line.includes('disconnected')));

  // New logins are rejected during authentication while the quota stays exhausted.
  const authFailuresBefore = server.getStatus().stats.authFailures;
  await assert.rejects(
    socks5Connect({ ...creds, targetHost: '127.0.0.1', targetPort: echo.port }),
    /socks auth rejected/,
  );
  assert.equal(server.getStatus().stats.authFailures, authFailuresBefore + 1);
  assert.equal(server.getStatus().stats.successfulConnections, 1);

  // stop() flushes nothing new (already reported) and suppresses any further usage reports.
  await server.stop();
  const reportsAfterStop = usage.length;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(usage.length, reportsAfterStop);
});

test('socks5: usage callback reports cumulative up + down bytes per user and flushes on stop', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const usage = [];
  const { inbound, server } = await startSocks(
    { name: 'usage', protocol: 'socks5', port, listenHost: '127.0.0.1', mode: 'direct' },
    [
      { username: 'alice', password: 'alice-pass-1' },
      { username: 'bob', password: 'bob-pass-2' },
    ],
    { usageReportIntervalMs: 30, onUsage: (userId, usedBytes) => usage.push({ userId, usedBytes }) },
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });
  const aliceId = inbound.users[0].id;
  const bobId = inbound.users[1].id;

  // Normal traffic flows through untouched and is counted in both directions.
  const payload = Buffer.alloc(1000, 0x62);
  const { socket, reader } = await socks5Connect({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port });
  socket.write(payload);
  const echoed = await reader.readN(payload.length, 4000);
  assert.equal(Buffer.compare(echoed, payload), 0);
  socket.destroy();
  await waitFor(() => server.users.get('alice').connections.size === 0);
  assert.equal(server.users.get('alice').usedBytes, 2000, 'upload and download are both counted');

  // stop() flushes any pending counter; callbacks never fire after stopping.
  await server.stop();
  const aliceReports = usage.filter((item) => item.userId === aliceId);
  assert.ok(aliceReports.length >= 1, 'usage was reported');
  assert.equal(aliceReports[aliceReports.length - 1].usedBytes, 2000);
  assert.ok(aliceReports.length <= 3, `throttled reports, got ${aliceReports.length}`);
  assert.equal(usage.some((item) => item.userId === bobId), false, 'users without traffic report nothing');
  const totalReports = usage.length;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(usage.length, totalReports, 'no usage callbacks after stop()');
});

test('socks5: expired users are rejected at auth and idle sessions are cut by the sweeper', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const { server } = await startSocks(
    { name: 'expiry', protocol: 'socks5', port, listenHost: '127.0.0.1', mode: 'direct' },
    [
      { username: 'alice', password: 'alice-pass-1', expiresAt: new Date(Date.now() + 700).toISOString() },
      { username: 'past', password: 'past-pass-1', expiresAt: new Date(Date.now() - 60000).toISOString() },
    ],
    { sweepIntervalMs: 25 },
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });

  // Already expired: rejected during authentication.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'past', password: 'past-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }),
    /socks auth rejected/,
  );
  // Not yet expired: the session connects and echoes normally.
  const { socket, reader } = await socks5Connect({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port });
  socket.write('before-expiry');
  assert.equal((await reader.readN('before-expiry'.length, 2000)).toString(), 'before-expiry');
  // Once the expiry moment passes, the sweeper disconnects even an idle session.
  await assert.rejects(reader.readN(1, 4000), /socket closed/);
  socket.destroy();
  // And further logins are rejected with the same credentials.
  await assert.rejects(
    socks5Connect({ proxyPort: port, username: 'alice', password: 'alice-pass-1', targetHost: '127.0.0.1', targetPort: echo.port }),
    /socks auth rejected/,
  );
  const logs = server.getStatus().logs;
  assert.ok(logs.some((line) => line.includes('expired') && line.includes('disconnected')));
  assert.ok(logs.some((line) => line.includes('expired') && line.includes('rejected')));
});

test('socks5: per-user concurrent unique-IP limit rejects extra devices but allows repeated IPs', async (t) => {
  const echo = await startEchoServer();
  const port = await freePort();
  const { server } = await startSocks(
    { name: 'concurrency', protocol: 'socks5', port, listenHost: '127.0.0.1', mode: 'direct' },
    [
      { username: 'alice', password: 'alice-pass-1', maxUsers: 1 },
      { username: 'bob', password: 'bob-pass-1', maxUsers: 2 },
    ],
  );
  t.after(async () => {
    await server.stop();
    await echo.close();
  });
  const alice = server.users.get('alice');
  const bob = server.users.get('bob');
  // Distinct loopback source addresses (127.0.0.0/8) are seen as distinct client IPs.
  const connectAs = (localIp, username, password) => socks5Connect({
    proxyHost: '127.0.0.1', proxyLocalAddress: localIp, proxyPort: port, username, password, targetHost: '127.0.0.1', targetPort: echo.port,
  });

  // First device connects; its slot is reserved during authentication itself.
  const first = await connectAs('127.0.0.1', 'alice', 'alice-pass-1');
  first.socket.write('ipv4-a');
  assert.equal((await first.reader.readN(6, 2000)).toString(), 'ipv4-a');
  // A second connection from the same IP is still one unique device.
  const sameIp = await connectAs('127.0.0.1', 'alice', 'alice-pass-1');
  sameIp.socket.write('ipv4-b');
  assert.equal((await sameIp.reader.readN(6, 2000)).toString(), 'ipv4-b');
  assert.equal(alice.activeIps.size, 1);
  assert.equal(alice.activeIps.get('127.0.0.1'), 2);

  // A second unique IP exceeds maxUsers=1 and is rejected during authentication.
  await assert.rejects(connectAs('127.0.0.2', 'alice', 'alice-pass-1'), /socks auth rejected/);
  assert.ok(server.getStatus().logs.some((line) => line.includes('حداکثر تعداد کاربر همزمان')));

  // Closing one of the two connections from the first IP keeps the device slot taken.
  sameIp.socket.destroy();
  await waitFor(() => alice.activeIps.get('127.0.0.1') === 1);
  await assert.rejects(connectAs('127.0.0.2', 'alice', 'alice-pass-1'), /socks auth rejected/);
  // Closing the last connection from that IP frees the slot for the other device.
  first.socket.destroy();
  await waitFor(() => alice.activeIps.size === 0);
  const secondDevice = await connectAs('127.0.0.2', 'alice', 'alice-pass-1');
  secondDevice.socket.write('ipv4-c');
  assert.equal((await secondDevice.reader.readN(6, 2000)).toString(), 'ipv4-c');
  assert.deepEqual([...alice.activeIps.keys()], ['127.0.0.2']);
  // While 127.0.0.2 holds the only slot, 127.0.0.1 is rejected and 127.0.0.2 itself still works.
  await assert.rejects(connectAs('127.0.0.1', 'alice', 'alice-pass-1'), /socks auth rejected/);
  const sameSecond = await connectAs('127.0.0.2', 'alice', 'alice-pass-1');
  assert.equal(alice.activeIps.get('127.0.0.2'), 2);
  sameSecond.socket.destroy();
  secondDevice.socket.destroy();
  await waitFor(() => alice.activeIps.size === 0);

  // bob has maxUsers=2, so two distinct IPs fit at the same time, and a third is rejected.
  const b1 = await connectAs('127.0.0.1', 'bob', 'bob-pass-1');
  const b2 = await connectAs('127.0.0.2', 'bob', 'bob-pass-1');
  assert.equal(bob.activeIps.size, 2);
  await assert.rejects(connectAs('127.0.0.3', 'bob', 'bob-pass-1'), /socks auth rejected/);
  b1.socket.destroy();
  b2.socket.destroy();
  await waitFor(() => bob.activeIps.size === 0);
  // Limits are independent per user: bob's rejection never affected alice.
  const aliceAgain = await connectAs('127.0.0.1', 'alice', 'alice-pass-1');
  assert.deepEqual([...alice.activeIps.keys()], ['127.0.0.1']);
  aliceAgain.socket.destroy();
  await waitFor(() => alice.activeIps.size === 0);
});
