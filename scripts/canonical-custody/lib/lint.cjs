'use strict';
// Static lint falsifier for the custody workflows (E3 T1/T3, E3R1 C1/C2/C4).
// Line-based on purpose: no YAML dependency, and every rule is a plain text property that a
// reviewer can check by eye.
//
// roles
//   custody    canonical-custody.yml, canonical-admit.yml, canonical-custody-verify.yml
//              never check out or run PR code; checkout pinned to ${{ github.sha }}, the base
//              commit the workflow definition came from (audit H3), never the moving branch
//              tip; no installs;
//              no expression interpolation in scripts; App secrets only inside the
//              canonical-custody environment; pull_request_target jobs bound to the canonical base.
//   relay      canonical-custody-review-relay.yml: inert trigger, no checkout, no secrets.
//   falsifier  canonical-custody-falsifiers.yml: runs PR code by design, so holds nothing.
//
// founder interim gate: a job in the canonical-admission environment is the founder's approval
// and nothing else (no checkout, action, secret, expression or permission); only the workflow
// that runs `custody.cjs admit` may use that environment, and its admitting job must need it.
//
// audit L3: a custody workflow on a public trigger (pull_request_target, workflow_run) carries a
// top-level concurrency group that is not keyed by run id, with cancel-in-progress: false, so
// runs queue per key (newest pending wins) and none is killed mid-post. A PR head expression is
// tolerated only as that top-level group key: it is a string, never a ref.

const BASE = 'clean-main-no-secrets';
const PR_REF = /github\.event\.pull_request\.head\.(sha|ref)|github\.head_ref|refs\/pull\/|merge_commit_sha|github\.event\.workflow_run\.head_(sha|branch)/;
const ENV_ASSIGN = /^\s+[A-Z][A-Z0-9_]*:\s*\$\{\{.*\}\}\s*$/;
const BEFORE_REF = /\n?\s+ref:\s*\$\{\{ github\.event\.before \}\}\s*(\n|$)/;
const SHA_REF = /^\s*ref:\s*\$\{\{ github\.sha \}\}\s*$/;
const SHA_REF_IN_STEP = /\n\s+ref:\s*\$\{\{ github\.sha \}\}\s*(\n|$)/;
const EXPR_KEY_LINE = /^\s*(-\s+)?[A-Za-z_][A-Za-z0-9_-]*:\s*\$\{\{.*\}\}\s*$/;
const GATE_ENV = /^\s{4}environment:\s*canonical-admission\s*$/m;
const ADMITS = /custody\.cjs admit\b/;

function lines(text) {
  return String(text).split(/\r?\n/);
}

// Jobs: a 2-space key under top-level `jobs:`.
function jobs(text) {
  const out = [];
  let inJobs = false;
  let cur = null;
  for (const line of lines(text)) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (inJobs && /^\S/.test(line)) { inJobs = false; cur = null; continue; }
    if (!inJobs) continue;
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (m) { cur = { name: m[1], lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return out;
}

function onBlock(text) {
  const ls = lines(text);
  const i = ls.findIndex((l) => /^on:\s*$/.test(l));
  if (i === -1) return [];
  const out = [];
  for (let j = i + 1; j < ls.length && !/^\S/.test(ls[j]); j += 1) out.push(ls[j]);
  return out;
}

function triggers(text) {
  return onBlock(text).map((l) => /^ {2}([a-z_]+):/.exec(l)).filter(Boolean).map((m) => m[1]);
}

function triggerTypes(text, event) {
  const block = onBlock(text);
  const i = block.findIndex((l) => new RegExp(`^ {2}${event}:`).test(l));
  if (i === -1) return [];
  for (let j = i + 1; j < block.length && /^ {4}/.test(block[j]); j += 1) {
    const m = /^\s+types:\s*\[([^\]]*)\]/.exec(block[j]);
    if (m) return m[1].split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

// Steps: split a job's lines on `      - ` (6 spaces then dash).
function steps(job) {
  const out = [];
  let cur = null;
  for (const line of job.lines) {
    if (/^ {6}- /.test(line)) { cur = [line]; out.push(cur); continue; }
    if (cur && /^ {8}/.test(line)) cur.push(line);
    else if (cur && line.trim() !== '') cur = null;
  }
  return out;
}

function lintWorkflow(text, { role } = {}) {
  const errors = [];
  const add = (rule, detail) => errors.push({ rule, detail });
  const ls = lines(text);
  const trig = triggers(text);
  // a push-only workflow on the canonical branch may pin the commit pushed FROM (the verifier)
  const pushOnly = trig.length === 1 && trig[0] === 'push';

  if (!/^permissions:/m.test(text)) add('PERMISSIONS', 'top-level permissions must be declared (least privilege)');

  if (role === 'relay') {
    if (/actions\/checkout|secrets\.|environment:|uses:/.test(text)) add('RELAY_NOT_INERT', 'the relay must not check out code, use actions, read secrets or enter an environment');
    if (!/^permissions:\s*\{\}\s*$/m.test(text)) add('RELAY_NOT_INERT', 'the relay holds no permissions');
    return errors;
  }
  if (role === 'falsifier') {
    if (/secrets\.|environment:/.test(text)) add('FALSIFIER_HOLDS_SECRETS', 'the falsifier workflow runs PR code and must hold no secret or environment');
    if (/pull_request_target|workflow_run/.test(trig.join(' '))) add('FALSIFIER_PRIVILEGED_TRIGGER', 'the falsifier workflow must not use privileged triggers');
    return errors;
  }

  // custody role
  if (trig.includes('pull_request') || trig.includes('pull_request_review')) add('PR_TRIGGER', 'custody workflows run base code only; pull_request/pull_request_review run the PR copy');
  const conc = ls.findIndex((l) => /^concurrency:\s*$/.test(l));
  const concBlock = [];
  if (conc !== -1) for (let j = conc + 1; j < ls.length && /^ {2}\S/.test(ls[j]); j += 1) concBlock.push(j);
  const groupLine = concBlock.find((j) => /^ {2}group:\s*\S/.test(ls[j]));
  if (trig.includes('pull_request_target') || trig.includes('workflow_run')) {
    const cancel = concBlock.map((j) => /^ {2}cancel-in-progress:\s*(\S+)\s*$/.exec(ls[j])).find(Boolean);
    if (groupLine === undefined || /run_id|run_number|run_attempt/.test(ls[groupLine])) add('CONCURRENCY_UNTHROTTLED', 'a custody workflow on a public trigger needs a top-level concurrency group keyed per head, never per run');
    if (!cancel || cancel[1] !== 'false') add('CONCURRENCY_UNTHROTTLED', 'cancel-in-progress must be false: a cancelled run could post after its successor');
  }
  ls.forEach((line, i) => {
    if (PR_REF.test(line) && !ENV_ASSIGN.test(line) && i !== groupLine) add('PR_REF', `line ${i + 1}: PR-controlled ref outside an env assignment or the top-level concurrency key`);
    if (/^\s*ref:/.test(line) && !SHA_REF.test(line) && !(pushOnly && BEFORE_REF.test(line))) add('PR_REF', `line ${i + 1}: checkout ref must be \${{ github.sha }}`);
    if (/\b(npm (ci|install|i|run|exec)|npx|yarn|pnpm|pip install)\b/.test(line)) add('INSTALL', `line ${i + 1}: no package install or package script in a custody workflow`);
    if (line.includes('${{') && (!EXPR_KEY_LINE.test(line) || /^\s*(-\s+)?run:/.test(line))) add('RUN_INTERPOLATION', `line ${i + 1}: expressions only as a whole key value, never inside a script`);
  });
  let inRun = false;
  let runIndent = 0;
  ls.forEach((line, i) => {
    const m = /^(\s*)(-\s+)?run:\s*\|/.exec(line);
    if (m) { inRun = true; runIndent = m[1].length + (m[2] ? m[2].length : 0); return; }
    if (inRun) {
      const ind = line.length - line.trimStart().length;
      if (line.trim() !== '' && ind <= runIndent) inRun = false;
      else if (line.includes('${{')) add('RUN_INTERPOLATION', `line ${i + 1}: expression inside a run script`);
    }
  });

  const all = jobs(text);
  const gateJobs = all.filter((j) => GATE_ENV.test(j.lines.join('\n'))).map((j) => j.name);
  for (const job of all) {
    const body = job.lines.join('\n');
    const isGate = gateJobs.includes(job.name);
    if (!isGate && /canonical-admission/.test(body)) add('GATE_ENVIRONMENT_MISUSE', `job ${job.name}: canonical-admission only as the scalar \`environment: canonical-admission\` of the gate job`);
    if (isGate) {
      if (!ADMITS.test(text)) add('GATE_ENVIRONMENT_MISUSE', `job ${job.name}: only the canonical-admit workflow may use the canonical-admission environment`);
      if (!/^\s{4}permissions:\s*\{\}\s*$/m.test(body)) add('GATE_JOB_NOT_INERT', `job ${job.name}: the gate job holds no permission (permissions: {})`);
      if (/uses:|secrets\.|actions\/checkout|\$\{\{|^\s{4}(env|services|container):/m.test(body)) add('GATE_JOB_NOT_INERT', `job ${job.name}: the gate job uses no action, checkout, secret, expression, env, service or container`);
    }
    if (ADMITS.test(body)) {
      const needs = job.lines.map((l) => /^\s{4}needs:\s*(.+)$/.exec(l)).filter(Boolean).flatMap((m) => m[1].split(/[\s,[\]]+/).filter(Boolean));
      if (!needs.some((n) => gateJobs.includes(n))) add('GATE_NOT_REQUIRED', `job ${job.name}: the admitting job must need the canonical-admission gate job`);
    }
    const hasEnv = /^\s{4}environment:\s*canonical-custody\s*$/m.test(body);
    if (/secrets\.CANONICAL_CUSTODY_/.test(body) && !hasEnv) add('SECRET_OUTSIDE_ENVIRONMENT', `job ${job.name}: custody App secrets outside the canonical-custody environment`);
    const ifLine = job.lines.find((l) => /^ {4}if:/.test(l)) || '';
    if (trig.includes('pull_request_target') && /pull_request_target/.test(ifLine) && !ifLine.includes(`github.event.pull_request.base.ref == '${BASE}'`)) add('BASE_CONDITION', `job ${job.name}: pull_request_target job must be bound to the ${BASE} base`);
    if (!ifLine && trig.length > 1) add('BASE_CONDITION', `job ${job.name}: route each job explicitly by event`);
    if ((hasEnv || isGate) && !ifLine.includes(`github.ref == 'refs/heads/${BASE}'`)) add('REF_GUARD', `job ${job.name}: a canonical-custody or canonical-admission environment job must be guarded by github.ref == refs/heads/${BASE} (defence in depth; the environment branch policy is the control)`);
    for (const st of steps(job)) {
      const s = st.join('\n');
      if (/uses:\s*actions\/checkout@/.test(s)) {
        if (!SHA_REF_IN_STEP.test(s) && !(pushOnly && BEFORE_REF.test(s))) add('CHECKOUT_NOT_BASE', `job ${job.name}: checkout must pin ref: \${{ github.sha }} (the base commit of this workflow definition)`);
        if (!/persist-credentials:\s*false/.test(s)) add('CHECKOUT_NOT_BASE', `job ${job.name}: checkout must set persist-credentials: false`);
      }
    }
  }
  return errors;
}

module.exports = { lintWorkflow, triggers, triggerTypes, jobs };
