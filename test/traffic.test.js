'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  TRAFFIC_RETENTION_DAYS,
  defaultTrafficState,
  utcDayKey,
  weekStartKey,
  normalizeTrafficState,
  recordTrafficSample,
  buildTrafficStats,
} = require('../src/traffic');
const { createInitialState, normalizeImportedState, ensureStateShape } = require('../src/state');
const { hashPassword } = require('../src/auth');

const NOW = new Date('2026-12-30T12:00:00.000Z'); // Wednesday

test('traffic: default state, UTC day keys and Monday-based week starts', () => {
  assert.equal(TRAFFIC_RETENTION_DAYS, 180);
  assert.deepEqual(defaultTrafficState(), { days: {}, counters: { at: null, inbounds: {} } });
  assert.equal(utcDayKey(NOW), '2026-12-30');
  // Monday 2026-12-28 .. Sunday 2027-01-03 all belong to the week starting Monday 2026-12-28.
  assert.equal(weekStartKey('2026-12-28'), '2026-12-28');
  assert.equal(weekStartKey('2026-12-30'), '2026-12-28');
  assert.equal(weekStartKey('2027-01-03'), '2026-12-28');
  assert.equal(weekStartKey('2027-01-04'), '2027-01-04');
  assert.equal(weekStartKey('bad'), null);
});

test('traffic: normalize keeps 180 days of valid buckets and drops stale, invalid or empty ones', () => {
  const raw = {
    days: {
      '2026-12-30': { up: 10, down: 20 },
      '2026-07-04': { up: 1, down: 2 }, // exactly on the retention boundary (180 days incl. today)
      '2026-07-03': { up: 5, down: 5 }, // too old
      '2027-01-01': { up: 5, down: 5 }, // in the future
      'not-a-day': { up: 5, down: 5 },
      '2026-12-29': { up: 0, down: 0 },
      '2026-12-28': { up: -5, down: '7' },
    },
    counters: { at: '2026-12-30T10:00:00.000Z', inbounds: { a: { up: 5, down: 6 }, b: null, c: { up: -1, down: 'x' } } },
  };
  const traffic = normalizeTrafficState(raw, NOW);
  assert.deepEqual(Object.keys(traffic.days).sort(), ['2026-07-04', '2026-12-28', '2026-12-30']);
  assert.deepEqual(traffic.days['2026-12-30'], { up: 10, down: 20 });
  assert.deepEqual(traffic.days['2026-12-28'], { up: 0, down: 7 });
  assert.equal(traffic.counters.at, '2026-12-30T10:00:00.000Z');
  assert.deepEqual(traffic.counters.inbounds, { a: { up: 5, down: 6 }, c: { up: 0, down: 0 } });
  // Garbage input yields the default shape.
  assert.deepEqual(normalizeTrafficState(null, NOW), defaultTrafficState());
  assert.deepEqual(normalizeTrafficState('nope', NOW), defaultTrafficState());
  // A non-Date `now` is accepted too.
  assert.equal(normalizeTrafficState(raw, '2026-12-30T12:00:00.000Z').days['2026-07-03'], undefined);
});

test('traffic: recordTrafficSample folds cumulative counter deltas and counts restarts as fresh traffic', () => {
  const traffic = defaultTrafficState();
  const t1 = new Date('2026-12-30T08:00:00.000Z');
  let res = recordTrafficSample(traffic, { a: { up: 100, down: 200 } }, t1);
  assert.deepEqual(res, { changed: true, up: 100, down: 200 });
  assert.deepEqual(traffic.days['2026-12-30'], { up: 100, down: 200 });
  assert.deepEqual(traffic.counters, { at: t1.toISOString(), inbounds: { a: { up: 100, down: 200 } } });

  // Unchanged counters: no traffic, no change flag.
  res = recordTrafficSample(traffic, { a: { up: 100, down: 200 } }, new Date('2026-12-30T08:01:00.000Z'));
  assert.deepEqual(res, { changed: false, up: 0, down: 0 });
  assert.deepEqual(traffic.days['2026-12-30'], { up: 100, down: 200 });

  // Growth plus a new inbound.
  res = recordTrafficSample(traffic, { a: { up: 150, down: 260 }, b: { up: 10, down: 20 } }, new Date('2026-12-30T08:02:00.000Z'));
  assert.deepEqual(res, { changed: true, up: 60, down: 80 });
  assert.deepEqual(traffic.days['2026-12-30'], { up: 160, down: 280 });

  // Engine "a" restarted (counter went down) and "b" stopped: both deltas are kept, a restarts at its new value.
  res = recordTrafficSample(traffic, { a: { up: 30, down: 40 } }, new Date('2026-12-30T08:03:00.000Z'));
  assert.deepEqual(res, { changed: true, up: 30, down: 40 });
  assert.deepEqual(traffic.days['2026-12-30'], { up: 190, down: 320 });
  assert.deepEqual(traffic.counters.inbounds, { a: { up: 30, down: 40 } });

  // After UTC midnight the sample lands in the next day's bucket.
  res = recordTrafficSample(traffic, { a: { up: 31, down: 45 } }, new Date('2026-12-31T00:00:10.000Z'));
  assert.deepEqual(res, { changed: true, up: 1, down: 5 });
  assert.deepEqual(traffic.days['2026-12-30'], { up: 190, down: 320 });
  assert.deepEqual(traffic.days['2026-12-31'], { up: 1, down: 5 });
});

test('traffic: buildTrafficStats returns zero-filled daily and weekly series and summary totals', () => {
  const raw = {
    days: {
      '2026-12-30': { up: 100, down: 200 }, // Wed (today)
      '2026-12-29': { up: 50, down: 50 }, // Tue
      '2026-12-28': { up: 10, down: 20 }, // Mon (this week start)
      '2026-12-27': { up: 5, down: 5 }, // Sun (previous week)
      '2026-12-20': { up: 7, down: 3 }, // Sunday of two weeks ago
      '2026-11-01': { up: 1000, down: 2000 }, // older but within retention
      '2026-07-04': { up: 1, down: 1 }, // exactly on the retention boundary (180 days incl. today)
      '2026-07-03': { up: 9, down: 9 }, // outside retention window, dropped by normalize
    },
    counters: { at: null, inbounds: {} },
  };
  const stats = buildTrafficStats(raw, { now: NOW, days: 14, weeks: 3 });
  assert.equal(stats.generatedAt, NOW.toISOString());
  assert.equal(stats.today, '2026-12-30');
  assert.equal(stats.retentionDays, 180);
  assert.equal(stats.trackedSince, '2026-07-04');
  assert.equal(stats.daily.length, 14);
  assert.equal(stats.daily[0].date, '2026-12-17');
  assert.equal(stats.daily[13].date, '2026-12-30');
  assert.deepEqual(stats.daily[13], { date: '2026-12-30', up: 100, down: 200, total: 300 });
  assert.deepEqual(stats.daily.find((d) => d.date === '2026-12-25'), { date: '2026-12-25', up: 0, down: 0, total: 0 });

  // Weekly buckets start on Monday; only stored days are included.
  assert.equal(stats.weekly.length, 3);
  assert.deepEqual(stats.weekly[2], { weekStart: '2026-12-28', up: 160, down: 270, total: 430 });
  assert.deepEqual(stats.weekly[1], { weekStart: '2026-12-21', up: 5, down: 5, total: 10 });
  assert.deepEqual(stats.weekly[0], { weekStart: '2026-12-14', up: 7, down: 3, total: 10 });

  // Summary totals.
  assert.deepEqual(stats.totals.today, { up: 100, down: 200, total: 300 });
  assert.deepEqual(stats.totals.last7Days, { up: 165, down: 275, total: 440 }); // Dec 24..30
  assert.deepEqual(stats.totals.last30Days, { up: 172, down: 278, total: 450 }); // Dec 1..30 (Nov 1 is older than 30 days)
  assert.deepEqual(stats.totals.allTime, { up: 1173, down: 2279, total: 3452 }); // includes Nov 1 and the Jul 4 boundary day
});

test('traffic: buildTrafficStats defaults, clamps ranges and handles empty history', () => {
  const empty = buildTrafficStats(undefined, { now: NOW });
  assert.equal(empty.daily.length, 14);
  assert.equal(empty.weekly.length, 12);
  assert.equal(empty.trackedSince, null);
  assert.equal(empty.totals.allTime.total, 0);
  assert.ok(empty.daily.every((d) => d.up === 0 && d.down === 0 && d.total === 0));
  assert.ok(empty.weekly.every((w) => w.up === 0 && w.down === 0 && w.total === 0));

  assert.equal(buildTrafficStats(undefined, { now: NOW, days: 1, weeks: 1 }).daily.length, 1);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: 500, weeks: 500 }).daily.length, 90);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: 500, weeks: 500 }).weekly.length, 26);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: 0, weeks: 0 }).daily.length, 14);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: 0, weeks: 0 }).weekly.length, 12);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: -3, weeks: -2 }).daily.length, 1);
  assert.equal(buildTrafficStats(undefined, { now: NOW, days: -3, weeks: -2 }).weekly.length, 1);
  // Weekly aggregation spans all seven days of a Monday-based week (e.g. Sunday 2026-12-27 counts in 2026-12-21 week).
  const boundary = buildTrafficStats({ days: { '2027-01-03': { up: 1, down: 2 }, '2027-01-04': { up: 3, down: 4 } } }, {
    now: new Date('2027-01-04T12:00:00.000Z'), days: 2, weeks: 2,
  });
  assert.deepEqual(boundary.weekly[0], { weekStart: '2026-12-28', up: 1, down: 2, total: 3 });
  assert.deepEqual(boundary.weekly[1], { weekStart: '2027-01-04', up: 3, down: 4, total: 7 });
});

test('traffic: state defaults, migration and imported-state normalization include traffic history', () => {
  const initial = createInitialState({
    passwordHash: hashPassword('adminpass1'),
    basePath: '/pg-testpanel',
    panelPort: 8080,
    publicIp: '203.0.113.10',
  });
  assert.deepEqual(initial.traffic, defaultTrafficState());

  // Old states without traffic gain an empty history.
  const legacy = JSON.parse(JSON.stringify(initial));
  delete legacy.traffic;
  const shaped = ensureStateShape(legacy);
  assert.ok(shaped.traffic && typeof shaped.traffic === 'object');
  assert.deepEqual(shaped.traffic, defaultTrafficState());

  // Imported backups normalize traffic (drop stale/invalid buckets) and survive a round trip.
  const current = JSON.parse(JSON.stringify(initial));
  const importedInput = JSON.parse(JSON.stringify(initial));
  importedInput.traffic = {
    days: { '2026-12-30': { up: 4, down: 5 }, 'bad': { up: 1, down: 1 } },
    counters: { at: '2026-12-30T12:00:00.000Z', inbounds: { a: { up: 4, down: 5 } } },
  };
  const imported = normalizeImportedState(importedInput, current);
  assert.deepEqual(Object.keys(imported.traffic.days), ['2026-12-30']);
  assert.deepEqual(imported.traffic.counters.inbounds, { a: { up: 4, down: 5 } });
  const kept = ensureStateShape(JSON.parse(JSON.stringify(imported)));
  assert.deepEqual(kept.traffic.counters.inbounds, { a: { up: 4, down: 5 } });
});
