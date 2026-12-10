#!/usr/bin/env node
// Read-only morning brief + meeting prep (JARVIS EA stages 1–2, owner record #1913).
//
//   node jarvis-desktop/scripts/morning-brief.mjs --events <events.json> [--calendar-live]
//        [--calendar-source "<label>"] [--date YYYY-MM-DD] [--tz Europe/London]
//        [--issues <issues.json> | --no-github] [--work-dir ~/.jarvis/work] [--out <file.md>]
//
// Calendar: this script never reaches a calendar itself. It reads a JSON file of today's events
// that was produced by a read-only path (e.g. the Google Calendar connector's list output).
// Without --calendar-live the brief says the events are fixtures, not live.
// GitHub: `gh issue view` only (read). Nothing is posted, created or written except --out.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MB = require('../src/morning-brief.js');

function arg(name, def = null) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : def;
}
const flag = (name) => process.argv.includes(name);

const workDir = arg('--work-dir', path.join(os.homedir(), '.jarvis', 'work'));
const tz = arg('--tz', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
const now = new Date();
const date = arg('--date', now.toLocaleDateString('en-CA', { timeZone: tz }));
const sinceIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
const repo = arg('--repo', 'Soullab/Sovereign');

const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
const nowMd = read(path.join(workDir, 'now.md'));
const decisionsMd = read(path.join(workDir, 'decisions.md'));

const eventsPath = arg('--events');
const calendar = eventsPath
  ? { events: JSON.parse(fs.readFileSync(eventsPath, 'utf8')), live: flag('--calendar-live'),
      source: arg('--calendar-source', path.basename(eventsPath)),
      blockedReason: flag('--calendar-live') ? null : arg('--calendar-blocked', 'no live read-only calendar path is wired yet') }
  : { events: [], live: false, source: 'none', blockedReason: 'no events file given' };

let issues = [];
let issuesSource;
if (arg('--issues')) {
  issues = JSON.parse(fs.readFileSync(arg('--issues'), 'utf8'));
  issuesSource = `snapshot file ${path.basename(arg('--issues'))}`;
} else if (flag('--no-github')) {
  issuesSource = 'not checked (--no-github)';
} else {
  const nums = MB.linkedIssueNumbers(nowMd);
  const failed = [];
  for (const n of nums) {
    try {
      const out = execFileSync('gh', ['issue', 'view', String(n), '--repo', repo, '--json',
        'number,title,state,updatedAt,comments', '--jq',
        '{number,title,state,updatedAt,lastBody:(.comments[-1].body // "")}'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
      const { lastBody, ...iss } = JSON.parse(out);
      issues.push({ ...iss, lastComment: MB.firstLine(lastBody) });
    } catch { failed.push(n); }
  }
  issuesSource = `gh issue view (read-only), ${repo}: ${nums.map((n) => `#${n}`).join(', ')}${failed.length ? ` — could not read ${failed.map((n) => `#${n}`).join(', ')}` : ''}`;
}

const brief = MB.buildBrief({ date, generatedAt: now.toISOString(), tz, calendar, nowMd, decisionsMd, issues, issuesSource, sinceIso });
const md = MB.renderBrief(brief);
const out = arg('--out');
if (out) { fs.writeFileSync(out, md); console.log(`wrote ${out}`); } else { process.stdout.write(`${md}\n`); }
