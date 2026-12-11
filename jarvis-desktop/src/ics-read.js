'use strict';

// Read-only iCalendar (.ics) reader for the morning brief (EA stages 1–2, #1913).
// Pure: takes the text of a calendar feed and a day, returns that day's events in the shape
// morning-brief.normalizeEvents() accepts. No network, no file access, no writes.
//
// Supports: line unfolding; DTSTART/DTEND as UTC, TZID local time, floating, or DATE;
// SUMMARY, LOCATION, ATTENDEE (CN or address), STATUS:CANCELLED; recurrence with
// RRULE FREQ=DAILY|WEEKLY|MONTHLY (INTERVAL, COUNT, UNTIL, BYDAY for weekly), EXDATE and
// RECURRENCE-ID overrides. A rule outside that set is reported, never silently dropped.
// DESCRIPTION is never read.

const DAY_MS = 86400000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function unfold(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return String(v || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
}

// Offset in ms of `tz` at the given UTC instant.
function tzOffset(utcMs, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

// Wall-clock time in `tz` → UTC ms (two passes handle DST edges).
function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let utc = guess - tzOffset(guess, tz);
  utc = guess - tzOffset(utc, tz);
  return utc;
}

function localParts(ms, tz) {
  const off = tzOffset(ms, tz);
  const t = new Date(ms + off);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() };
}

function validTz(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

// Parse a DTSTART/DTEND/EXDATE/RECURRENCE-ID value. Returns { ms, date: 'YYYY-MM-DD'|null }.
function parseDate(value, params, defaultTz) {
  const m = String(value).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || params.VALUE === 'DATE') {
    return { ms: Date.UTC(+y, +mo - 1, +d), date: `${y}-${mo}-${d}` };
  }
  if (z) {
    const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
    return { ms, date: null, tz: defaultTz, local: localParts(ms, defaultTz) };
  }
  const tz = params.TZID && validTz(params.TZID) ? params.TZID : defaultTz;
  return { ms: zonedToUtc(+y, +mo, +d, +h, +mi, +s, tz), date: null, tz, local: { y: +y, mo: +mo, d: +d, h: +h, mi: +mi, s: +s } };
}

function parseLine(line) {
  const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [name, ...rawParams] = head.split(';');
  const params = {};
  for (const p of rawParams) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

function parseVevents(text, defaultTz) {
  const events = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    if (line === 'BEGIN:VEVENT') { cur = { attendees: [], exdates: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const p = parseLine(line);
    if (!p) continue;
    switch (p.name) {
      case 'UID': cur.uid = p.value; break;
      case 'SUMMARY': cur.title = unescapeText(p.value); break;
      case 'LOCATION': cur.location = unescapeText(p.value); break;
      case 'STATUS': cur.status = p.value.toUpperCase(); break;
      case 'DTSTART': cur.start = parseDate(p.value, p.params, defaultTz); break;
      case 'DTEND': cur.end = parseDate(p.value, p.params, defaultTz); break;
      case 'RRULE': cur.rrule = p.value; break;
      case 'RECURRENCE-ID': cur.recurrenceId = parseDate(p.value, p.params, defaultTz); break;
      case 'EXDATE':
        for (const v of p.value.split(',')) { const d = parseDate(v, p.params, defaultTz); if (d) cur.exdates.push(d.ms); }
        break;
      case 'ATTENDEE': {
        const who = p.params.CN || p.value.replace(/^mailto:/i, '');
        if (who) cur.attendees.push(unescapeText(who));
        break;
      }
      default: break;
    }
    // DESCRIPTION and every other property are deliberately ignored.
  }
  return events;
}

function parseRule(rrule) {
  const r = {};
  for (const part of String(rrule).split(';')) {
    const [k, v] = part.split('=');
    if (k && v) r[k.toUpperCase()] = v;
  }
  return r;
}

// Does a recurring event occur on local date `target` ({y,mo,d}, in the event's own zone)?
// Steps through local calendar dates from DTSTART, so DST and late-evening times stay right.
// Returns { startMs|null, unsupported }.
function occursOn(ev, target) {
  const r = parseRule(ev.rrule);
  const freq = r.FREQ;
  const interval = Math.max(1, parseInt(r.INTERVAL || '1', 10));
  const count = r.COUNT ? parseInt(r.COUNT, 10) : Infinity;
  const until = r.UNTIL ? (parseDate(r.UNTIL, {}, 'UTC') || {}).ms : Infinity;
  const supported = ['DAILY', 'WEEKLY', 'MONTHLY'].includes(freq)
    && !r.BYSETPOS && !r.BYMONTH && !r.BYYEARDAY && !r.BYWEEKNO && !r.BYHOUR
    && !(freq === 'MONTHLY' && (r.BYDAY || r.BYMONTHDAY));
  if (!supported) return { startMs: null, unsupported: true };

  const st = ev.start;
  const L = st.date ? { y: +st.date.slice(0, 4), mo: +st.date.slice(5, 7), d: +st.date.slice(8, 10), h: 0, mi: 0, s: 0 } : st.local;
  const tz = st.tz || 'UTC';
  const dayNum = (y, mo, d) => Math.floor(Date.UTC(y, mo - 1, d) / DAY_MS);
  const s0 = dayNum(L.y, L.mo, L.d);
  const t0 = dayNum(target.y, target.mo, target.d);
  if (t0 < s0 || t0 - s0 > 20000) return { startMs: null, unsupported: false };
  const days = r.BYDAY ? r.BYDAY.split(',').map((x) => WEEKDAYS.indexOf(x.slice(-2))).filter((x) => x >= 0) : null;
  const weekOf = (n) => Math.floor((n + 4) / 7); // weeks starting Sunday (day 0 = Thursday)
  const matches = (n) => {
    const dt = new Date(n * DAY_MS);
    if (freq === 'DAILY') return (n - s0) % interval === 0;
    if (freq === 'WEEKLY') {
      const wd = dt.getUTCDay();
      return (days || [new Date(s0 * DAY_MS).getUTCDay()]).includes(wd) && (weekOf(n) - weekOf(s0)) % interval === 0;
    }
    const months = (dt.getUTCFullYear() - L.y) * 12 + (dt.getUTCMonth() + 1 - L.mo);
    return dt.getUTCDate() === L.d && months % interval === 0;
  };
  const startOf = (n) => {
    const dt = new Date(n * DAY_MS);
    return st.date ? n * DAY_MS : zonedToUtc(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), L.h, L.mi, L.s, tz);
  };
  let k = 0;
  for (let n = s0; n <= t0; n += 1) {
    if (!matches(n)) continue;
    const ms = startOf(n);
    if (ms > until) return { startMs: null, unsupported: false };
    k += 1;
    if (k > count) return { startMs: null, unsupported: false };
    if (n === t0) return { startMs: ms, unsupported: false };
  }
  return { startMs: null, unsupported: false };
}

function iso(ms, date) {
  return date || new Date(ms).toISOString();
}

// Events of `day` (YYYY-MM-DD) in time zone `tz`. Returns { events, unsupportedRules }.
function eventsForDay(icsText, day, tz) {
  const [y, mo, d] = day.split('-').map(Number);
  const from = zonedToUtc(y, mo, d, 0, 0, 0, tz);
  const to = zonedToUtc(y, mo, d + 1, 0, 0, 0, tz);
  const all = parseVevents(icsText, tz).filter((e) => e.start);

  const overrides = new Map();
  for (const e of all) if (e.recurrenceId) overrides.set(`${e.uid}|${e.recurrenceId.ms}`, e);

  const out = [];
  const unsupported = [];
  const add = (e, startMs) => {
    if (e.status === 'CANCELLED') return;
    const dur = e.end ? e.end.ms - e.start.ms : (e.start.date ? DAY_MS : 0);
    const allDay = Boolean(e.start.date);
    const startIso = allDay ? new Date(startMs).toISOString().slice(0, 10) : iso(startMs);
    const endIso = allDay ? new Date(startMs + dur).toISOString().slice(0, 10) : iso(startMs + dur);
    out.push({
      title: e.title || '(no title)',
      start: allDay ? { date: startIso } : { dateTime: startIso },
      end: allDay ? { date: endIso } : { dateTime: endIso },
      location: e.location || null,
      attendees: e.attendees,
    });
  };
  const inDay = (e, startMs) => {
    if (e.start.date) return e.start.date === day || (startMs <= Date.UTC(y, mo - 1, d) && startMs + ((e.end && e.end.ms - e.start.ms) || DAY_MS) > Date.UTC(y, mo - 1, d));
    const end = startMs + (e.end ? e.end.ms - e.start.ms : 0);
    return startMs < to && (end > from || startMs >= from);
  };

  for (const e of all) {
    if (e.recurrenceId) {
      if (inDay(e, e.start.ms)) add(e, e.start.ms);
      continue;
    }
    if (!e.rrule) {
      if (inDay(e, e.start.ms)) add(e, e.start.ms);
      continue;
    }
    const evTz = e.start.tz || tz;
    const targets = [localParts(from, evTz), localParts(from - DAY_MS, evTz)];
    if (e.start.date) targets.splice(0, 2, { y, mo, d });
    const starts = [];
    let bad = false;
    for (const t of targets) {
      const o = occursOn(e, t);
      if (o.unsupported) { bad = true; break; }
      if (o.startMs !== null) starts.push(o.startMs);
    }
    if (bad) { unsupported.push(e.title || '(no title)'); continue; }
    for (const ms of starts) {
      if (e.exdates.includes(ms)) continue;
      if (overrides.has(`${e.uid}|${ms}`)) continue;
      if (inDay(e, ms)) add(e, ms);
    }
  }
  return { events: out, unsupportedRules: unsupported };
}

module.exports = { unfold, parseVevents, eventsForDay, zonedToUtc, occursOn };
