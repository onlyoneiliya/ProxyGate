'use strict';

const path = require('node:path');
const pkg = require('../package.json');

function parsePositiveInt(value, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Runtime configuration comes from environment variables so the panel can run
 * both from a source checkout and from /opt/proxygate under systemd.
 */
function loadConfig(env = process.env) {
  const root = path.resolve(__dirname, '..');
  const dataDir = path.resolve(env.PROXYGATE_DATA_DIR || path.join(root, 'data'));

  let telemtCommand = null;
  if (env.PROXYGATE_TELEMT_CMD) {
    try {
      const parsed = JSON.parse(env.PROXYGATE_TELEMT_CMD);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((x) => typeof x === 'string')) {
        telemtCommand = parsed;
      }
    } catch {
      telemtCommand = null;
    }
  }

  let sslHelper = '/usr/local/bin/proxygate-ssl';
  if (Object.prototype.hasOwnProperty.call(env, 'PROXYGATE_SSL_HELPER')) {
    sslHelper = String(env.PROXYGATE_SSL_HELPER || '');
  }

  return {
    version: pkg.version,
    root,
    dataDir,
    stateFile: path.join(dataDir, 'state.json'),
    backupsDir: path.join(dataDir, 'backups'),
    enginesDir: path.join(dataDir, 'engines'),
    host: env.PROXYGATE_HOST || '0.0.0.0',
    port: parsePositiveInt(env.PROXYGATE_PORT, 8080),
    telemtBin: env.PROXYGATE_TELEMT_BIN || '/usr/local/bin/telemt',
    telemtCommand,
    sslHelper,
    telegramApiBase: (env.PROXYGATE_TELEGRAM_API || 'https://api.telegram.org').replace(/\/+$/, ''),
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
    loginWindowMs: 10 * 60 * 1000,
    loginMaxFailures: 8,
    loginBlockMs: 10 * 60 * 1000,
    backupIntervalDefaultHours: 12,
    backupRetentionDefault: 10,
    telegramPollTimeoutSec: Number.isFinite(Number(env.PROXYGATE_TELEGRAM_POLL_TIMEOUT))
      ? Math.max(0, Math.min(50, Number(env.PROXYGATE_TELEGRAM_POLL_TIMEOUT)))
      : 20,
    staticDir: path.join(__dirname, 'static'),
  };
}

module.exports = { loadConfig, parsePositiveInt };
