'use strict';

// Daily traffic history. The panel polls the cumulative byte counters of every
// running engine and folds the deltas into one UTC-day bucket per date. The
// buckets are persisted inside state.json (and therefore included in backups).

const TRAFFIC_RETENTION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

function defaultTrafficState() {
  return {
    days: {},
    counters: { at: null, inbounds: {} },
  };
}

function utcDayKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

function dayKeyToMs(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const ms = Date.parse(`${key}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/** Monday-based week start (UTC) for a YYYY-MM-DD day key. */
function weekStartKey(key) {
  const ms = dayKeyToMs(key);
  if (ms === null) return null;
  const dow = new Date(ms).getUTCDay(); // 0 = Sunday ... 6 = Saturday
  const offset = (dow + 6) % 7; // Monday = 0
  return utcDayKey(new Date(ms - offset * DAY_MS));
}

function nonNegInt(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

/** Sanitizes a stored traffic object and drops buckets outside the retention window. */
function normalizeTrafficState(raw, now = new Date()) {
  const traffic = defaultTrafficState();
  if (!raw || typeof raw !== 'object') return traffic;
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const cutoffKey = utcDayKey(new Date(nowMs - (TRAFFIC_RETENTION_DAYS - 1) * DAY_MS));
  const rawDays = raw.days && typeof raw.days === 'object' ? raw.days : {};
  for (const [key, bucket] of Object.entries(rawDays)) {
    if (dayKeyToMs(key) === null || key < cutoffKey || key > utcDayKey(new Date(nowMs))) continue;
    if (!bucket || typeof bucket !== 'object') continue;
    const up = nonNegInt(bucket.up);
    const down = nonNegInt(bucket.down);
    if (up > 0 || down > 0) traffic.days[key] = { up, down };
  }
  if (raw.counters && typeof raw.counters === 'object') {
    traffic.counters.at = typeof raw.counters.at === 'string' ? raw.counters.at : null;
    const rawInbounds = raw.counters.inbounds && typeof raw.counters.inbounds === 'object' ? raw.counters.inbounds : {};
    for (const [id, counter] of Object.entries(rawInbounds)) {
      if (!id || !counter || typeof counter !== 'object') continue;
      traffic.counters.inbounds[id] = { up: nonNegInt(counter.up), down: nonNegInt(counter.down) };
    }
  }
  return traffic;
}

/**
 * Folds the current cumulative engine counters into today's bucket.
 * `current` is `{ [inboundId]: { up, down } }`; a counter that went down means
 * the engine restarted and its new value is fresh traffic.
 */
function recordTrafficSample(traffic, current, now = new Date()) {
  const day = utcDayKey(now);
  const currentMap = current && typeof current === 'object' ? current : {};
  const prevMap = traffic.counters && traffic.counters.inbounds ? traffic.counters.inbounds : {};
  const nextCounters = {};
  let changed = false;
  let deltaUp = 0;
  let deltaDown = 0;
  for (const [id, raw] of Object.entries(currentMap)) {
    const up = nonNegInt(raw && raw.up);
    const down = nonNegInt(raw && raw.down);
    const prev = prevMap[id] || { up: 0, down: 0 };
    const dUp = up >= prev.up ? up - prev.up : up;
    const dDown = down >= prev.down ? down - prev.down : down;
    deltaUp += dUp;
    deltaDown += dDown;
    if (dUp || dDown || prev.up !== up || prev.down !== down) changed = true;
    nextCounters[id] = { up, down };
  }
  const prevIds = Object.keys(prevMap);
  const nextIds = Object.keys(nextCounters);
  if (prevIds.length !== nextIds.length || nextIds.some((id) => !(id in prevMap))) changed = true;
  if (deltaUp || deltaDown) {
    const bucket = traffic.days[day] || { up: 0, down: 0 };
    traffic.days[day] = { up: bucket.up + deltaUp, down: bucket.down + deltaDown };
  }
  traffic.counters = { at: new Date(now).toISOString(), inbounds: nextCounters };
  return { changed, up: deltaUp, down: deltaDown };
}

/** Builds the daily and weekly series shown in the «آمار» page. */
function buildTrafficStats(rawTraffic, { now = new Date(), days = 14, weeks = 12 } = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const nowMs = at.getTime();
  const traffic = normalizeTrafficState(rawTraffic, at);
  const todayKey = utcDayKey(at);
  const dayCount = Math.max(1, Math.min(90, Math.trunc(Number(days) || 14)));
  const weekCount = Math.max(1, Math.min(26, Math.trunc(Number(weeks) || 12)));

  const daily = [];
  for (let i = dayCount - 1; i >= 0; i -= 1) {
    const key = utcDayKey(new Date(nowMs - i * DAY_MS));
    const bucket = traffic.days[key] || { up: 0, down: 0 };
    daily.push({ date: key, up: bucket.up, down: bucket.down, total: bucket.up + bucket.down });
  }

  // Weekly series: the last `weeks` Monday-based weeks including the current one.
  const thisWeekStart = weekStartKey(todayKey);
  const thisWeekMs = dayKeyToMs(thisWeekStart);
  const dayEntries = Object.entries(traffic.days)
    .map(([key, bucket]) => ({ ms: dayKeyToMs(key), bucket }))
    .filter((entry) => entry.ms !== null);
  const weekly = [];
  for (let i = weekCount - 1; i >= 0; i -= 1) {
    const startKey = utcDayKey(new Date(thisWeekMs - i * 7 * DAY_MS));
    const startMs = dayKeyToMs(startKey);
    const endMs = startMs + 7 * DAY_MS;
    let up = 0;
    let down = 0;
    for (const entry of dayEntries) {
      if (entry.ms >= startMs && entry.ms < endMs) {
        up += entry.bucket.up;
        down += entry.bucket.down;
      }
    }
    weekly.push({ weekStart: startKey, up, down, total: up + down });
  }

  const sumLastDays = (n) => {
    let up = 0;
    let down = 0;
    for (let i = 0; i < n; i += 1) {
      const bucket = traffic.days[utcDayKey(new Date(nowMs - i * DAY_MS))];
      if (bucket) {
        up += bucket.up;
        down += bucket.down;
      }
    }
    return { up, down, total: up + down };
  };
  const todayBucket = traffic.days[todayKey] || { up: 0, down: 0 };
  let allUp = 0;
  let allDown = 0;
  for (const bucket of Object.values(traffic.days)) {
    allUp += bucket.up;
    allDown += bucket.down;
  }
  const trackedDays = Object.keys(traffic.days).sort();

  return {
    generatedAt: at.toISOString(),
    today: todayKey,
    retentionDays: TRAFFIC_RETENTION_DAYS,
    trackedSince: trackedDays[0] || null,
    daily,
    weekly,
    totals: {
      today: { up: todayBucket.up, down: todayBucket.down, total: todayBucket.up + todayBucket.down },
      last7Days: sumLastDays(7),
      last30Days: sumLastDays(30),
      allTime: { up: allUp, down: allDown, total: allUp + allDown },
    },
  };
}

module.exports = {
  TRAFFIC_RETENTION_DAYS,
  defaultTrafficState,
  utcDayKey,
  weekStartKey,
  normalizeTrafficState,
  recordTrafficSample,
  buildTrafficStats,
};
