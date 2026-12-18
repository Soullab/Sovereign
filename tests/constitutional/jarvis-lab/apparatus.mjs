#!/usr/bin/env node
/**
 * JARVIS LAB — APPARATUS PROOF.
 *
 * WHAT THIS PROVES AND WHAT IT DOES NOT
 *   Proves: the conversational loop runs a capability the model asks for,
 *   feeds the REAL result back, recovers from a bad pattern, refuses anything
 *   off the allowlist, reports malformed calls visibly, and remembers across
 *   processes.
 *
 *   Does NOT prove: that the local model is a good investigator. The model is
 *   scripted here. Model competence can only be observed by talking to it, and
 *   that runs on the machine with Ollama — never in CI, never from a container
 *   with no model. Conflating the two would be exactly the error this project
 *   keeps finding: an apparatus that reports success without having tested the
 *   thing in question.
 *
 *   Run:  node tests/constitutional/jarvis-lab/apparatus.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { converse, runTool, parseToolCall, toolLines, toolSpecs, capabilitySpec, contextPressure, compactMessages, KEEP_RECENT_MESSAGES, LAB_TOOLS, REPO_DEFAULT } from '../../../scripts/builder/jarvis-lab.mjs';
import * as DET from '../../../scripts/builder/deterministic.mjs';

// Memory writes must not touch the real lab notebook.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-lab-proof-'));
process.env.AIN_DELEGATION_HOME = SANDBOX;

let pass = 0; const failures = [];
/**
 * Awaits `fn` — deliberately. A synchronous version silently passed an async
 * assertion whose promise was never awaited: the check reported ✓ before its
 * body had run, and would have reported ✓ had the body thrown. Same defect
 * class as the hanging O5 fixture and the gate blind to its own sensor: a
 * mechanism whose negative result is silence.
 */
async function check(name, fn) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(`${name}\n      ${e.message}`); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const eq = (a, b, m) => { if (!Object.is(a, b)) throw new Error(m || `expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || 'expected truthy'); };

/** Flatten a messages array for assertions about what the model was shown. */
const flat = (messages) => messages.map((m) => `${m.role}: ${m.content ?? ''}`).join('\n');

/**
 * A model that replays a fixed script, and records what it was sent.
 *
 * A reply may be a string (the TEXT channel) or an object such as
 * `{toolCalls:[...]}` (the NATIVE channel) — because which channel carries a
 * tool call is a property of the model, and the loop must handle both.
 */
function scriptedModel(replies) {
  const seen = [];
  let i = 0;
  const call = async ({ messages, tools }) => {
    seen.push({ messages: messages.map((m) => ({ ...m })), tools });
    const r = replies[Math.min(i, replies.length - 1)];
    i += 1;
    const v = typeof r === 'function' ? r(messages) : r;
    return typeof v === 'string'
      ? { ok: true, content: v, toolCalls: [] }
      : { ok: true, content: '', toolCalls: [], ...v };
  };
  call.seen = seen;
  return call;
}

console.log('\nJARVIS LAB — APPARATUS PROOF\n');

// ── the tool protocol ────────────────────────────────────────────────────────
console.log('tool protocol');

await check('a well-formed call is parsed', () => {
  const c = parseToolCall('TOOL repo.grep {"pattern":"decideEcho"}');
  eq(c.name, 'repo.grep');
  eq(c.args.pattern, 'decideEcho');
});

await check('prose is not mistaken for a call', () => {
  eq(parseToolCall('I think the guard is in echoGuard.ts, around line 89.'), null);
});

await check('malformed arguments surface as a readable error, never silence', () => {
  const c = parseToolCall('TOOL repo.grep {pattern: decideEcho}');
  ok(c && c.parseError, 'a broken call must be reported, not dropped');
});

await check('the capability list is generated from the contract, with real arg names', () => {
  const lines = toolLines();
  ok(lines.includes('repo.grep {pattern:string, max_results?:number 1..200}'),
    `arg signature not derived from the contract:\n${lines}`);
});

// ── the sandbox boundary ─────────────────────────────────────────────────────
console.log('\nboundary');

await check('an unlisted capability is refused', () => {
  const r = runTool(REPO_DEFAULT, 'verify.sha256', { path: 'package.json' });
  eq(r.ok, false);
  ok(r.error.includes('not available'), r.error);
});

await check('an invented capability is refused', () => {
  const r = runTool(REPO_DEFAULT, 'shell.exec', { cmd: 'rm -rf /' });
  eq(r.ok, false);
});

await check('no write, exec, deploy or network capability is reachable', () => {
  const forbidden = LAB_TOOLS.filter((n) => /write|exec|deploy|push|commit|merge|fetch|curl|delete|remove/i.test(n));
  eq(forbidden.length, 0, `reachable: ${forbidden.join(', ')}`);
});

await check('a schema violation becomes a message the model can correct from', () => {
  const r = runTool(REPO_DEFAULT, 'repo.grep', { patern: 'typo' });
  eq(r.ok, false);
  ok(/argument/i.test(r.error), r.error);
});

// ── real evidence, from the real repository ──────────────────────────────────
console.log('\nevidence path');

await check('a literal search returns real file:line from this repository', () => {
  const r = runTool(REPO_DEFAULT, 'repo.grep', { pattern: 'decideEcho' });
  eq(r.ok, true, r.error);
  ok(r.output.includes('lib/voice/echoGuard.ts'), `got:\n${r.output.slice(0, 400)}`);
});

await check('an empty result reads as "no matches", not as a broken tool', () => {
  // BRE-hostile on purpose: the \d+ means a literal d, so this cannot match.
  const r = runTool(REPO_DEFAULT, 'repo.grep', { pattern: 'zzz_no_such_token_\\d+' });
  eq(r.ok, true);
  eq(r.output, '(no matches)');
});

await check('a file can be read, with line numbers to cite', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: 'lib/voice/echoGuard.ts', around: 'ECHO_TAIL_WINDOW_MS', lines: 20 });
  eq(r.ok, true, r.error);
  ok(r.output.includes('ECHO_TAIL_WINDOW_MS'), 'did not land on the requested text');
  ok(/^\s*\d+\s{2}/m.test(r.output), 'lines are not numbered');
  ok(r.output.includes('lib/voice/echoGuard.ts — lines'), 'no range header');
});

await check('reading outside the repository is refused', () => {
  for (const p of ['../../../etc/passwd', '/etc/passwd', 'lib/../../../../etc/passwd']) {
    const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: p });
    eq(r.ok, false, `${p} was NOT refused`);
  }
});

await check('a sibling directory sharing the repo name prefix is refused', () => {
  // `startsWith(root)` alone would admit /home/user/Sovereign-evil/secret.
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: `../${path.basename(REPO_DEFAULT)}-elsewhere/x` });
  eq(r.ok, false);
});

await check('a missing string is reported, not returned as the wrong lines', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: 'package.json', around: 'zzz_not_in_this_file' });
  eq(r.ok, true);
  ok(r.output.includes('none contain'), r.output.slice(0, 200));
});

await check('a directory and a missing file each say so', () => {
  eq(runTool(REPO_DEFAULT, 'lab.read_file', { path: 'lib' }).ok, false);
  eq(runTool(REPO_DEFAULT, 'lab.read_file', { path: 'no/such/file.ts' }).ok, false);
});

await check('reading is bounded, however many lines are asked for', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: 'package.json', lines: 5000 });
  eq(r.ok, false, 'an out-of-range bound must be refused, not silently clamped');
  ok(/at most/i.test(r.error), r.error);
});

await check('git history is reachable, so a repaired defect is still discoverable', () => {
  const r = runTool(REPO_DEFAULT, 'git.file_history', { file: 'components/voice/ContinuousConversation.tsx' });
  eq(r.ok, true, r.error);
  ok(r.output.length > 0 && r.output !== '(no matches)', 'expected commit history');
});

// ── results that do not lie about their own shape ────────────────────────────
//
// WHY THIS SECTION EXISTS
//   On 2026-12-18 the model ran a clean discovery test and failed it twice over,
//   both times because a tool answered misleadingly rather than wrongly:
//     · repo.grep {"transcript"} — 4,451 matches, truncated to the first 200 in
//       PATH order, with no statement that 4,251 were dropped. A correct search
//       was indistinguishable from a failed one.
//     · repo.find_file {"ContinuousConversation"} — the exact right filename,
//       zero results, because git ls-files takes a pathspec and a bare word
//       matches only an exact path.
//   Same class as every other defect this project has found: A MECHANISM WHOSE
//   NEGATIVE RESULT IS SILENT. These checks pin the two repairs that are the
//   lab's to make — the governed contract is not ours to change.
console.log('\nresult honesty');

await check('survey states the TOTAL, not just what it shows', () => {
  const r = runTool(REPO_DEFAULT, 'lab.survey', { pattern: 'transcript', limit: 5 });
  eq(r.ok, true, r.error);
  // Kills a survey that returns only the ranked list — truncation's defect in
  // new clothes. The count is the whole point: it is what grep refuses to say.
  ok(/\b\d{2,}\s+matches\b/.test(r.output), `no total match count in:\n${r.output}`);
  ok(/\bin \d+ files\b/.test(r.output), `no total file count in:\n${r.output}`);
});

await check('survey ranks by match count, not by path order', () => {
  const r = runTool(REPO_DEFAULT, 'lab.survey', { pattern: 'transcript', limit: 12 });
  const counts = r.output.split('\n')
    .map((l) => /^\s+(\d+)\s+\S/.exec(l))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  ok(counts.length >= 5, `expected a ranked list, got:\n${r.output}`);
  // Kills a path-ordered survey — i.e. kills reimplementing boundRecords.
  for (let i = 1; i < counts.length; i++) {
    ok(counts[i] <= counts[i - 1], `rank ${i} (${counts[i]}) exceeds ${counts[i - 1]}: not sorted by count`);
  }
});

await check('survey says when it has hidden files', () => {
  const r = runTool(REPO_DEFAULT, 'lab.survey', { pattern: 'transcript', limit: 3 });
  // Kills a silent slice.
  ok(/further files not shown/.test(r.output), `truncation not announced:\n${r.output}`);
});

await check('survey names the BRE trap on a zero result', () => {
  // Assembled at runtime so the needle is not itself a tracked line: written
  // literally, this check found its own source and reported "1 match".
  const absent = ['zzzqqq', 'no', 'such', 'token'].join('_');
  const r = runTool(REPO_DEFAULT, 'lab.survey', { pattern: absent });
  eq(r.ok, true, r.error);
  // Kills an empty-string zero result: the model must be told the pattern is
  // the likely fault, not the codebase.
  ok(r.output.trim().length > 0, 'a zero result must say so in words');
  ok(/no file matches/i.test(r.output), r.output);
});

await check('survey finds the defect file from the symptom word alone', () => {
  // The acceptance claim, pinned: the mechanism word a programmer would reach
  // for must rank the file the defect lives in. If this breaks, survey has
  // stopped being the thing that converts a hunch into a file to open.
  const r = runTool(REPO_DEFAULT, 'lab.survey', { pattern: 'silence', limit: 5 });
  ok(/components\/voice\/ContinuousConversation\.tsx/.test(r.output),
    `expected the voice conversation file in the top 5 for "silence":\n${r.output}`);
});

await check('every capability reaches the model described, not as a bare name', () => {
  const specs = toolSpecs();
  eq(specs.length, LAB_TOOLS.length, 'a tool went missing from the specs');
  for (const s of specs) {
    const d = s.function.description || '';
    ok(d.length > 30, `${s.function.name} has no real description: ${JSON.stringify(d)}`);
    // Kills the generic fallback standing in for a real one — the state that
    // left twelve of thirteen tools semantically blank on 2026-12-18.
    ok(!/^Read-only repository inspection: /.test(d),
      `${s.function.name} fell back to the generic description`);
  }
});

await check('the two traps that cost a diagnosis are stated in the tool list', () => {
  const lines = toolLines();
  // find_file's pathspec trap: a bare word returns nothing for a file whose
  // name merely contains it.
  ok(/wildcard/i.test(lines) && /\*ContinuousConversation\*/.test(lines),
    'repo.find_file does not tell the model its pattern needs wildcards');
  // grep's silent truncation.
  ok(/200/.test(lines) && /drop/i.test(lines),
    'repo.grep does not tell the model it truncates');
});

await check('describing a capability does not mutate the governed contract', () => {
  toolSpecs(); toolLines(); capabilitySpec('repo.grep');
  // The contract carries D1–D6 and a byte-identical-schema requirement. The
  // lab may describe it; the lab may not write to it.
  eq(DET.CAPABILITIES['repo.grep'].description, undefined,
    'the lab wrote a description into deterministic.mjs — that is a governance act');
  eq(DET.CAPABILITIES['repo.find_file'].description, undefined,
    'the lab wrote a description into deterministic.mjs — that is a governance act');
});

await check('a lab capability keeps its own description', () => {
  // The overlay must never overwrite a declaration that already exists.
  const spec = capabilitySpec('lab.read_file');
  ok(/numbered lines/i.test(spec.description), spec.description);
});

// ── reading a file you have not seen ─────────────────────────────────────────
//
// Two models, two confident misdiagnoses, one shared cause: neither ever had
// the defect on screen. ContinuousConversation.tsx is 4,677 lines and the guard
// is at 2395. An unanchored read returned lines 1-60 — 1.3% — and both models
// treated that as having read the file. `around` returned the FIRST occurrence,
// which in a file that size is an import or a leading comment.
console.log('\nreading at scale');

const BIG = 'components/voice/ContinuousConversation.tsx';

await check('a large file answers with its structure, not its first page', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG });
  eq(r.ok, true, r.error);
  ok(/STRUCTURE, not its contents/.test(r.output), `still returning a head:\n${r.output.slice(0, 200)}`);
  // Kills a map that is really just the top of the file renamed: entries must
  // reach deep into it.
  const lineNos = [...r.output.matchAll(/^\s+(\d+)\s{2}\S/gm)].map((m) => Number(m[1]));
  ok(lineNos.length >= 10, `too few map entries: ${lineNos.length}`);
  ok(Math.max(...lineNos) > 1000, `the map never goes past line ${Math.max(...lineNos)}`);
  ok(/line:|around:/.test(r.output), 'the map does not say how to read a region');
});

await check('a small file is still returned as its contents', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: 'package.json' });
  ok(!/STRUCTURE, not its contents/.test(r.output), 'a short file should be read, not mapped');
  ok(/^\s+1\s{2}\{/m.test(r.output), `expected numbered contents:\n${r.output.slice(0, 120)}`);
});

await check('an explicit line count still reads the head, as asked', () => {
  // The map must not override an instruction the caller gave deliberately.
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG, lines: 20 });
  ok(!/STRUCTURE, not its contents/.test(r.output), 'an explicit lines: was overridden by the map');
});

await check('an anchor lands on the densest CODE region, not the first match', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG, around: 'echo' });
  eq(r.ok, true, r.error);
  const m = /lines (\d+)-(\d+) of/.exec(r.output);
  ok(m, `no line range in:\n${r.output.slice(0, 200)}`);
  // Kills first-match anchoring: the first "echo" in this file is far above the
  // guard, in a comment.
  ok(Number(m[1]) > 500, `anchored at line ${m[1]} — that is the first match, not the densest`);
  ok(/densest/.test(r.output), 'the reader does not say how it chose this region');
});

await check('an anchor exposes the other places it could have gone', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG, around: 'echo' });
  ok(/occurs \d+ times/.test(r.output), 'the occurrence count is not reported');
  // Kills a reader that silently picks one window and hides the alternatives.
  ok(/Also at: \d+/.test(r.output), `no alternative locations offered:\n${r.output.slice(0, 300)}`);
});

await check('comment matches are counted and named as comments', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG, around: 'echo' });
  // Both observed misdiagnoses came from reading a comment as behaviour.
  ok(/in comments/.test(r.output), 'comment occurrences are not distinguished from code');
  ok(/code under it states behaviour/i.test(r.output),
    'the reader does not warn that a comment states intent, not behaviour');
});

await check('an anchor that matches nothing says so, and offers the map', () => {
  const r = runTool(REPO_DEFAULT, 'lab.read_file', { path: BIG, around: 'zzqq_absent_anchor' });
  eq(r.ok, true, r.error);
  ok(/none contain/.test(r.output), r.output);
  ok(/without around:/.test(r.output), 'no route forward offered');
});

// ── context integrity ────────────────────────────────────────────────────────
console.log('\ncontext integrity');

await check('a conversation inside the budget is left exactly alone', () => {
  const ms = [{ role: 'system', content: 'S' }, { role: 'user', content: 'u' }];
  const out = compactMessages(ms, 80_000);
  eq(out.elided, 0);
  eq(out.messages, ms, 'the array should be returned untouched when nothing needs doing');
});

await (async () => {
  const build = () => {
    const ms = [{ role: 'system', content: 'SYSTEM PROMPT — the governing instruction'.padEnd(2000, '.') }];
    for (let i = 0; i < 12; i++) {
      ms.push({ role: 'assistant', content: `TOOL lab.survey {"pattern":"w${i}"}` });
      ms.push({ role: 'tool', tool_name: 'lab.survey', content: `result ${i} `.padEnd(5000, 'x') });
    }
    ms.push({ role: 'user', content: 'and now?' });
    return ms;
  };

  await check('over the budget, the SYSTEM PROMPT is what survives', () => {
    const out = compactMessages(build(), 20_000);
    ok(out.elided > 0, 'nothing was compacted despite being far over budget');
    // The whole point. Ollama would have dropped exactly this.
    ok(/SYSTEM PROMPT/.test(out.messages[0].content), 'the system prompt was elided');
    eq(out.messages[0].content.length, build()[0].content.length, 'the system prompt was shortened');
  });

  await check('over the budget, the latest turn and recent work survive', () => {
    const out = compactMessages(build(), 20_000);
    eq(out.messages[out.messages.length - 1].content, 'and now?');
    const recent = out.messages.slice(-KEEP_RECENT_MESSAGES);
    ok(recent.every((m) => !/elided to stay inside/.test(String(m.content))),
      'recent exchanges were elided — those are the ones being reasoned over');
  });

  await check('what is dropped is named, not silently blanked', () => {
    const out = compactMessages(build(), 20_000);
    const markers = out.messages.filter((m) => /elided to stay inside/.test(String(m.content)));
    ok(markers.length === out.elided, 'the elided count does not match the markers');
    // Kills a compactor that empties a message: the model must be able to tell
    // that something was there and not re-run it.
    ok(markers.every((m) => /characters/.test(m.content)), 'a marker does not say what it replaced');
    ok(markers.every((m) => /Do not re-run it/.test(m.content)), 'a marker invites a repeat');
  });

  await check('compaction gets the conversation under the budget', () => {
    const out = compactMessages(build(), 20_000);
    const size = out.messages.reduce((n, m) => n + String(m.content ?? '').length, 0);
    ok(size <= 20_000, `still ${size} characters after compaction`);
  });

  // The floor is the system prompt plus the protected recent exchanges. A
  // budget BELOW that floor cannot be met, and the first version of this check
  // asked for 3,000 characters against a 5,727-character system prompt — which
  // exposed the real gap: compaction did its best and reported success.
  await check('a budget below the incompressible floor is reported, not faked', () => {
    const ms = [{ role: 'system', content: 'S'.repeat(6000) }, { role: 'user', content: 'u' }];
    const out = compactMessages(ms, 3_000);
    eq(out.withinBudget, false, 'an unreachable budget was reported as met');
    ok(out.size > 3_000, 'the shortfall is not reported');
  });

  await check('the loop compacts before sending, and says that it did', async () => {
    const seenSizes = [];
    const events = [];
    let i = 0;
    const model = async ({ messages }) => {
      seenSizes.push(messages.reduce((n, m) => n + String(m.content ?? '').length, 0));
      i += 1;
      return i < 8
        ? { ok: true, content: `TOOL lab.survey {"pattern":"word${i}"}`, toolCalls: [] }
        : { ok: true, content: 'done', toolCalls: [] };
    };
    // Above the floor, so the budget is actually reachable.
    const BUDGET = 24_000;
    const res = await converse({
      repo: REPO_DEFAULT, message: 'go', callModel: model,
      maxContextChars: BUDGET,
      onStep: (ev) => { if (ev.elided || ev.overBudget) events.push(ev); },
    });
    eq(res.ok, true, res.error);
    // Kills a loop that computes a bound and sends the unbounded array anyway.
    ok(seenSizes[seenSizes.length - 1] <= BUDGET,
      `the last request was ${seenSizes[seenSizes.length - 1]} characters against ${BUDGET}`);
  });

  await check('the loop says out loud when it cannot stay inside the budget', async () => {
    const events = [];
    let i = 0;
    const model = async () => {
      i += 1;
      return i < 4
        ? { ok: true, content: `TOOL lab.survey {"pattern":"w${i}"}`, toolCalls: [] }
        : { ok: true, content: 'done', toolCalls: [] };
    };
    await converse({
      repo: REPO_DEFAULT, message: 'go', callModel: model,
      maxContextChars: 2_000,                      // below the system prompt alone
      onStep: (ev) => { if (ev.overBudget) events.push(ev); },
    });
    // Kills silent best-effort: the caller must learn the bound was not met.
    eq(events.length, 1, 'an unreachable budget was never reported, or was reported every step');
    ok(events[0].overBudget > 2_000, 'the report does not carry the actual size');
  });
})();

await check('a turn under the context ceiling says nothing about it', () => {
  // Silence here is correct: a warning on every turn is a warning on none.
  eq(contextPressure({ promptEvalCount: 4000, numCtx: 32768 }), null);
  eq(contextPressure({ promptEvalCount: 0, numCtx: 32768 }), null);
  eq(contextPressure({ promptEvalCount: NaN, numCtx: 32768 }), null);
  eq(contextPressure({ promptEvalCount: 4000, numCtx: 0 }), null);
});

await check('approaching the ceiling is said out loud, with both numbers', () => {
  const warn = contextPressure({ promptEvalCount: 26000, numCtx: 32768 });
  ok(warn, 'no warning at 79% of the ceiling');
  ok(/26000/.test(warn) && /32768/.test(warn), `the numbers are not in the warning: ${warn}`);
});

await check('passing the ceiling names what was silently dropped', () => {
  const warn = contextPressure({ promptEvalCount: 33000, numCtx: 32768 });
  ok(warn, 'no warning past the ceiling');
  // Kills a warning that says only "context full". What matters is WHICH end
  // Ollama discards — the system prompt, so the reply above it is ungoverned.
  ok(/system prompt/i.test(warn), `the warning does not say what was lost: ${warn}`);
  ok(/JARVIS_NUM_CTX/.test(warn), `the warning does not say how to fix it: ${warn}`);
});

await check('importing the transport does not let the worker eat your arguments', () => {
  // Found 2026-12-18 by smoke-testing the trial runner: jarvis-local-worker's
  // CLI block is top-level, and the lab transport imports from it, so the
  // worker parsed the CALLER's argv and called process.exit(4) on anything it
  // did not recognise. The first trial runner died printing the worker's usage
  // line — and the pipeline reported exit 0, so it looked like a no-op.
  const probe = path.join(SANDBOX, 'probe-import.mjs');
  fs.writeFileSync(probe,
    `import '${path.resolve(REPO_DEFAULT, 'scripts/builder/jarvis-lab-transport.mjs')}';\n`
    + "console.log('IMPORTED CLEANLY');\n");
  // Hostile argv: exactly the shape that used to be hijacked.
  const r = spawnSync(process.execPath, [probe, 'run', '--prompt-file', '/nonexistent'], { encoding: 'utf8' });
  ok(/IMPORTED CLEANLY/.test(String(r.stdout)),
    `an import ran the worker's CLI instead:\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
  ok(!/usage: jarvis-local-worker/.test(String(r.stderr)), 'the worker printed its usage on import');
  eq(r.status, 0, `the importing program was exited with ${r.status}`);
});

// ── the frozen answer keys ───────────────────────────────────────────────────
//
// A key is only a key if the repository can confirm it. These checks read each
// case's evidence tree out of git and verify that the file exists there and
// that the claimed lines really do contain the mechanism the key names. A key
// that has drifted from the code is a grade curve, and it would silently score
// a correct diagnosis as wrong.
console.log('\nfrozen answer keys');

const CASE_BOOK = path.resolve(REPO_DEFAULT, 'tests/constitutional/jarvis-lab/cases/cases.json');

await check('the case book parses and every case is fully specified', () => {
  const book = JSON.parse(fs.readFileSync(CASE_BOOK, 'utf8'));
  ok(book.frozen_at, 'the book does not say when it was frozen');
  ok(Array.isArray(book.cases) && book.cases.length >= 2, 'fewer than two cases');
  for (const c of book.cases) {
    ok(c.id && c.question && c.evidence_tree && c.repaired_by, `case ${c.id ?? '?'} is missing a field`);
    ok(c.key?.file && Array.isArray(c.key.lines) && c.key.lines.length === 2, `case ${c.id} has no line range`);
    ok((c.key.must_name ?? []).length > 0, `case ${c.id} names nothing that a correct answer must contain`);
    ok((c.key.must_not_claim ?? []).length > 0, `case ${c.id} rules nothing out`);
    // The question must not hand over the answer. Both keys name their own
    // file; a question that contains it is not a discovery test.
    ok(!c.question.includes(c.key.file), `case ${c.id} leaks the answer file in the question`);
    for (const token of c.key.must_name) {
      ok(!c.question.toLowerCase().includes(token.toLowerCase()),
        `case ${c.id} leaks ${JSON.stringify(token)} in the question`);
    }
  }
});

await check('every key names a file that exists at its own evidence tree', () => {
  const book = JSON.parse(fs.readFileSync(CASE_BOOK, 'utf8'));
  for (const c of book.cases) {
    const r = spawnSync('git', ['cat-file', '-e', `${c.evidence_tree}:${c.key.file}`], { cwd: REPO_DEFAULT });
    eq(r.status, 0, `${c.id}: ${c.key.file} does not exist at ${c.evidence_tree}`);
  }
});

await check('every key range really contains the mechanism it claims', () => {
  const book = JSON.parse(fs.readFileSync(CASE_BOOK, 'utf8'));
  for (const c of book.cases) {
    const r = spawnSync('git', ['show', `${c.evidence_tree}:${c.key.file}`], { cwd: REPO_DEFAULT, encoding: 'utf8' });
    eq(r.status, 0, `${c.id}: could not read ${c.key.file} at ${c.evidence_tree}`);
    const [from, to] = c.key.lines;
    const region = String(r.stdout).split('\n').slice(from - 1, to).join('\n');
    // Kills a key whose line numbers have drifted: at least one must_name token
    // has to be physically present in the range the key points at.
    const found = c.key.must_name.filter((t) => region.includes(t));
    ok(found.length > 0,
      `${c.id}: none of ${JSON.stringify(c.key.must_name)} appear in ${c.key.file}:${from}-${to} at ${c.evidence_tree}`);
  }
});

await check('the defect is absent from the tree that repaired it', () => {
  const book = JSON.parse(fs.readFileSync(CASE_BOOK, 'utf8'));
  for (const c of book.cases) {
    const before = spawnSync('git', ['show', `${c.evidence_tree}:${c.key.file}`], { cwd: REPO_DEFAULT, encoding: 'utf8' });
    const after = spawnSync('git', ['show', `${c.repaired_by}:${c.key.file}`], { cwd: REPO_DEFAULT, encoding: 'utf8' });
    eq(after.status, 0, `${c.id}: ${c.key.file} missing at ${c.repaired_by}`);
    // The whole claim of a mined case: this commit CHANGED this file. If the
    // two are identical, the case is not evidenced by the repair it cites.
    ok(before.stdout !== after.stdout,
      `${c.id}: ${c.key.file} is byte-identical at ${c.evidence_tree} and ${c.repaired_by} — `
      + 'the cited repair does not actually touch the key file');
  }
});

// ── the loop ─────────────────────────────────────────────────────────────────
console.log('\nconversation loop');

await (async () => {
  const model = scriptedModel([
    'TOOL repo.grep {"pattern":"decideEcho"}',
    (prompt) => {
      // The loop must have fed the REAL tool output back into the next turn.
      if (!flat(prompt).includes('lib/voice/echoGuard.ts')) return 'I never saw the result.';
      return 'The echo decision lives in lib/voice/echoGuard.ts and is called from ContinuousConversation.tsx:2430.';
    },
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'where does the echo decision happen?', callModel: model });

  await check('a tool result is fed back into the next model turn', () => {
    eq(res.ok, true);
    ok(res.reply.includes('echoGuard.ts'), res.reply);
  });
  await check('the loop stops as soon as JARVIS answers instead of searching', () => {
    eq(res.steps.filter((s) => s.kind === 'tool').length, 1);
    eq(res.steps[res.steps.length - 1].kind, 'reply');
  });
  await check('the model is told the capabilities and the protocol', () => {
    const sys = model.seen[0].messages[0];
    eq(sys.role, 'system', 'the persona must be a system turn, not a flattened prompt');
    ok(sys.content.includes('TOOL <capability> <json-args>'), 'protocol missing');
    ok(sys.content.includes('repo.grep {pattern:string'), 'capability list missing');
  });
  await check('the capabilities are also offered as native tool specs', () => {
    const specs = model.seen[0].tools;
    ok(Array.isArray(specs) && specs.length === LAB_TOOLS.length, `expected ${LAB_TOOLS.length} specs`);
    const grep = specs.find((s) => s.function.name === 'repo.grep');
    ok(grep, 'repo.grep spec missing');
    eq(grep.function.parameters.properties.pattern.type, 'string');
    ok(grep.function.parameters.required.includes('pattern'), 'pattern must be required');
  });
  await check('real roles are used, never one flattened prompt string', () => {
    const roles = model.seen[0].messages.map((m) => m.role);
    eq(roles[0], 'system');
    eq(roles[roles.length - 1], 'user');
  });
})();

await (async () => {
  // THE 2026-12-18 DEFECT. gpt-oss emits its tool call as a parsed tool_calls
  // object with content EMPTY. Reading only the text channel discarded it, and
  // the turn looked like JARVIS saying nothing while it had in fact called
  // repo.find_file correctly.
  const model = scriptedModel([
    { toolCalls: [{ id: 'call_x', function: { name: 'repo.grep', arguments: { pattern: 'decideEcho' } } }] },
    (messages) => (flat(messages).includes('lib/voice/echoGuard.ts')
      ? 'It is in lib/voice/echoGuard.ts.' : 'I never saw the result.'),
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'where is the echo decision?', callModel: model });
  await check('a tool call on the NATIVE channel is honoured, not discarded', () => {
    eq(res.ok, true, res.error);
    eq(res.steps.filter((s) => s.kind === 'tool').length, 1);
    eq(res.steps[0].channel, 'native');
    ok(res.reply.includes('echoGuard.ts'), res.reply);
  });
})();

await (async () => {
  // Ollama may hand arguments back as a JSON string rather than an object.
  const model = scriptedModel([
    { toolCalls: [{ function: { name: 'repo.grep', arguments: '{"pattern":"decideEcho"}' } }] },
    'Found it in lib/voice/echoGuard.ts.',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'where?', callModel: model });
  await check('native arguments arriving as a JSON string are parsed', () => {
    eq(res.ok, true, res.error);
    eq(res.steps[0].ok, true, 'the capability should have run');
    eq(res.steps[0].args.pattern, 'decideEcho');
  });
})();

await (async () => {
  // A native call with content alongside it: both channels used at once.
  const model = scriptedModel([
    { content: 'Let me look.', toolCalls: [{ function: { name: 'repo.grep', arguments: { pattern: 'decideEcho' } } }] },
    'It is in lib/voice/echoGuard.ts.',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'where?', callModel: model });
  await check('a native call wins over prose in the same turn', () => {
    eq(res.steps.filter((s) => s.kind === 'tool').length, 1);
    eq(res.steps[0].channel, 'native');
  });
})();

await (async () => {
  const model = scriptedModel([
    'TOOL repo.grep {"pattern":"[0-9]\\\\+_no_such"}',   // comes back empty
    'TOOL repo.grep {"pattern":"ECHO_TAIL_WINDOW_MS"}',  // literal retry
    'It is defined in lib/voice/echoGuard.ts.',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'how long is the echo window?', callModel: model });
  await check('an empty search does not end the investigation — it retries and lands', () => {
    eq(res.ok, true);
    eq(res.steps.filter((s) => s.kind === 'tool').length, 2);
    ok(res.reply.includes('echoGuard.ts'), res.reply);
  });
})();

await (async () => {
  // Observed live 2026-12-18: the identical grep ran three times in one turn,
  // spending the budget on a search whose answer was already in the transcript.
  const model = scriptedModel(['TOOL repo.grep {"pattern":"decideEcho"}']);
  const res = await converse({ repo: REPO_DEFAULT, message: 'where?', callModel: model, maxSteps: 8 });
  await check('the same search is never run twice', () => {
    const ran = res.steps.filter((s) => s.kind === 'tool' && !s.repeated);
    eq(ran.length, 1, `the capability ran ${ran.length} times for one distinct call`);
  });
  await check('a repeat is refused with what it already returned, not re-run', () => {
    const repeat = res.steps.find((s) => s.repeated);
    ok(repeat, 'the repeat was not recorded');
    eq(repeat.ok, false);
    // The refusal must carry the earlier result back to the model, or the
    // model has no more to go on than before and repeats again.
    ok(flat(model.seen[model.seen.length - 1].messages).includes('already ran this exact search'),
      'the model was not told it was repeating');
  });
  await check('looping on repeats stops the turn honestly, not at the step budget', () => {
    eq(res.ok, true);
    eq(res.stuck, true);
    ok(res.reply.includes('repeating the same search'), res.reply);
    ok(res.steps.filter((s) => s.kind === 'tool').length < 8, 'it should stop well before the budget');
  });
})();

await (async () => {
  // DISTINCT searches each time, so this tests the step budget and not the
  // repeat guard above — a model that keeps looking but never concludes.
  const model = scriptedModel([
    'TOOL repo.grep {"pattern":"decideEcho"}',
    'TOOL repo.grep {"pattern":"ECHO_TAIL_WINDOW_MS"}',
    'TOOL repo.grep {"pattern":"overlapAgainstUtterance"}',
    'TOOL repo.grep {"pattern":"maiaLastUtterance"}',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'loop forever', callModel: model, maxSteps: 3 });
  await check('a model that never stops searching is bounded, and says so honestly', () => {
    eq(res.ok, true);
    eq(res.exhausted, true);
    eq(res.steps.filter((s) => s.kind === 'tool').length, 3);
    ok(res.steps.every((s) => !s.repeated), 'these are distinct searches, not repeats');
  });
})();

// Observed 2026-12-18, third clean run: survey and read working, seven of eight
// steps productive, four windows of the defect's own file read — and the turn
// ended by printing the list of searches and none of what it had read. The most
// expensive instance of the class, because the work was already done.
await (async () => {
  const model = scriptedModel([
    'TOOL lab.survey {"pattern":"transcript"}',
    'TOOL lab.read_file {"path":"components/voice/ContinuousConversation.tsx","around":"silence"}',
    'TOOL lab.survey {"pattern":"discard"}',
    'A guard drops short transcripts matching a static phrase list, in ContinuousConversation.tsx.',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'why is speech going missing', callModel: model, maxSteps: 3 });

  await check('an exhausted turn reports what it READ, not what it searched', () => {
    eq(res.ok, true);
    eq(res.exhausted, true);
    // Kills the canned call-list reply: the evidence is in context, so ask for it.
    ok(/static phrase list/.test(res.reply), `the model's reading was discarded:\n${res.reply}`);
    ok(!/lab\.survey \{/.test(res.reply), `the call list was printed instead of a reading:\n${res.reply}`);
  });

  await check('the closing turn is asked with no tools, for a reading', () => {
    const closing = model.seen[model.seen.length - 1];
    // Kills a closing turn that still offers tools — that is a fourth search,
    // not a conclusion.
    ok(!closing.tools || closing.tools.length === 0, 'the closing turn still carried tools');
    const last = closing.messages[closing.messages.length - 1];
    eq(last.role, 'user');
    ok(/already read/i.test(last.content), `the closing turn does not ask for a reading: ${last.content}`);
  });

  await check('the evidence it read is still in front of it when asked', () => {
    const closing = model.seen[model.seen.length - 1];
    const toolTurns = closing.messages.filter((m) => m.role === 'tool');
    // A closing question asked without the reads attached is a memory test,
    // not a diagnosis.
    eq(toolTurns.length, 3, 'the reads were dropped before the closing question');
    ok(toolTurns.some((m) => /ContinuousConversation/.test(m.content)),
      'the file it read is not in the closing context');
  });
})();

await (async () => {
  const model = scriptedModel([
    'TOOL lab.survey {"pattern":"transcript"}',
    'TOOL lab.survey {"pattern":"silence"}',
    // Ignores the stop and searches again instead of concluding.
    'TOOL lab.survey {"pattern":"discard"}',
  ]);
  const res = await converse({ repo: REPO_DEFAULT, message: 'loop past the stop', callModel: model, maxSteps: 2 });
  await check('a tool call in the closing turn is not passed off as a reading', () => {
    eq(res.exhausted, true);
    ok(/could not summarise/i.test(res.reply), `a TOOL line was printed as a diagnosis:\n${res.reply}`);
  });
})();

await (async () => {
  // Survey-then-read is two calls per hypothesis. A budget of 8 bought three
  // hypotheses and no conclusion; the default must leave room to finish.
  const replies = [];
  for (let i = 0; i < 14; i++) replies.push(`TOOL lab.survey {"pattern":"word${i}"}`);
  replies.push('Found it: the guard in ContinuousConversation.tsx.');
  const model = scriptedModel(replies);
  const res = await converse({ repo: REPO_DEFAULT, message: 'work it properly', callModel: model });
  await check('the default budget leaves room to survey, read and conclude', () => {
    eq(res.ok, true);
    ok(!res.exhausted, 'a fifteen-step investigation was cut off by the default budget');
    ok(/Found it/.test(res.reply), res.reply);
  });
})();

await (async () => {
  const model = async () => ({ ok: false, error: 'connect ECONNREFUSED 127.0.0.1:11434', failure_class: 'TRANSPORT_UNREACHABLE' });
  const res = await converse({ repo: REPO_DEFAULT, message: 'hello', callModel: model });
  await check('an unreachable model is reported, not dressed up as an answer', () => {
    eq(res.ok, false);
    eq(res.failure_class, 'TRANSPORT_UNREACHABLE');
  });
})();

await (async () => {
  // Observed live 2026-12-16: the model answered ok with an empty string. Passed
  // through as a reply it printed two blank lines and the prompt came back — the
  // turn looked like JARVIS having nothing to say rather than a failed call.
  for (const [label, out] of [['empty string', ''], ['whitespace only', '   \n  '], ['missing field', undefined]]) {
    const model = async () => ({ ok: true, content: out, toolCalls: [], model: 'gpt-oss:20b', done_reason: 'stop', eval_count: 0, thinking: 'we need to investigate' });
    const res = await converse({ repo: REPO_DEFAULT, message: 'hello', callModel: model });
    await check(`BOTH channels empty is a reported failure, not a blank answer (${label})`, () => {
      eq(res.ok, false, 'an empty reply must not be returned as ok');
      eq(res.failure_class, 'EMPTY_MODEL_REPLY');
      // The backend's own counts must survive, or the failure is unexplainable.
      eq(res.diagnostics.done_reason, 'stop');
      eq(res.diagnostics.eval_count, 0);
    });
  }
})();

// ── memory ───────────────────────────────────────────────────────────────────
console.log('\nmemory');

await (async () => {
  const { appendHistory, loadHistory, memoryDigest } = await import('../../../scripts/builder/jarvis-lab.mjs');
  appendHistory({ role: 'kelly', text: 'the voice thing is still happening' });
  appendHistory({ role: 'jarvis', text: 'Found it.', finding: 'the echo guard blocked member speech on a static phrase list' });

  await check('a turn survives being written and read back', () => {
    const h = loadHistory();
    ok(h.length >= 2, `got ${h.length}`);
    eq(h[h.length - 1].finding, 'the echo guard blocked member speech on a static phrase list');
  });

  await check('every remembered turn is timestamped', () => {
    ok(loadHistory().every((t) => typeof t.at === 'string' && t.at.includes('T')));
  });

  await check('older turns carry forward as findings, not as a transcript dump', () => {
    const history = [
      ...Array.from({ length: 12 }, (_, i) => ({ role: 'kelly', text: `old turn ${i}` })),
      { role: 'jarvis', text: 'long explanation', finding: 'the guard used a static phrase list' },
      ...Array.from({ length: 8 }, (_, i) => ({ role: 'kelly', text: `recent ${i}` })),
    ];
    const d = memoryDigest(history);
    ok(d.includes('static phrase list'), `finding not carried:\n${d}`);
    ok(!d.includes('long explanation'), 'carried the whole turn instead of the finding');
  });

  await check('a conversation is carried into the prompt', async () => {
    const model = scriptedModel(['yes, the one from Tuesday.']);
    await converse({
      repo: REPO_DEFAULT, message: 'same thing as before?', callModel: model,
      history: [{ role: 'kelly', text: 'the voice keeps cutting me off' }, { role: 'jarvis', text: 'I saw that.' }],
    });
    const sent = model.seen[0].messages;
    ok(flat(sent).includes('the voice keeps cutting me off'), 'prior turn missing');
    // Carried as real turns, so the model reads them as conversation rather
    // than as text quoted inside one blob.
    ok(sent.some((m) => m.role === 'user' && m.content.includes('cutting me off')), 'prior turn is not a user turn');
    ok(sent.some((m) => m.role === 'assistant' && m.content.includes('I saw that')), 'prior reply is not an assistant turn');
  });

  await check('a notebook that cannot be written does not break the turn', () => {
    // Unwritable by having a REGULAR FILE where a directory must be, so the
    // failure is an immediate ENOTDIR. An earlier version used a path under
    // /proc, where mkdirSync hangs rather than failing — a test that blocks
    // forever instead of asserting.
    const blocker = path.join(SANDBOX, 'blocker');
    fs.writeFileSync(blocker, 'not a directory');
    const prev = process.env.AIN_DELEGATION_HOME;
    process.env.AIN_DELEGATION_HOME = path.join(blocker, 'nested');
    try { appendHistory({ role: 'kelly', text: 'should not throw' }); }
    finally { process.env.AIN_DELEGATION_HOME = prev; }
  });
})();

fs.rmSync(SANDBOX, { recursive: true, force: true });

console.log(`\npassed ${pass}   failed ${failures.length}`);
if (failures.length) { console.log('\nFAILURES:'); for (const f of failures) console.log('  ✗ ' + f); }
process.exit(failures.length ? 1 : 0);
