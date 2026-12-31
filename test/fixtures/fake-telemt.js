'use strict';

// Minimal stand-in for the Telemt binary used by the test-suite.
// Usage: node fake-telemt.js run <configPath>
const fs = require('node:fs');
const net = require('node:net');

const args = process.argv.slice(2);
const configPath = args[1];
if (args[0] !== 'run' || !configPath) {
  console.error('usage: fake-telemt run <configPath>');
  process.exit(2);
}
if (process.env.FAKE_TELEMT_FAIL === '1') {
  console.error('simulated telemt startup failure');
  process.exit(3);
}
const text = fs.readFileSync(configPath, 'utf8');
const portMatch = /\[server\][^\[]*?^\s*port\s*=\s*(\d+)/m.exec(text);
if (!portMatch) {
  console.error('no port in config');
  process.exit(4);
}
const port = Number(portMatch[1]);
const ipMatch = /\[\[server\.listeners\]\][^\[]*?^\s*ip\s*=\s*"([^"]+)"/m.exec(text);
let listenIp = ipMatch ? ipMatch[1] : '0.0.0.0';
if (listenIp === '0.0.0.0') listenIp = '127.0.0.1';
if (listenIp === '::') listenIp = '::1';

console.log(`fake telemt starting with config ${configPath}`);
const server = net.createServer((socket) => {
  socket.on('error', () => {});
  socket.end();
});
server.on('error', (err) => {
  console.error(`fake telemt listen error: ${err.code || err.message}`);
  process.exit(5);
});
server.listen(port, listenIp, () => {
  console.log(`fake telemt listening on ${listenIp}:${port}`);
});
const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
