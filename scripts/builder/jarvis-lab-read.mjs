#!/usr/bin/env node
/**
 * JARVIS LAB — reading.
 *
 * WHY THIS IS NOT IN deterministic.mjs
 *   That file is the governed capability contract, carrying the D1–D6 rulings
 *   and a requirement that schema objects stay byte-identical. Adding to it is
 *   a governance act. This is the conversational layer's own read capability,
 *   declared here, same boundary as the lab's transport.
 *
 * WHY IT EXISTS AT ALL
 *   Observed 2026-12-18. Asked why a member's speech went missing, the model
 *   searched correctly — transcript, silence, threshold, discard, filter — then
 *   looked for the voice, speech and audio files, and ran out of steps. It had
 *   found the right neighbourhood and had no way to look inside: grep returns
 *   matching lines and find_file returns paths, and nothing opens a file. An
 *   investigator that cannot read cannot diagnose.
 *
 * READ-ONLY BY CONSTRUCTION. Resolves inside the repository or refuses; opens
 * no directory, follows nothing out, writes nothing, bounds what it returns.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MAX_LINES = 200;
const DEFAULT_LINES = 60;
const MAX_BYTES = 2_000_000;
const MAX_SURVEY = 60;
const DEFAULT_SURVEY = 20;

export const LAB_CAPABILITIES = Object.freeze({
  'lab.read_file': {
    args: {
      path: { type: 'string', required: true, maxLength: 400 },
      around: { type: 'string', required: false, maxLength: 200 },
      line: { type: 'number', required: false, min: 1, max: 1_000_000, integer: true },
      lines: { type: 'number', required: false, min: 10, max: MAX_LINES, integer: true },
    },
    description: 'Read a file, optionally centred on a line number or a literal string. Returns numbered lines.',
    handler: readFile,
  },
  'lab.survey': {
    args: {
      pattern: { type: 'string', required: true, maxLength: 1000 },
      limit: { type: 'number', required: false, min: 1, max: MAX_SURVEY, integer: true },
    },
    description:
      'Count a pattern across the whole repository and rank the files that carry it most. '
      + 'Says how many matches exist in total. Use this FIRST on any broad word, then read the top file.',
    handler: survey,
  },
});

function contain(repo, p) {
  const root = path.resolve(repo);
  const full = path.resolve(root, p);
  // `${root}${sep}` and not `root`, so a sibling directory whose name merely
  // starts with the repo's name cannot pass.
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error(`path resolves outside the repository: ${p}`);
  }
  return full;
}

function readFile(args, repo) {
  const full = contain(repo, args.path);

  let st;
  try { st = fs.statSync(full); }
  catch { throw new Error(`no such file: ${args.path}`); }
  if (st.isDirectory()) throw new Error(`${args.path} is a directory, not a file`);
  if (st.size > MAX_BYTES) throw new Error(`${args.path} is ${Math.round(st.size / 1e6)}MB — too large to read`);

  const raw = fs.readFileSync(full, 'utf8');
  // A NUL in the first stretch means binary; returning it would flood the
  // model's context with noise it cannot use.
  if (raw.slice(0, 4000).includes('\0')) throw new Error(`${args.path} looks like a binary file`);

  const all = raw.split('\n');
  const want = Math.min(args.lines ?? DEFAULT_LINES, MAX_LINES);

  let centre = null;
  if (args.around) {
    const needle = args.around.toLowerCase();
    const hit = all.findIndex((l) => l.toLowerCase().includes(needle));
    if (hit === -1) {
      return {
        exit_code: 0,
        stdout: `${args.path} has ${all.length} lines, but none contain ${JSON.stringify(args.around)}. `
          + 'Read it without `around`, or search for a different string.',
      };
    }
    centre = hit;
  } else if (args.line) {
    centre = Math.min(args.line - 1, all.length - 1);
  }

  const from = centre === null ? 0 : Math.max(0, centre - Math.floor(want / 2));
  const to = Math.min(all.length, from + want);
  const body = all.slice(from, to)
    .map((l, i) => `${String(from + i + 1).padStart(5)}  ${l}`)
    .join('\n');

  const head = `${args.path} — lines ${from + 1}-${to} of ${all.length}`;
  const tail = to < all.length || from > 0
    ? `\n\n[${all.length - (to - from)} further lines not shown; read again with line: or around: to move]`
    : '';
  return { exit_code: 0, stdout: `${head}\n\n${body}${tail}` };
}

/**
 * WHY SURVEY EXISTS
 *   Observed 2026-12-18, second clean run. Asked why a member's speech went
 *   missing, the model's FIRST call was `repo.grep {pattern: "transcript"}` —
 *   exactly right. At that commit the pattern has 4,451 matches in 312 files,
 *   and `boundRecords` returns the first 200 lines in path order and says
 *   nothing about the 4,251 it dropped. Path order starts at `app/` and
 *   `database/`, so the model read 200 lines of unrelated noise and reasonably
 *   concluded the mechanism was elsewhere. A correct search was indistinguish-
 *   able from a failed one.
 *
 *   The governed contract pins repo.grep's shape, so this does not touch it.
 *   Survey answers the question truncation silently refuses: HOW BIG is this,
 *   and WHERE is it concentrated. At that same commit, `silence` ranks
 *   components/voice/ContinuousConversation.tsx first and `transcript` ranks it
 *   third — the defect's own file, one call from the model's first instinct.
 *
 *   Same class as the hanging fixture, the apparatus with no caller, the gate
 *   blind to its own sensor, the unawaited check() and the empty reply printed
 *   as blank lines: A MECHANISM WHOSE NEGATIVE RESULT IS SILENT. Here the
 *   silence dresses as a result, which is worse.
 */
function survey(args, repo) {
  const limit = Math.min(args.limit ?? DEFAULT_SURVEY, MAX_SURVEY);
  // Same pattern language as the governed repo.grep — POSIX BRE — so that a
  // file this ranks can be grepped with the identical expression.
  const cmd = ['grep', '--basic-regexp', '-r', '--count', '--null', args.pattern, '.'];

  let output;
  try {
    output = execFileSync('git', cmd, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    // Exit 1 is git grep's "no matches" — a real zero result, not a failure.
    if (err.status === 1) {
      return {
        exit_code: 0,
        stdout: `No file matches ${JSON.stringify(args.pattern)}. `
          + 'The pattern language is POSIX basic regular expressions, so `a.*b` is two words on ONE line — '
          + 'usually zero. Try a single word.',
      };
    }
    throw err;
  }

  const rows = [];
  let total = 0;
  for (const line of String(output).split('\n')) {
    if (!line) continue;
    const nul = line.lastIndexOf('\0');
    if (nul === -1) continue;
    const file = line.slice(0, nul).replace(/^\.\//, '');
    const count = Number(line.slice(nul + 1));
    if (!Number.isFinite(count)) continue;
    rows.push({ file, count });
    total += count;
  }
  if (rows.length === 0) {
    return { exit_code: 0, stdout: `No file matches ${JSON.stringify(args.pattern)}.` };
  }

  rows.sort((a, b) => (b.count - a.count) || a.file.localeCompare(b.file));
  const shown = rows.slice(0, limit);
  const width = String(shown[0].count).length;

  const head = `${JSON.stringify(args.pattern)} — ${total} match${total === 1 ? '' : 'es'} `
    + `in ${rows.length} file${rows.length === 1 ? '' : 's'}.`;
  const body = shown
    .map((r) => `  ${String(r.count).padStart(width)}  ${r.file}`)
    .join('\n');
  const tail = rows.length > shown.length
    ? `\n\n[${rows.length - shown.length} further files not shown. `
      + 'Open one of the above with lab.read_file — ranking is by match count, not by relevance.]'
    : '\n\n[Open one of the above with lab.read_file.]';

  return { exit_code: 0, stdout: `${head}\n\n${body}${tail}` };
}

/** Same validation shape and error wording as the governed contract's. */
export function validateLabArgs(name, args) {
  const cap = LAB_CAPABILITIES[name];
  if (!cap) throw new Error(`Unknown capability: ${name}`);
  const out = {};
  for (const [arg, s] of Object.entries(cap.args)) {
    const v = args[arg];
    if (s.required && (v === undefined || v === null)) throw new Error(`Missing required argument: ${arg}`);
    if (v === undefined || v === null) continue;
    if (s.type === 'string') {
      if (typeof v !== 'string') throw new Error(`Argument ${arg} must be a string`);
      if (v.length > (s.maxLength ?? 1000)) throw new Error(`Argument ${arg} exceeds maximum length`);
    } else if (s.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Argument ${arg} must be a number`);
      if (s.integer && !Number.isInteger(v)) throw new Error(`Argument ${arg} must be an integer`);
      if (s.min !== undefined && v < s.min) throw new Error(`Argument ${arg} must be at least ${s.min}`);
      if (s.max !== undefined && v > s.max) throw new Error(`Argument ${arg} must be at most ${s.max}`);
    }
    out[arg] = v;
  }
  for (const arg of Object.keys(args)) {
    if (!cap.args[arg]) throw new Error(`Unexpected argument: ${arg}`);
  }
  return out;
}

export function runLabCapability(name, args, repo) {
  const cap = LAB_CAPABILITIES[name];
  if (!cap) throw new Error(`Unknown capability: ${name}`);
  return cap.handler(validateLabArgs(name, args ?? {}), repo);
}
