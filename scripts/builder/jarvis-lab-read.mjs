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
const MAX_MAP_ENTRIES = 120;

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

/**
 * Which lines are comment, and which are code.
 *
 * WHY A READER NEEDS TO KNOW
 *   Observed 2026-12-18 across two different models, both failing the same way:
 *   one contradicted a live comment stating the function's premise, the other
 *   read a past-tense repair note ("every successful transcription WAS read as
 *   blank") as a live bug while quoting the fixed code directly beneath it.
 *   A comment states intent or history. The code states behaviour. A reader
 *   that renders them identically invites exactly that confusion.
 *
 * Deliberately crude and deliberately labelled as advisory: prefix comment
 * markers plus `/* ... *\/` block tracking. It is a hint about where to look,
 * never an authority about what a line means.
 */
function commentMask(all) {
  const mask = new Array(all.length).fill(false);
  let inBlock = false;
  for (let i = 0; i < all.length; i++) {
    const t = all[i].trim();
    if (inBlock) {
      mask[i] = true;
      if (t.includes('*/')) inBlock = false;
      continue;
    }
    if (t.startsWith('/*')) {
      mask[i] = true;
      if (!t.includes('*/')) inBlock = true;
      continue;
    }
    mask[i] = t.startsWith('//') || t.startsWith('*') || t.startsWith('#') || t.startsWith('--');
  }
  return mask;
}

const STRUCTURE_PATTERNS = [
  // Declarations — the things a reader is usually looking for.
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+[A-Za-z_$][\w$]*/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]*)?=\s*(?:async\s*)?(?:\(|function|class)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+[A-Z][\w$]*\s*(?::|=)\s*(?:\{|\[|Object\.freeze)/,
  // Test and spec structure.
  /^\s*(?:describe|it|test|suite)\s*\(/,
  // Markdown headings, for docs and canon.
  /^#{1,6}\s+\S/,
  // SQL.
  /^\s*(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX|TYPE|VIEW|FUNCTION)/i,
];

/** Section banners: a comment that is clearly a divider or a labelled check. */
const BANNER_PATTERNS = [
  /^\s*(?:\/\/|\*|#)\s*[─=—-]{3,}/,
  /^\s*\/\/\s*(?:Check|Step|Guard|Phase|Stage|Case)\s*\d*\s*[:.—-]/i,
  /^\s*\/\/\s*[A-Z][A-Z \t]{6,}$/,
];

function structureOf(all) {
  const mask = commentMask(all);
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (!line.trim()) continue;
    const isBanner = BANNER_PATTERNS.some((re) => re.test(line));
    if (isBanner) { out.push({ line: i + 1, text: line.trim(), kind: 'section' }); continue; }
    if (mask[i]) continue;                        // other comments are not structure
    if (STRUCTURE_PATTERNS.some((re) => re.test(line))) {
      out.push({ line: i + 1, text: line.trim().replace(/\s*\{\s*$/, ''), kind: 'decl' });
    }
  }
  return out;
}

/**
 * Where an anchor occurs, ranked by how CONCENTRATED it is and whether it is
 * code.
 *
 * WHY NOT THE FIRST MATCH
 *   Observed 2026-12-18: `around: "transcript"` in a 4,677-line file landed on
 *   line 60-ish, because the first occurrence of a common word in a large file
 *   is an import or a leading comment — never the mechanism. The model read the
 *   top of the file, twice, and concluded it had read the file. The defect was
 *   at line 2395.
 */
function rankOccurrences(all, needle, window) {
  const mask = commentMask(all);
  const hits = [];
  const n = needle.toLowerCase();
  for (let i = 0; i < all.length; i++) {
    if (all[i].toLowerCase().includes(n)) hits.push({ idx: i, comment: mask[i] });
  }
  if (hits.length === 0) return { hits, ranked: [] };
  const half = Math.max(10, Math.floor(window / 2));
  const ranked = hits
    .map((h) => ({
      ...h,
      density: hits.filter((o) => Math.abs(o.idx - h.idx) <= half).length,
    }))
    // Code before comment, then concentration, then earliest.
    .sort((a, b) =>
      (Number(a.comment) - Number(b.comment))
      || (b.density - a.density)
      || (a.idx - b.idx));
  return { hits, ranked };
}

function numbered(all, from, to) {
  return all.slice(from, to)
    .map((l, i) => `${String(from + i + 1).padStart(5)}  ${l}`)
    .join('\n');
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
  const anchored = Boolean(args.around) || Boolean(args.line);

  // ── UNANCHORED, AND TOO BIG TO SHOW ───────────────────────────────────────
  // Returning the first 60 lines of a 4,677-line file and calling it the file
  // is the truncation defect again: a 1.3% sample presented as the contents.
  // A map of what is IN the file is the honest answer to "read this file", and
  // it is the thing that makes a second, aimed read possible.
  if (!anchored && all.length > MAX_LINES && args.lines === undefined) {
    const entries = structureOf(all);
    if (entries.length >= 3) {
      const shown = entries.slice(0, MAX_MAP_ENTRIES);
      const width = String(shown[shown.length - 1].line).length;
      const body = shown
        .map((e) => `  ${String(e.line).padStart(width)}  ${clipLine(e.text, 110)}`)
        .join('\n');
      const omitted = entries.length - shown.length;
      return {
        exit_code: 0,
        stdout: `${args.path} — ${all.length} lines. This is its STRUCTURE, not its contents:\n\n${body}\n\n`
          + (omitted > 0 ? `[${omitted} further entries not shown.] ` : '')
          + 'Nothing above is the code itself. Pick a line and read it: '
          + `lab.read_file {"path":"${args.path}","line":<n>} — or anchor on a distinctive string with around:.`,
      };
    }
    // No recognizable structure (prose, data). Say that, and show the head.
    const to = Math.min(all.length, want);
    return {
      exit_code: 0,
      stdout: `${args.path} — lines 1-${to} of ${all.length}. No function or section structure found, `
        + `so this is the head of the file, not a map.\n\n${numbered(all, 0, to)}\n\n`
        + `[${all.length - to} further lines not shown; move with line: or around:.]`,
    };
  }

  // ── ANCHORED ──────────────────────────────────────────────────────────────
  let centre = null;
  let anchorNote = '';
  if (args.around) {
    const { hits, ranked } = rankOccurrences(all, args.around, want);
    if (hits.length === 0) {
      const entries = structureOf(all);
      return {
        exit_code: 0,
        stdout: `${args.path} has ${all.length} lines, but none contain ${JSON.stringify(args.around)}.`
          + (entries.length >= 3
            ? ` Read it without around: to see what is in it.`
            : ' Read it without around:, or anchor on a different string.'),
      };
    }
    const best = ranked[0];
    centre = best.idx;
    const inComments = hits.filter((h) => h.comment).length;
    const others = ranked.slice(1, 9).map((h) => `${h.idx + 1}${h.comment ? ' (comment)' : ''}`);
    anchorNote =
      `${JSON.stringify(args.around)} occurs ${hits.length} time${hits.length === 1 ? '' : 's'} here`
      + (inComments > 0 ? `, ${inComments} of them in comments` : '')
      + `. Showing the densest ${best.comment ? 'occurrence' : 'CODE occurrence'} (line ${best.idx + 1}).`
      + (others.length ? `\nAlso at: ${others.join(', ')}${ranked.length > 9 ? ', …' : ''}` : '')
      + (inComments > 0
        ? '\nA comment states intent or history; the code under it states behaviour. Read the code.'
        : '');
  } else if (args.line) {
    centre = Math.min(args.line - 1, all.length - 1);
  }

  const from = centre === null ? 0 : Math.max(0, centre - Math.floor(want / 2));
  const to = Math.min(all.length, from + want);

  const head = `${args.path} — lines ${from + 1}-${to} of ${all.length}`;
  const tail = to < all.length || from > 0
    ? `\n\n[${all.length - (to - from)} further lines not shown; read again with line: or around: to move]`
    : '';
  return {
    exit_code: 0,
    stdout: `${head}${anchorNote ? `\n${anchorNote}` : ''}\n\n${numbered(all, from, to)}${tail}`,
  };
}

function clipLine(s, max) {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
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
