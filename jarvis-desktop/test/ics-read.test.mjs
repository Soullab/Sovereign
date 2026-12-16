import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ICS = require('../src/ics-read.js');
const MB = require('../src/morning-brief.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const ics = fs.readFileSync(path.join(here, 'fixtures', 'morning-brief', 'calendar.ics'), 'utf8');
const TZ = 'America/New_York';

function test(name, fn) {
  try { fn(); console.log('PASS', name); }
  catch (e) { console.error('FAIL', name, e); process.exitCode = 1; }
}

const day = ICS.eventsForDay(ics, '2026-12-11', TZ);
const titles = day.events.map((e) => e.title).sort();

test('the day holds exactly the expected events', () => {
  assert.deepEqual(titles, ['Dream Team Co-Lab welcome', 'Holiday party', 'Moved meeting (moved to 4pm)', 'Weekly Studio Field #2642 check-in']);
});

test('TZID times convert to UTC (EST, -05:00)', () => {
  const e = day.events.find((x) => x.title === 'Dream Team Co-Lab welcome');
  assert.equal(e.start.dateTime, '2026-12-11T16:00:00.000Z');
  assert.equal(e.end.dateTime, '2026-12-11T16:45:00.000Z');
});

test('weekly rule begun in summer keeps 15:00 local after DST ends', () => {
  const e = day.events.find((x) => x.title.startsWith('Weekly'));
  assert.equal(e.start.dateTime, '2026-12-11T20:00:00.000Z');
});

test('COUNT ends a daily rule; EXDATE skips; RECURRENCE-ID replaces; cancelled dropped', () => {
  assert.ok(!titles.includes('Daily standup'));
  assert.ok(!titles.includes('Skipped today'));
  assert.ok(!titles.includes('Moved meeting'));
  assert.ok(!titles.includes('Cancelled thing'));
  assert.equal(day.events.find((x) => x.title.startsWith('Moved')).start.dateTime, '2026-12-11T21:00:00.000Z');
});

test('daily rule is present inside its COUNT', () => {
  const d3 = ICS.eventsForDay(ics, '2026-12-03', TZ);
  assert.ok(d3.events.some((e) => e.title === 'Daily standup'));
});

test('unsupported rules are reported, not silently dropped', () => {
  assert.deepEqual(day.unsupportedRules, ['Anniversary']);
});

test('attendees: CN preferred, else address; description never read', () => {
  const e = day.events.find((x) => x.title === 'Dream Team Co-Lab welcome');
  assert.deepEqual(e.attendees, ['Alex Example', 'sam@example.org']);
  assert.ok(!JSON.stringify(day).includes('PRIVATE TEXT'));
});

test('output feeds normalizeEvents and marks all-day events', () => {
  const n = MB.normalizeEvents(day.events);
  assert.equal(n.length, 4);
  assert.equal(n.find((x) => x.title === 'Holiday party').allDay, true);
});

test('reader is pure: no fs, network or child_process', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'ics-read.js'), 'utf8');
  for (const bad of ["require('fs')", "require('node:fs')", 'child_process', 'fetch(', 'http']) assert.ok(!src.includes(bad), bad);
});
