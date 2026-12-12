'use strict';
// canonical-custody orchestration over injected ports. The ports are the only I/O; the
// GitHub adapter supplies real ones (lib/github.cjs), the falsifier suite supplies fakes.
//
//   runCheck   pull_request_target / relay / sweep: the required check, phase 'check'
//   runAdmit   canonical-admit: evaluate, post, re-fetch, compare fingerprint, merge (E3R1 B)
//   runSweep   base-branch recovery sweep (E3R1 B residual ii)
//   runRelay   review-event relay via workflow_run (E3 T5)
//   runVerify  post-admission verifier (E3R1 B, E1 invariant 8)

const D = require('./decision.cjs');

const CHECK_NAME = 'canonical-custody';

// Audit L1 (#1913 issuecomment-7467099973): strings that come from a PR or from an API error
// (file paths, logins, error messages) must never shape the markdown or the merge message they
// appear in. plain(): one line, no control or bidi characters, capped. codeSpan(): plain()
// inside an inline code span whose fence is longer than any backtick run it contains.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const PLAIN_MAX = 300;
const GAPS_LISTED = 50;

function plain(v, max = PLAIN_MAX) {
  let t = String(v === undefined || v === null ? '' : v).replace(UNSAFE, ' ');
  if (t.length > max) t = `${t.slice(0, max - 1)}…`;
  return t;
}

function codeSpan(v) {
  const t = plain(v).replace(/`{4,}/g, '```');
  const longest = Math.max(0, ...(t.match(/`+/g) || []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = t === '' || t.startsWith('`') || t.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${t}${pad}${fence}`;
}

function title(result) {
  return `${result.decision} · ${result.reason}`;
}

function summary(result, extra = []) {
  const lines = [
    `**${result.decision} · ${result.reason}** (phase \`${result.phase}\`)`,
    '',
    `- effective_class: \`${result.effective_class || 'unresolved'}\``,
    `- frontier_required: \`${result.frontier_required === true}\``,
  ];
  if (result.custody_mode) lines.push(`- custody_mode: \`${result.custody_mode}\``);
  if (result.custody_label) lines.push(`- **${result.custody_label}**`);
  if (result.reviewer) lines.push(`- reviewer: ${codeSpan(result.reviewer.login)} (id ${plain(result.reviewer.id)})`);
  if (result.approver) lines.push(`- approver: ${codeSpan(result.approver.login)} (id ${plain(result.approver.id)}), environment \`canonical-admission\` on canonical-admit run ${plain(result.admit_run_id)}`);
  if (result.gate_required) lines.push('- founder interim gate: Class A turns green only inside a `canonical-admit` run whose `canonical-admission` environment the founder approved for this PR and head');
  if (result.coverage_gaps && result.coverage_gaps.length) {
    lines.push('- new sacred-looking paths outside the Class A floor and not excluded (E3R1 C4). Add each to the floor, or to the excluded map with a reason, on the base first (a Class A change):');
    for (const g of result.coverage_gaps.slice(0, GAPS_LISTED)) lines.push(`  - ${codeSpan(g.path)} (${plain(g.keywords.concat(g.codeowners).join(', '))})`);
    if (result.coverage_gaps.length > GAPS_LISTED) lines.push(`  - … and ${result.coverage_gaps.length - GAPS_LISTED} more`);
  }
  if (result.custody_chain_satisfied) lines.push('- the custody chain holds; Class A turns green only inside `canonical-admit` (E3R1 B)');
  if (result.diagnostics && result.diagnostics.length) lines.push(`- diagnostics (no decision weight): ${result.diagnostics.map((d) => `\`${d}\``).join(', ')}`);
  return lines.concat(extra).join('\n');
}

async function runCheck(ports, { prNumber, headHint } = {}) {
  let state;
  try {
    state = await ports.getState(prNumber);
  } catch (e) {
    if (headHint) {
      const r = D.decide({ contract: null }, { phase: 'check' });
      await ports.postCompleted({ head_sha: headHint, conclusion: 'failure', title: 'INSTRUMENT_ERROR · CURRENT_PR_STATE_UNAVAILABLE', summary: summary(Object.assign(r, { reason: 'CURRENT_PR_STATE_UNAVAILABLE' }), [`- detail: ${codeSpan(e && e.message)}`]) });
      return { posted: 'failure' };
    }
    throw e;
  }
  // C2/C6: only PRs whose base is canonical are evaluated or posted at all.
  if (!state || !state.pr || state.pr.base_ref !== ports.canonicalBranch || typeof state.pr.head_sha !== 'string') return { posted: null };
  // a closed or merged PR is not re-posted (canonical-admit's always() reset is then a no-op)
  if (state.pr.state !== undefined && state.pr.state !== 'open') return { posted: null };

  const run = await ports.startCheck({ head_sha: state.pr.head_sha, external_id: D.checkExternalId(state) });
  const result = D.decide(state, { phase: 'check' });
  await ports.completeCheck(run, { conclusion: result.conclusion, title: title(result), summary: summary(result) });
  return { posted: result.conclusion, result };
}

function mergeMessage(result, fingerprint, prNumber, sha) {
  const lines = [
    `CAE-01 canonical-admit: PR #${prNumber} at ${sha}`,
    '',
    `Canonical-Admission: canonical-admit`,
    `Canonical-Admission-Fingerprint: ${fingerprint}`,
    `Canonical-Custody-Mode: ${plain(result.custody_mode)}`,
  ];
  if (result.custody_mode === 'founder_interim_gate') {
    lines.push(`Canonical-Admit-Run: ${plain(result.admit_run_id)}`, `Canonical-Custody-Approver: ${plain(result.approver.login)} (${plain(result.approver.id)})`);
  } else {
    lines.push(`Canonical-Custody-Reviewer: ${plain(result.reviewer.login)} (${plain(result.reviewer.id)})`);
  }
  if (result.custody_label) lines.push('', plain(result.custody_label));
  return lines.join('\n');
}

async function runAdmit(ports, { prNumber, expectedHeadSha } = {}) {
  if (!/^[0-9]+$/.test(String(prNumber))) throw new Error('pr_number must be digits');
  if (!/^[0-9a-f]{40}$/.test(String(expectedHeadSha))) throw new Error('expected_head_sha must be a 40-hex SHA');
  const n = Number(prNumber);
  let successPosted = false;
  const red = async (reason, decision = 'REFUSAL', extra = []) => {
    await ports.postCompleted({ head_sha: expectedHeadSha, conclusion: 'failure', title: `${decision} · ${reason}`, summary: [`**${decision} · ${reason}** (canonical-admit)`].concat(extra).join('\n') });
  };

  // Founder interim gate: the approvals of THIS canonical-admit run are read with the state,
  // and again before the merge (they are in the admission fingerprint).
  const read = async () => {
    const s = await ports.getState(n);
    if (s && s.pr && s.pr.base_ref === ports.canonicalBranch && ports.getGateEvidence) {
      try {
        s.gate = await ports.getGateEvidence();
      } catch (e) {
        s.gate = { unavailable: true, error: String(e && e.message) };
      }
    }
    return s;
  };

  let s1;
  try {
    s1 = await read();
  } catch (e) {
    await red('CURRENT_PR_STATE_UNAVAILABLE', 'INSTRUMENT_ERROR', [`- detail: ${codeSpan(e && e.message)}`]);
    return { merged: false, reason: 'CURRENT_PR_STATE_UNAVAILABLE' };
  }
  if (!s1 || !s1.pr || s1.pr.base_ref !== ports.canonicalBranch) return { merged: false, reason: 'NON_CANONICAL_BASE' };

  const run = await ports.startCheck({ head_sha: s1.pr.head_sha, external_id: D.checkExternalId(s1) });
  try {
    if (s1.pr.head_sha !== expectedHeadSha) {
      await ports.completeCheck(run, { conclusion: 'failure', title: 'REFUSAL · ADMISSION_HEAD_MISMATCH', summary: `canonical-admit was dispatched for ${codeSpan(expectedHeadSha)}; the PR head is ${codeSpan(s1.pr.head_sha)}.` });
      return { merged: false, reason: 'ADMISSION_HEAD_MISMATCH' };
    }
    const r1 = D.decide(s1, { phase: 'admit' });
    if (r1.decision !== 'PASS') {
      await ports.completeCheck(run, { conclusion: 'failure', title: title(r1), summary: summary(r1) });
      return { merged: false, reason: r1.reason };
    }
    if (r1.reason === 'NON_CLASS_A') {
      // canonical-admit is the Class A instrument only; B/C keep the ordinary merge.
      const rc = D.decide(s1, { phase: 'check' });
      await ports.completeCheck(run, { conclusion: rc.conclusion, title: title(rc), summary: summary(rc, ['- canonical-admit does not merge non-Class-A PRs.']) });
      return { merged: false, reason: 'ADMISSION_NOT_CLASS_A' };
    }

    const fp1 = D.admissionFingerprint(s1);
    await ports.completeCheck(run, { conclusion: 'success', title: title(r1), summary: summary(r1, ['', `admission fingerprint \`${fp1}\``]) });
    successPosted = true;

    // E3R1 B step 5: re-fetch reviews and records just before the merge call.
    const s2 = await read();
    const fp2 = D.admissionFingerprint(s2);
    if (fp2 !== fp1) {
      await red('ADMISSION_FINGERPRINT_CHANGED', 'REFUSAL', [`- evaluated \`${fp1}\``, `- before merge \`${fp2}\``]);
      return { merged: false, reason: 'ADMISSION_FINGERPRINT_CHANGED' };
    }
    const r2 = D.decide(s2, { phase: 'admit' });
    if (r2.decision !== 'PASS' || r2.reason === 'NON_CLASS_A') {
      await red(r2.reason, r2.decision);
      return { merged: false, reason: r2.reason };
    }

    try {
      await ports.merge({ prNumber: n, sha: expectedHeadSha, commit_title: `CAE-01 canonical-admit #${n}`, commit_message: mergeMessage(r2, fp2, n, expectedHeadSha) });
    } catch (e) {
      await red('ADMISSION_MERGE_FAILED', 'INSTRUMENT_ERROR', [`- detail: ${codeSpan(e && e.message)}`]);
      return { merged: false, reason: 'ADMISSION_MERGE_FAILED' };
    }
    return { merged: true, reason: r2.reason, custody_mode: r2.custody_mode, custody_label: r2.custody_label || null, admit_run_id: r2.admit_run_id };
  } catch (e) {
    // never leave a success behind on an unfinished admission
    if (successPosted) await red('ADMISSION_FAULT', 'INSTRUMENT_ERROR', [`- detail: ${codeSpan(e && e.message)}`]);
    else await ports.completeCheck(run, { conclusion: 'failure', title: 'INSTRUMENT_ERROR · ADMISSION_FAULT', summary: `- detail: ${codeSpan(e && e.message)}` });
    return { merged: false, reason: 'ADMISSION_FAULT' };
  }
}

const NON_CLASS_A_TITLE = /^PASS · NON_CLASS_A$/;

function stamp(l) {
  const t = l ? Date.parse(l.completed_at || l.started_at) : NaN;
  return Number.isFinite(t) ? t : 0;
}

// Recovery-sweep plan (E3R1 B residual ii; review of #2574, item 3). Pure, so coverage is
// provable offline.
//   reset    every success that is not a recorded NON_CLASS_A result. A Class A success on an
//            open PR can only be an unfinished admission. Always, never capped.
//   evaluate heads with no result or an unfinished one first, then NON_CLASS_A successes, least
//            recently evaluated first, up to maxEvaluations.
// Settled REDs are not re-evaluated: they fail closed, and every PR event re-evaluates them.
// Each evaluation posts a newer result, so a PR evaluated in one sweep moves behind every PR
// that was not: N candidates are all evaluated within ceil(N / maxEvaluations) sweeps.
function sweepPlan(entries, { maxEvaluations = 60 } = {}) {
  const reset = [];
  const queue = [];
  for (const e of entries) {
    const l = e.latest;
    if (l && l.status === 'completed' && l.conclusion === 'success' && !NON_CLASS_A_TITLE.test(String(l.title || ''))) reset.push(e.number);
    else if (!l || l.status !== 'completed') queue.push({ number: e.number, tier: 0, at: stamp(l) });
    else if (l.conclusion === 'success') queue.push({ number: e.number, tier: 1, at: stamp(l) });
  }
  queue.sort((a, b) => a.tier - b.tier || a.at - b.at || a.number - b.number);
  return { reset, evaluate: queue.slice(0, maxEvaluations).map((q) => q.number) };
}

// Rate budget (CAE-01, 2026-12-07): with several hundred open canonical PRs a sweep every ten
// minutes exhausted the custody App's hourly installation budget, and the sweep itself began to
// fail. Resets are never deferred: they read only what the sweep already holds and they are the
// sweep's safety duty. Evaluations stop once the remaining budget falls below `reserve`, so the
// custody check on new heads, the review relay and canonical-admit keep headroom. Deferred
// evaluations are not errors; staleness ordering picks them up in a later sweep.
async function runSweep(ports, { maxEvaluations = 60, reserve = 0 } = {}) {
  const prs = await ports.listOpenCanonicalPrs();
  const errors = [];
  const entries = [];
  for (const pr of prs) {
    let latest = null;
    try {
      latest = await ports.latestCustodyCheck(pr.head_sha);
    } catch (e) {
      errors.push({ number: pr.number, error: String(e && e.message) });
    }
    entries.push({ number: pr.number, head_sha: pr.head_sha, latest });
  }
  const plan = sweepPlan(entries, { maxEvaluations });
  const heads = new Map(entries.map((e) => [e.number, e.head_sha]));
  const evaluated = [];
  const deferred = [];
  const lowBudget = () => {
    const b = reserve > 0 && typeof ports.rateBudget === 'function' ? ports.rateBudget() : null;
    return !!b && Number.isFinite(b.remaining) && b.remaining < reserve;
  };
  for (const n of plan.reset) {
    try {
      await runCheck(ports, { prNumber: n, headHint: heads.get(n) });
      evaluated.push(n);
    } catch (e) {
      errors.push({ number: n, error: String(e && e.message) });
    }
  }
  for (const n of plan.evaluate) {
    if (lowBudget()) { deferred.push(n); continue; }
    try {
      await runCheck(ports, { prNumber: n, headHint: heads.get(n) });
      evaluated.push(n);
    } catch (e) {
      errors.push({ number: n, error: String(e && e.message) });
    }
  }
  return { evaluated, reset: plan.reset, errors, deferred };
}

async function runRelay(ports, { headSha } = {}) {
  if (!/^[0-9a-f]{40}$/.test(String(headSha))) throw new Error('relay needs a 40-hex head SHA');
  const prs = await ports.listOpenCanonicalPrsForHead(headSha);
  const evaluated = [];
  for (const pr of prs) {
    await runCheck(ports, { prNumber: pr.number, headHint: headSha });
    evaluated.push(pr.number);
  }
  return { evaluated };
}

function verifierComment(sha, v) {
  const r = v.result || {};
  if (v.status === 'EXCEPTION') {
    return [
      `<!-- cae-verifier:${sha} -->`,
      `### CAE-01 · post-admission verifier · EXCEPTION · \`${sha}\``,
      '',
      `A Class A change reached \`clean-main-no-secrets\` without a satisfied, gated admission. This is a detection record, not a ruling (E3R1 B; E1 §4.2: no bypass presents as a gated admission).`,
      '',
      `- reasons: ${v.reasons.map((x) => `\`${x}\``).join(', ')}`,
      r.decision ? `- custody chain at merge: \`${r.decision} · ${r.reason}\`` : '- custody chain at merge: not evaluated',
      r.custody_label ? `- **${r.custody_label}**` : '',
      v.pr_number ? `- PR: #${v.pr_number}` : '- PR: none (direct push)',
      '',
      'Raised automatically by `canonical-custody-verify`. An exception record in the `docs/governance/PR_<n>_…_EXCEPTION` form is owed.',
    ].filter((x) => x !== '').join('\n');
  }
  return [
    `<!-- cae-verifier-record:${sha} -->`,
    `### CAE-01 · admission record · \`${sha}\``,
    '',
    `- **${v.custody_label}**`,
    r.approver
      ? `- custody_mode: ${codeSpan(v.custody_mode)} · approver ${codeSpan(r.approver.login)} (id ${plain(r.approver.id)}) · environment \`canonical-admission\` · canonical-admit run ${plain(r.admit_run_id)}`
      : `- custody_mode: ${codeSpan(v.custody_mode)} · reviewer ${codeSpan(r.reviewer ? r.reviewer.login : '?')}`,
    v.pr_number ? `- PR: #${v.pr_number}` : '',
    '',
    'Admitted through `canonical-admit` under founder interim custody. Recorded as not independent concurrence; it is not two-person review.',
    r.approver ? 'The approving account is agent-reachable: this record shows that the gate was approved by that account, not that a human pressed it.' : '',
  ].filter((x) => x !== '').join('\n');
}

async function runVerify(ports, { issueNumber, forced = false } = {}) {
  const walk = await ports.listFirstParentCommits();
  const shas = Array.isArray(walk) ? walk : walk.shas;
  const exceptions = [];
  const records = [];
  // Review of #2574, item 7: a rewrite or an unfinished walk is itself an exception, never silence.
  const pushReasons = [];
  if (forced) pushReasons.push('HISTORY_REWRITTEN');
  if (!Array.isArray(walk) && walk.incomplete) pushReasons.push('VERIFIER_WALK_INCOMPLETE');
  if (pushReasons.length) {
    const tip = shas[0] || 'unknown';
    const v = { status: 'EXCEPTION', reasons: pushReasons };
    exceptions.push(Object.assign({ sha: tip }, v));
    const marker = `<!-- cae-verifier-push:${tip} -->`;
    if (!(await ports.hasIssueMarker(marker))) await ports.postIssueComment(`${marker}\n${verifierComment(tip, v)}`, issueNumber);
  }
  for (const sha of shas) {
    let ev;
    try {
      ev = await ports.getMergeEvidence(sha);
    } catch (e) {
      ev = { unavailable: true, error: String(e && e.message) };
    }
    const v = Object.assign(D.verifyAdmission(ev), { pr_number: ev && ev.pr_number });
    if (v.status === 'EXCEPTION') {
      exceptions.push(Object.assign({ sha }, v));
      const marker = `<!-- cae-verifier:${sha} -->`;
      if (!(await ports.hasIssueMarker(marker))) await ports.postIssueComment(verifierComment(sha, v), issueNumber);
    } else if (v.status === 'ADMITTED' && (v.custody_mode === 'founder_interim' || v.custody_mode === 'founder_interim_gate')) {
      records.push(Object.assign({ sha }, v));
      const marker = `<!-- cae-verifier-record:${sha} -->`;
      if (!(await ports.hasIssueMarker(marker))) await ports.postIssueComment(verifierComment(sha, v), issueNumber);
    }
  }
  return { exceptions, records };
}

module.exports = { CHECK_NAME, runCheck, runAdmit, runSweep, runRelay, runVerify, sweepPlan, summary, mergeMessage, codeSpan, plain };
