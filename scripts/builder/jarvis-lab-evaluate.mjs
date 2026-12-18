#!/usr/bin/env node
/**
 * jarvis-lab-evaluate — the matrix: cases × models × trials, one trial at a time.
 *
 * Each trial is a SEPARATE PROCESS, deliberately: a fresh notebook, a fresh
 * module state, and one crash cannot take the matrix with it. The apparatus is
 * identical across models by construction — same loop, same tools, same prompt,
 * same budget — because the only thing that varies between invocations is the
 * model name.
 *
 *   node scripts/builder/jarvis-lab-evaluate.mjs \
 *     --models qwen3:32b,jarvis-qwen3-coder:65k \
 *     --cases studio-signed-out-dead-end \
 *     --trials 3 \
 *     --trees voice-echo-guard=~/jarvis-lab-evidence,studio-signed-out-dead-end=~/jarvis-lab-studio
 *
 * Results land one JSON file per trial, then `--summarize <dir>` prints the
 * mechanical columns. Accuracy stays blank until a person fills it in: this
 * script does not grade a diagnosis.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRIAL = path.join(HERE, 'jarvis-lab-trial.mjs');
const CASES = path.resolve(HERE, '..', '..', 'tests', 'constitutional', 'jarvis-lab', 'cases', 'cases.json');

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const list = (s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

function summarize(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (!files.length) { console.log(`no trials in ${dir}`); return; }
  const rows = files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  rows.sort((a, b) => a.case.localeCompare(b.case) || a.model.localeCompare(b.model) || a.trial - b.trial);

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\n${pad('case', 28)}${pad('model', 30)}${pad('t', 3)}${pad('outcome', 11)}${pad('calls', 6)}${pad('secs', 6)}${pad('key file', 9)}${pad('accuracy', 18)}`);
  console.log('-'.repeat(111));
  for (const r of rows) {
    console.log(
      pad(r.case, 28) + pad(r.model, 30) + pad(r.trial, 3) + pad(r.outcome, 11)
      + pad(r.cost?.calls ?? '?', 6) + pad(Math.round((r.cost?.wall_ms ?? 0) / 1000), 6)
      + pad(r.evidence?.opened_a_key_file ? 'yes' : 'NO', 9)
      + pad(r.adjudication?.accuracy ?? '(unadjudicated)', 18),
    );
  }

  const unjudged = rows.filter((r) => !r.adjudication?.accuracy).length;
  const opened = rows.filter((r) => r.evidence?.opened_a_key_file).length;
  console.log(`\n${rows.length} trials · key file opened in ${opened} · ${unjudged} awaiting adjudication`);
  if (unjudged) {
    console.log('Accuracy is not computed here. Read each reply against the frozen key in');
    console.log(`${CASES} and set adjudication.accuracy to correct | wrong | unresolved_honest.`);
  }
  const integrity = rows.filter((r) => r.context_integrity?.over_budget || r.context_integrity?.pressure);
  if (integrity.length) {
    console.log(`\n⚠️ ${integrity.length} trial(s) reported context pressure or an unreachable budget — `
      + 'their replies were produced under a degraded prompt and should not be compared with the rest.');
  }
}

const summarizeDir = arg('summarize');
if (summarizeDir) { summarize(summarizeDir); process.exit(0); }

const book = JSON.parse(fs.readFileSync(CASES, 'utf8'));
const models = list(arg('models'));
const cases = list(arg('cases')) .length ? list(arg('cases')) : book.cases.map((c) => c.id);
const trials = Number(arg('trials', '3'));
const outDir = arg('out', path.join(os.homedir(), 'jarvis-lab-trials'));

// Each case names the commit its evidence tree must be at. A trial run against
// the wrong checkout is worse than no trial — it was taken for a real result
// once already this week — so the tree is stated per case and verified here.
const trees = Object.fromEntries(list(arg('trees')).map((kv) => {
  const [k, v] = kv.split('=');
  return [k, v?.replace(/^~/, os.homedir())];
}));

if (!models.length) { console.error('--models is required'); process.exit(2); }

const missing = cases.filter((c) => !trees[c]);
if (missing.length) {
  console.error(`no evidence tree given for: ${missing.join(', ')}`);
  console.error('Pass --trees <case>=<path>,<case>=<path>. Each case needs a worktree at its own commit:');
  for (const c of book.cases) console.error(`  ${c.id} → ${c.evidence_tree}`);
  process.exit(2);
}

for (const id of cases) {
  const spec = book.cases.find((c) => c.id === id);
  const at = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: trees[id], encoding: 'utf8' });
  const head = String(at.stdout ?? '').trim();
  if (!head) { console.error(`${trees[id]} is not a git worktree`); process.exit(2); }
  if (!spec.evidence_tree.startsWith(head) && !head.startsWith(spec.evidence_tree)) {
    console.error(`${id}: ${trees[id]} is at ${head}, but the case is defined against ${spec.evidence_tree}.`);
    console.error(`Fix it with:  git -C ${trees[id]} checkout ${spec.evidence_tree}`);
    process.exit(2);
  }
  console.log(`${id}: tree verified at ${head}`);
}

let run = 0;
const total = cases.length * models.length * trials;
for (const id of cases) {
  for (const model of models) {
    for (let t = 1; t <= trials; t++) {
      run += 1;
      process.stdout.write(`[${run}/${total}] `);
      const r = spawnSync(process.execPath, [
        TRIAL, '--case', id, '--model', model, '--repo', trees[id], '--trial', String(t), '--out', outDir,
      ], { encoding: 'utf8', stdio: 'inherit' });
      if (r.status !== 0) console.error(`  (trial exited ${r.status} — recorded as missing, matrix continues)`);
    }
  }
}

summarize(outDir);
