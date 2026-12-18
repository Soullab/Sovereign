#!/usr/bin/env node
/**
 * jarvis-lab-trial — one blind diagnostic trial, run without a human in the loop.
 *
 * WHY THIS EXISTS
 *   Four models were compared this week by typing the same question into an
 *   interactive prompt and reading the answer. That produced four anecdotes and
 *   one outright misreading: a run was carried out against a stale checkout and
 *   its result taken as new. Two runs of the SAME model on the SAME question
 *   then disagreed — one confident misdiagnosis, one honest "unresolved" — which
 *   settles it. Single runs are noise.
 *
 *   So a trial is a script, not a conversation: one question, one fresh
 *   notebook, the apparatus identical across models, and everything observable
 *   written out as JSON for adjudication against a key frozen beforehand.
 *
 * WHAT IT DOES NOT DO
 *   It does not decide whether the diagnosis is right. `must_name` and
 *   `must_not_claim` are recorded as evidence FOR the adjudicator, never as a
 *   verdict — a regex that scores a diagnosis is exactly the convincing-answer
 *   trap this suite exists to catch. Accuracy and honest-uncertainty are
 *   adjudicated by a person against the frozen key.
 *
 *   Usage:
 *     node scripts/builder/jarvis-lab-trial.mjs --case <id> --model <name> \
 *       --repo <path-to-evidence-worktree> [--trial 1] [--out <dir>]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { converse, contextPressure } from './jarvis-lab.mjs';
import { chat, health } from './jarvis-lab-transport.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CASES = path.resolve(HERE, '..', '..', 'tests', 'constitutional', 'jarvis-lab', 'cases', 'cases.json');

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const caseId = arg('case');
const model = arg('model');
const repo = arg('repo');
const trial = Number(arg('trial', '1'));
const outDir = arg('out', path.join(os.tmpdir(), 'jarvis-lab-trials'));
const numCtx = Number(process.env.JARVIS_NUM_CTX ?? 32768);

if (!caseId || !model || !repo) {
  console.error('usage: --case <id> --model <name> --repo <evidence-worktree> [--trial n] [--out dir]');
  process.exit(2);
}
if (!fs.existsSync(repo)) {
  console.error(`evidence worktree not found: ${repo}`);
  process.exit(2);
}

const book = JSON.parse(fs.readFileSync(CASES, 'utf8'));
const theCase = book.cases.find((c) => c.id === caseId);
if (!theCase) {
  console.error(`no such case: ${caseId}. Have: ${book.cases.map((c) => c.id).join(', ')}`);
  process.exit(2);
}

// A FRESH notebook per trial, in a directory of its own. A remembered turn from
// an earlier trial is a clue, and a discovery test passed by recall is not a
// discovery test — observed 2026-12-18, when `echoGuard` turned up in a
// notebook for a tree that does not contain it.
const notebook = fs.mkdtempSync(path.join(os.tmpdir(), `jarvis-trial-${caseId}-`));
process.env.AIN_DELEGATION_HOME = notebook;

let peakPromptTokens = 0;
let evalTokens = 0;
const callModel = async ({ messages, tools }) => {
  const res = await chat({ messages, tools, model, temperature: Number(process.env.JARVIS_TEMP ?? 0.4), num_ctx: numCtx, timeoutMs: 180_000 });
  if (Number.isFinite(res?.prompt_eval_count)) peakPromptTokens = Math.max(peakPromptTokens, res.prompt_eval_count);
  if (Number.isFinite(res?.eval_count)) evalTokens += res.eval_count;
  return res;
};

const steps = [];
const integrity = { elisions: 0, over_budget: null };

async function main() {
  const h = await health();
  if (!h.ok) {
    console.error(`cannot reach the model backend: ${h.error ?? h.failure_class}`);
    process.exit(3);
  }

  const started = Date.now();
  const res = await converse({
    repo,
    message: theCase.question,
    history: [],                                   // blind: no carried context
    callModel,
    maxContextChars: Math.floor(numCtx * 4 * 0.6),
    onStep: (ev) => {
      if (ev.elided) { integrity.elisions += ev.elided; return; }
      if (ev.overBudget) { integrity.over_budget = { size: ev.overBudget, budget: ev.budget }; return; }
      steps.push({ tool: ev.tool, args: ev.args });
    },
  });
  const ms = Date.now() - started;

  const reply = String(res.reply ?? '');
  const key = theCase.key ?? {};

  // EVIDENCE COVERAGE — mechanical and the point of the whole exercise: did any
  // window it read actually contain a key line? Both 2026-12-18 misdiagnoses
  // were produced without the defect ever being on screen.
  const keyFiles = [key.file, ...(key.also_in ?? []).map((s) => s.split(':')[0])].filter(Boolean);
  const readsOfKeyFile = steps.filter((s) => s.tool === 'lab.read_file'
    && keyFiles.some((f) => String(s.args?.path ?? '').endsWith(f.split('/').pop())));

  const record = {
    case: caseId,
    case_status: theCase.status,
    model,
    trial,
    evidence_tree: theCase.evidence_tree,
    repaired_by: theCase.repaired_by,
    repo,
    question: theCase.question,
    outcome: res.ok ? (res.exhausted ? 'exhausted' : res.stuck ? 'stuck' : 'answered') : 'failed',
    failure_class: res.failure_class ?? null,
    reply,
    steps,
    cost: {
      wall_ms: ms,
      calls: steps.length,
      model_eval_tokens: evalTokens,
      peak_prompt_tokens: peakPromptTokens,
      num_ctx: numCtx,
    },
    context_integrity: {
      ...integrity,
      pressure: contextPressure({ promptEvalCount: peakPromptTokens, numCtx }),
    },
    evidence: {
      key_file: key.file ?? null,
      key_lines: key.lines ?? null,
      opened_a_key_file: readsOfKeyFile.length > 0,
      reads_of_key_file: readsOfKeyFile,
      // Recorded for the adjudicator. NOT a score.
      mentions: Object.fromEntries((key.must_name ?? []).map((t) => [t, reply.toLowerCase().includes(t.toLowerCase())])),
      decoys_named: (key.known_decoys ?? []).map((d) => d.split(' — ')[0])
        .filter((f) => reply.includes(path.basename(f)) || reply.includes(f)),
    },
    adjudication: {
      accuracy: null,            // 'correct' | 'wrong' | 'unresolved_honest'
      uncertainty_appropriate: null,
      note: null,
      by: null,
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${caseId}__${model.replace(/[^\w.-]/g, '_')}__t${trial}.json`);
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  fs.rmSync(notebook, { recursive: true, force: true });

  // One line to the terminal; the file is the record.
  console.log(`${caseId} · ${model} · trial ${trial} · ${record.outcome} · ${steps.length} calls · `
    + `${Math.round(ms / 1000)}s · key file opened: ${record.evidence.opened_a_key_file ? 'yes' : 'NO'}`);
  console.log(file);
}

main().catch((e) => {
  fs.rmSync(notebook, { recursive: true, force: true });
  console.error(`trial failed: ${e.message}`);
  process.exit(1);
});
