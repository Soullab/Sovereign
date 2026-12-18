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

const MAX_LINES = 200;
const DEFAULT_LINES = 60;
const MAX_BYTES = 2_000_000;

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
