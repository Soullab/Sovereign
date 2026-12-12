'use strict';

// JARVIS EA stages 1–2 (authorized by Kelly 2026-12-10, "Yes, stages 1–2"; owner record #1913).
// Read-only morning brief and read-only meeting prep.
//
// Pure functions only: no file, network, calendar or GitHub access happens here. The caller
// (scripts/morning-brief.mjs) supplies the text of ~/.jarvis/work/now.md and decisions.md, a
// list of calendar events already read through a read-only path, and issue snapshots.
//
// Hard limits this module keeps:
//   - It never writes anywhere, creates tasks, or records decisions. Recommendations and gaps
//     appear in the brief only.
//   - It never invents context: when nothing in the records matches an event it says so.
//   - It does not read event descriptions or any email; it does not score or rank people.
//   - Facts, proposals and commitments are rendered under separate labels.

const DONE_STATES = new Set(['done']);
const STOPWORDS = new Set([
  'with', 'from', 'this', 'that', 'meeting', 'call', 'sync', 'weekly', 'daily', 'check',
  'catch', 'about', 'review', 'session', 'team', 'chat', 'time', 'zoom', 'google', 'meet',
  'invite', 'busy', 'hold', 'block', 'focus', 'lunch', 'break', 'the', 'and', 'for', 'kelly',
  'soullab', 'jarvis', 'work', 'item', 'items', 'result', 'session', 'yes', 'stays',
]);
const MAX_LINE = 280;

function clip(s, n = MAX_LINE) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// Open `- ` items of now.md, above the `## Earlier` heading, with their state tag.
function parseNowItems(nowMd) {
  const items = [];
  for (const raw of String(nowMd || '').split('\n')) {
    if (/^##\s+Earlier\b/i.test(raw.trim())) break;
    const m = raw.match(/^- \[([^\]]+)\]\s*(.*)$/);
    if (!m) continue;
    const state = m[1].trim().toLowerCase();
    items.push({ state, text: m[2].trim(), open: !DONE_STATES.has(state) });
  }
  return items;
}

function needsKelly(nowMd) {
  return parseNowItems(nowMd).filter((i) => i.state === 'needs kelly');
}

// Lines of decisions.md that are still marked NOT YET RECORDED.
function unrecordedDecisions(decisionsMd) {
  const out = [];
  for (const raw of String(decisionsMd || '').split('\n')) {
    if (!raw.startsWith('- ') || !/NOT YET RECORDED/.test(raw)) continue;
    const m = raw.match(/^- (\d{4}-\d{2}-\d{2})\s*·\s*(.*)$/);
    out.push({ date: m ? m[1] : null, text: (m ? m[2] : raw.slice(2)).trim() });
  }
  return out;
}

// All dated decision entries (used only for meeting-prep matching of last commitments).
function decisionEntries(decisionsMd) {
  const out = [];
  for (const raw of String(decisionsMd || '').split('\n')) {
    const m = raw.match(/^- (\d{4}-\d{2}-\d{2})\s*[·:]\s*(.*)$/);
    if (m) out.push({ date: m[1], text: m[2].trim(), unrecorded: /NOT YET RECORDED/.test(raw) });
  }
  return out;
}

// Issue numbers referenced by open now.md items, plus the owner records always followed.
function linkedIssueNumbers(nowMd, always = [1913]) {
  const nums = new Set(always);
  for (const item of parseNowItems(nowMd)) {
    if (!item.open) continue;
    for (const m of item.text.matchAll(/(?:issues\/|#)(\d{3,5})\b/g)) nums.add(Number(m[1]));
  }
  return [...nums].sort((a, b) => a - b);
}

// Accepts Google Calendar API shape ({items:[{summary,start:{dateTime|date},…}]}) or a plain
// array of {title,start,end,attendees}. Descriptions are deliberately dropped.
function normalizeEvents(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items
    : (raw && Array.isArray(raw.events) ? raw.events : []));
  return list
    .filter((e) => e && e.status !== 'cancelled')
    .map((e) => {
      const start = typeof e.start === 'object' && e.start ? (e.start.dateTime || e.start.date) : e.start;
      const end = typeof e.end === 'object' && e.end ? (e.end.dateTime || e.end.date) : e.end;
      const attendees = (e.attendees || []).map((a) => (typeof a === 'string'
        ? a : (a.displayName || a.name || a.email || ''))).filter(Boolean);
      return {
        title: clip(e.summary || e.title || '(no title)', 160),
        start: start || null,
        end: end || null,
        allDay: Boolean(typeof e.start === 'object' && e.start && e.start.date && !e.start.dateTime),
        location: e.location ? clip(e.location, 120) : null,
        attendees,
      };
    })
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

function keywords(text) {
  const words = String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9'-]{3,}/g) || [];
  // Light stemming: compare the first six letters, so "welcome" matches "welcomed".
  return [...new Set(words.filter((w) => !STOPWORDS.has(w)).map((w) => w.slice(0, 6)))];
}

function issueNumbersIn(text) {
  return [...String(text || '').matchAll(/(?:issues\/|#)(\d{3,5})\b/g)].map((m) => Number(m[1]));
}

// A record matches an event when it shares an issue number with the event title/location (if
// the event names an issue, only that counts), or else at least `minShared` distinctive
// keywords. Matching is literal: no inference about people.
function matches(eventText, recordText, minShared = 2) {
  const evIssues = issueNumbersIn(eventText);
  if (evIssues.length) return issueNumbersIn(recordText).some((n) => evIssues.includes(n));
  const ev = keywords(eventText);
  if (!ev.length) return false;
  const rec = new Set(keywords(recordText));
  const shared = ev.filter((w) => rec.has(w)).length;
  return shared >= Math.min(minShared, ev.length);
}

function prepForEvent(event, { nowMd, decisionsMd, issues = [] }) {
  const evText = [event.title, event.location].filter(Boolean).join(' ');
  const nowItems = parseNowItems(nowMd);
  const openItems = nowItems.filter((i) => i.open && matches(evText, i.text));
  const commitments = decisionEntries(decisionsMd)
    .filter((d) => matches(evText, d.text))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  const records = issues.filter((iss) => matches(evText, `#${iss.number} ${iss.title}`));
  return {
    event,
    records,
    openItems,
    commitments,
    nothingMatched: !openItems.length && !commitments.length && !records.length,
  };
}

function recentIssueMovement(issues, sinceIso) {
  const since = Date.parse(sinceIso);
  return issues
    .filter((iss) => iss && iss.updatedAt && Date.parse(iss.updatedAt) >= since)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// One recommended focus. A proposal only: it is rendered as such and never becomes a task.
function recommendFocus({ needs, unrecorded, preps }) {
  if (needs.length) {
    return { text: clip(needs[0].text, 200), why: `${needs.length} item(s) are waiting on you in the work list; this is the first.` };
  }
  // Only meetings with other people count as unprepared; a solo appointment needs no prep.
  const unprepared = preps.find((p) => !p.event.allDay && p.nothingMatched && p.event.attendees.length);
  if (unprepared) {
    return { text: `Decide what you want from "${unprepared.event.title}"`, why: 'Nothing in JARVIS records matches this meeting, so there is no prepared context for it.' };
  }
  if (unrecorded.length) {
    return { text: `Record or set aside: ${clip(unrecorded[0].text, 160)}`, why: `${unrecorded.length} decision(s) are spoken but not yet recorded; this is the oldest.` };
  }
  return null;
}

// First meaningful line of a comment body: HTML comments and blank lines removed.
function firstLine(body) {
  const lines = String(body || '').replace(/<!--[\s\S]*?-->/g, '').split('\n').map((l) => l.trim());
  return lines.find(Boolean) || '';
}

function fmtTime(iso, tz) {
  if (!iso) return '?';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'all day';
  try {
    return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  } catch { return iso; }
}

function buildBrief({ date, generatedAt, tz = 'UTC', calendar, nowMd, decisionsMd, issues = [], issuesSource, sinceIso }) {
  const events = normalizeEvents(calendar.events);
  const needs = needsKelly(nowMd);
  const unrecorded = unrecordedDecisions(decisionsMd);
  const preps = events.map((e) => prepForEvent(e, { nowMd, decisionsMd, issues }));
  const movement = recentIssueMovement(issues, sinceIso);
  const focus = recommendFocus({ needs, unrecorded, preps });
  return { date, generatedAt, tz, calendar: { source: calendar.source, live: Boolean(calendar.live), blockedReason: calendar.blockedReason || null, warnings: calendar.warnings || [] }, events, needs, unrecorded, preps, movement, issuesSource, focus };
}

function renderBrief(b) {
  const L = [];
  L.push(`# Morning brief — ${b.date}`);
  L.push('');
  L.push(`_Read-only. Generated ${b.generatedAt} (${b.tz}). JARVIS wrote nothing, created no tasks and sent nothing._`);
  L.push('');
  L.push('**Sources**');
  L.push(`- Calendar: ${b.calendar.source}${b.calendar.live ? ' (live, read-only)' : ' (NOT live — fixtures)'}${b.calendar.blockedReason ? ` — ${b.calendar.blockedReason}` : ''}`);
  for (const w of b.calendar.warnings || []) L.push(`  - ⚠ ${w}`);
  L.push('- Work list: ~/.jarvis/work/now.md · Decisions: ~/.jarvis/work/decisions.md');
  L.push(`- Owner issues: ${b.issuesSource}`);
  L.push('');

  L.push('## FACT · Today\'s calendar');
  if (!b.events.length) L.push('- No events found for today in the calendar source above.');
  for (const e of b.events) {
    L.push(`- ${fmtTime(e.start, b.tz)}–${fmtTime(e.end, b.tz)} · ${e.title}${e.attendees.length ? ` · ${e.attendees.length} attendee(s)` : ''}`);
  }
  L.push('');

  L.push('## FACT · Waiting on you (`[needs Kelly]` in the work list)');
  if (!b.needs.length) L.push('- Nothing is marked `[needs Kelly]`.');
  for (const n of b.needs) L.push(`- ${clip(n.text)}`);
  L.push('');

  L.push('## FACT · Decisions spoken but NOT YET RECORDED');
  if (!b.unrecorded.length) L.push('- None.');
  for (const d of b.unrecorded) L.push(`- ${d.date || '(undated)'} · ${clip(d.text, 200)}`);
  L.push('');

  L.push('## FACT · Movement on JARVIS-linked owner issues (since yesterday)');
  if (!b.movement.length) L.push('- No movement found in the issues checked.');
  for (const i of b.movement) {
    L.push(`- #${i.number} ${clip(i.title, 100)} — updated ${i.updatedAt}${i.lastComment ? `: “${clip(i.lastComment, 160)}”` : ''}`);
  }
  L.push('');

  L.push('## PROPOSAL · Recommended focus');
  if (b.focus) {
    L.push(`- **Recommendation (not a commitment, not a task):** ${b.focus.text}`);
    L.push(`  - Why: ${b.focus.why}`);
  } else {
    L.push('- No recommendation: nothing is waiting on you and every meeting has some context.');
  }
  L.push('');

  L.push('## Meeting prep');
  if (!b.preps.length) L.push('- No meetings today.');
  for (const p of b.preps) {
    const e = p.event;
    L.push(`### ${fmtTime(e.start, b.tz)} · ${e.title}`);
    L.push(`- FACT · Attendees: ${e.attendees.length ? e.attendees.join(', ') : 'none listed'}`);
    if (p.nothingMatched) {
      L.push('- **Nothing in JARVIS records matches this meeting.** No context is offered rather than guessed.');
      L.push('');
      continue;
    }
    L.push(`- FACT · Owner records: ${p.records.length ? p.records.map((r) => `#${r.number} ${clip(r.title, 80)}`).join('; ') : 'none matched'}`);
    if (p.openItems.length) {
      L.push('- FACT · Open items:');
      for (const i of p.openItems) L.push(`  - [${i.state}] ${clip(i.text, 200)}`);
    } else {
      L.push('- FACT · Open items: none matched');
    }
    if (p.commitments.length) {
      L.push('- COMMITMENT · Last recorded words (decisions.md, newest first):');
      for (const c of p.commitments) L.push(`  - ${c.date} · ${clip(c.text, 200)}${c.unrecorded ? ' _(not yet recorded)_' : ''}`);
    } else {
      L.push('- COMMITMENT · Last commitments: none matched');
    }
    L.push('');
  }
  return L.join('\n');
}

module.exports = {
  parseNowItems,
  needsKelly,
  unrecordedDecisions,
  decisionEntries,
  linkedIssueNumbers,
  normalizeEvents,
  keywords,
  matches,
  prepForEvent,
  recentIssueMovement,
  firstLine,
  recommendFocus,
  buildBrief,
  renderBrief,
};
