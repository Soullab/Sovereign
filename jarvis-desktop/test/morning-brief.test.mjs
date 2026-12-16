import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const MB = require('../src/morning-brief.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, 'fixtures', 'morning-brief', f), 'utf8');
const nowMd = fx('now.md');
const decisionsMd = fx('decisions.md');
const events = JSON.parse(fx('events.json'));
const issues = JSON.parse(fx('issues.json'));

function test(name, fn) {
  try { fn(); console.log('PASS', name); }
  catch (e) { console.error('FAIL', name, e); process.exitCode = 1; }
}

function brief(overrides = {}) {
  return MB.buildBrief({
    date: '2026-12-10', generatedAt: '2026-12-10T07:00:00Z', tz: 'UTC',
    calendar: { events, live: false, source: 'events.json', blockedReason: 'fixtures' },
    nowMd, decisionsMd, issues, issuesSource: 'fixture', sinceIso: '2026-12-09T07:00:00Z',
    ...overrides,
  });
}

test('needs-Kelly items come only from open items above ## Earlier', () => {
  const n = MB.needsKelly(nowMd);
  assert.equal(n.length, 1);
  assert.match(n[0].text, /Studio Field release plan/);
});

test('only NOT YET RECORDED decisions are listed as unrecorded', () => {
  const u = MB.unrecordedDecisions(decisionsMd);
  assert.deepEqual(u.map((d) => d.date), ['2026-12-06']);
});

test('linked issues: #1913 always, plus issues named in open items only', () => {
  assert.deepEqual(MB.linkedIssueNumbers(nowMd), [1913, 2422, 2642]);
});

test('events: Google shape normalized, cancelled dropped, sorted, descriptions never kept', () => {
  const e = MB.normalizeEvents(events);
  assert.deepEqual(e.map((x) => x.title), ['Dentist', 'Studio Field #2642 review', 'Dream Team Co-Lab welcome']);
  assert.ok(!JSON.stringify(e).includes('PRIVATE TEXT'));
  assert.deepEqual(e[2].attendees, ['Alex Example', 'sam@example.org']);
});

test('meeting prep matches by issue number and by shared keywords', () => {
  const b = brief();
  const field = b.preps.find((p) => p.event.title.startsWith('Studio Field'));
  assert.equal(field.nothingMatched, false);
  assert.deepEqual(field.records.map((r) => r.number), [2642]);
  assert.equal(field.openItems[0].state, 'needs kelly');
  const colab = b.preps.find((p) => p.event.title.startsWith('Dream Team'));
  assert.equal(colab.nothingMatched, false);
  assert.match(colab.commitments[0].text, /Co-Lab is the home/);
});

test('nothing matched is said plainly, never invented', () => {
  const b = brief();
  const dentist = b.preps.find((p) => p.event.title === 'Dentist');
  assert.equal(dentist.nothingMatched, true);
  const md = MB.renderBrief(b);
  assert.match(md, /### 09:00 · Dentist\n- FACT · Attendees: none listed\n- \*\*Nothing in JARVIS records matches this meeting\.\*\*/);
});

test('recent movement only includes issues updated since the cutoff', () => {
  assert.deepEqual(brief().movement.map((i) => i.number), [1913, 2642]);
});

test('focus is one recommendation, labelled as a proposal', () => {
  const md = MB.renderBrief(brief());
  assert.equal((md.match(/Recommendation \(not a commitment, not a task\)/g) || []).length, 1);
  assert.match(md, /## PROPOSAL · Recommended focus/);
});

test('focus falls back to an unprepared meeting with people, then to an unrecorded decision', () => {
  const noNeeds = nowMd.replace('[needs Kelly] Approve', '[ready] Approve');
  // Dentist has no attendees: a solo appointment is never called unprepared.
  assert.match(brief({ nowMd: noNeeds }).focus.text, /Record or set aside/);
  const withStranger = { items: [...events.items, { summary: 'Quarterly accountant', start: { dateTime: '2026-12-10T18:00:00Z' }, end: { dateTime: '2026-12-10T19:00:00Z' }, attendees: ['a@example.org'] }] };
  assert.match(brief({ nowMd: noNeeds, calendar: { events: withStranger, live: false, source: 'x' } }).focus.text, /Quarterly accountant/);
});

test('an event naming an issue matches on that issue number only', () => {
  assert.equal(MB.matches('Studio Field #2642 review', 'Studio Field direction for the Writer studio field'), false);
  assert.equal(MB.matches('Studio Field #2642 review', 'PR #2642 ready'), true);
  assert.equal(MB.matches('Dream Team welcome', 'Dream Team members felt welcomed'), true);
});

test('last comment line drops HTML comments and blank lines', () => {
  assert.equal(MB.firstLine('<!-- covenant-gates-bot -->\n\n**Gate result** passed'), '**Gate result** passed');
  assert.equal(MB.firstLine(''), '');
});

test('facts, proposals and commitments are labelled apart; fixtures are declared', () => {
  const md = MB.renderBrief(brief());
  for (const h of ['## FACT · Today', '## FACT · Waiting on you', '## FACT · Decisions spoken', '## FACT · Movement', '## PROPOSAL', 'COMMITMENT · Last recorded words']) {
    assert.ok(md.includes(h), h);
  }
  assert.match(md, /NOT live — fixtures/);
  assert.match(md, /JARVIS wrote nothing, created no tasks and sent nothing/);
});

test('module is pure: no fs, child_process, network or calendar write paths', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'morning-brief.js'), 'utf8');
  for (const bad of ["require('fs')", "require('node:fs')", 'child_process', 'fetch(', 'http', 'insert', 'createEvent']) {
    assert.ok(!src.includes(bad), bad);
  }
});
