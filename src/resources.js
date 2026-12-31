'use strict';

const fs = require('node:fs');
const os = require('node:os');

function round1(value) {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

function cpuSnapshot() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = (cpu && cpu.times) || {};
    const idleTicks = Number(t.idle) || 0;
    const nonIdle = (Number(t.user) || 0)
      + (Number(t.nice) || 0)
      + (Number(t.sys) || 0)
      + (Number(t.irq) || 0);
    idle += idleTicks;
    total += idleTicks + nonIdle;
  }
  return { idle, total, cores: cpus.length };
}

/** MemAvailable on Linux is far more realistic than MemFree (which ignores cache). */
function availableMemoryBytes(totalBytes) {
  if (process.platform === 'linux') {
    try {
      const info = fs.readFileSync('/proc/meminfo', 'utf8');
      const match = info.match(/^MemAvailable:\s+(\d+)\s+kB$/m);
      if (match) {
        const bytes = Number(match[1]) * 1024;
        if (Number.isFinite(bytes) && bytes > 0 && bytes <= totalBytes) return bytes;
      }
    } catch {
      // Fall back to os.freemem().
    }
  }
  return Math.max(0, os.freemem());
}

function readDiskUsage(diskPath) {
  if (typeof fs.statfsSync !== 'function') return null;
  const candidates = [diskPath, '/'].filter((item, index, list) => item && list.indexOf(item) === index);
  for (const target of candidates) {
    try {
      const stats = fs.statfsSync(target);
      const bsize = Number(stats.bsize) || 0;
      const blocks = Number(stats.blocks) || 0;
      const bfree = Number(stats.bfree) || 0;
      const bavail = Number(stats.bavail) || 0;
      const totalBytes = blocks * bsize;
      if (!(totalBytes > 0)) continue;
      const usedBytes = Math.max(0, (blocks - bfree) * bsize);
      const freeBytes = Math.max(0, bavail * bsize);
      return {
        totalBytes,
        usedBytes,
        freeBytes,
        percent: round1((usedBytes / totalBytes) * 100),
      };
    } catch {
      // Try the next candidate path.
    }
  }
  return null;
}

class ResourceSampler {
  constructor({ diskPath = '' } = {}) {
    this.diskPath = diskPath || '';
    this._prevCpu = cpuSnapshot();
  }

  sample() {
    const nowCpu = cpuSnapshot();
    const prev = this._prevCpu;
    this._prevCpu = nowCpu;
    const deltaTotal = nowCpu.total - prev.total;
    const deltaIdle = nowCpu.idle - prev.idle;
    let cpuPercent;
    if (deltaTotal >= 20) {
      cpuPercent = (1 - deltaIdle / deltaTotal) * 100;
    } else if (nowCpu.total > 0) {
      // Not enough elapsed time for a meaningful delta: use the average since boot.
      cpuPercent = (1 - nowCpu.idle / nowCpu.total) * 100;
    } else {
      cpuPercent = 0;
    }

    const totalMem = os.totalmem();
    const availableMem = availableMemoryBytes(totalMem);
    const usedMem = Math.max(0, totalMem - availableMem);

    return {
      cpu: {
        percent: round1(cpuPercent),
        cores: nowCpu.cores || 1,
      },
      memory: {
        totalBytes: totalMem,
        usedBytes: usedMem,
        freeBytes: availableMem,
        percent: totalMem > 0 ? round1((usedMem / totalMem) * 100) : 0,
      },
      disk: readDiskUsage(this.diskPath),
      sampledAt: new Date().toISOString(),
    };
  }
}

module.exports = { ResourceSampler, readDiskUsage, cpuSnapshot };
