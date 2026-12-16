#!/usr/bin/env node
'use strict';
// canonical-custody CLI, run by the base-branch custody workflows only.
//
//   custody.cjs check      PR_NUMBER                      (pull_request_target)
//   custody.cjs relay      HEAD_SHA                       (workflow_run after a review event)
//   custody.cjs sweep                                     (schedule / manual recovery sweep)
//   custody.cjs admit      PR_NUMBER EXPECTED_HEAD_SHA    (canonical-admit, Class A only)
//   custody.cjs verify     BEFORE_SHA AFTER_SHA FORCED    (push to canonical; GITHUB_TOKEN)
//   custody.cjs readiness                                 (B5 pre-flight on the checked-out base; no network)
//
// Path coverage (E3R1 C4) is part of the custody decision itself, not a separate job.
//
// Inputs come from the environment, never from interpolated script text.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const G = require('./lib/github.cjs');
const O = require('./lib/orchestrate.cjs');

// Recovery-sweep budget (CAE-01, 2026-12-07). See runSweep in lib/orchestrate.cjs.
const SWEEP_MAX_EVALUATIONS = 15;
const SWEEP_RATE_RESERVE = 1500;
const K = require('./lib/contract.cjs');

const CANONICAL = 'clean-main-no-secrets';
const env = (k) => (process.env[k] || '').trim();

function summary(md) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  console.log(md);
}

function need(k, re) {
  const v = env(k);
  if (!v || (re && !re.test(v))) throw new Error(`${k} missing or malformed`);
  return v;
}

// Custody modes post as the dedicated GitHub App (E3 T2): mint an installation token from the
// App id + private key held only in the canonical-custody environment (E3R1 C1). Absent → RED.
async function appInstallationToken(repo, mode) {
  const appId = env('CUSTODY_APP_ID');
  const key = process.env.CUSTODY_APP_PRIVATE_KEY || '';
  if (!/^\d+$/.test(appId) || !key.includes('PRIVATE KEY')) {
    throw new Error('custody App credentials absent from the canonical-custody environment (CANONICAL_CUSTODY_APP_ID / CANONICAL_CUSTODY_APP_PRIVATE_KEY): failing RED');
  }
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 60, exp: now + 540, iss: appId })}`;
  const jwt = `${unsigned}.${crypto.createSign('RSA-SHA256').update(unsigned).sign(key).toString('base64url')}`;
  const call = async (method, url, body) => {
    const res = await fetch(`https://api.github.com${url}`, { method, headers: { authorization: `Bearer ${jwt}`, accept: 'application/vnd.github+json', 'user-agent': 'soullab-canonical-custody', 'x-github-api-version': '2022-11-28' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${data && data.message}`);
    return data;
  };
  const inst = await call('GET', `/repos/${repo}/installation`);
  const tok = await call('POST', `/app/installations/${inst.id}/access_tokens`, { repositories: [repo.split('/')[1]], permissions: G.installationPermissions(mode) });
  return tok.token;
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'readiness') {
    const root = path.resolve(__dirname, '../..');
    const read = (p) => { try { return { text: fs.readFileSync(path.join(root, p), 'utf8') }; } catch (e) { return e.code === 'ENOENT' ? { absent: true } : { unavailable: true }; } };
    const r = require('./lib/decision.cjs').bootstrapReadiness({ contract: read(K.CONTRACT_PATH), custodians: read(K.CUSTODIANS_PATH) });
    summary(r.ready
      ? 'canonical-custody readiness: READY. The base can admit Class A; the founder may make canonical-custody a required check (B5).'
      : `canonical-custody readiness: NOT READY (${r.reasons.join(', ')}). Do not make canonical-custody a required check on this base: every Class A PR, the activation PR included, would be refused.`);
    return r.ready ? 0 : 1;
  }
  const repo = need('GITHUB_REPOSITORY', /^[\w.-]+\/[\w.-]+$/);
  const appModes = ['check', 'relay', 'sweep', 'admit'];
  const gh = G.client({ token: appModes.includes(mode) ? await appInstallationToken(repo, mode) : need('GH_TOKEN') });
  // canonical-admit only: GITHUB_RUN_ID and the job's GITHUB_TOKEN (actions: read) read this
  // run's canonical-admission approvals (founder interim gate). Absent → the gate fails closed.
  const gateGh = mode === 'admit' && env('GATE_TOKEN') ? G.client({ token: env('GATE_TOKEN') }) : undefined;
  const p = () => G.ports(gh, { repo, canonicalBranch: CANONICAL, appId: env('CUSTODY_APP_ID') || undefined, runId: mode === 'admit' ? env('GITHUB_RUN_ID') : undefined, gateGh });

  if (mode === 'check') {
    const r = await O.runCheck(p(), { prNumber: Number(need('PR_NUMBER', /^\d+$/)), headHint: env('HEAD_HINT') || undefined });
    summary(`canonical-custody check: ${r.posted === null ? 'not a canonical PR; nothing posted' : `${r.result ? `${r.result.decision} · ${r.result.reason}` : r.posted}`}`);
    return r.posted === 'success' || r.posted === null ? 0 : 1;
  }
  if (mode === 'relay') {
    const r = await O.runRelay(p(), { headSha: need('HEAD_SHA', /^[0-9a-f]{40}$/) });
    summary(`relay re-evaluated: ${r.evaluated.map((n) => `#${n}`).join(', ') || 'no open canonical PR at that head'}`);
    return 0;
  }
  if (mode === 'sweep') {
    // Budget: a sweep reads every open canonical PR's latest result (one call each) and then
    // refreshes at most SWEEP_MAX_EVALUATIONS heads (~12 calls each). It stops evaluating, never
    // resetting, below SWEEP_RATE_RESERVE remaining calls.
    const r = await O.runSweep(p(), { maxEvaluations: SWEEP_MAX_EVALUATIONS, reserve: SWEEP_RATE_RESERVE });
    summary(`recovery sweep re-evaluated ${r.evaluated.length} PR(s)${r.deferred && r.deferred.length ? `; ${r.deferred.length} deferred (rate reserve ${SWEEP_RATE_RESERVE})` : ''}${r.errors.length ? `; ${r.errors.length} error(s): ${r.errors.map((e) => `#${e.number} ${e.error}`).join('; ')}` : ''}`);
    return r.errors.length ? 1 : 0;
  }
  if (mode === 'admit') {
    const r = await O.runAdmit(p(), { prNumber: need('PR_NUMBER', /^\d+$/), expectedHeadSha: need('EXPECTED_HEAD_SHA', /^[0-9a-f]{40}$/) });
    summary(`canonical-admit: ${r.merged ? 'MERGED' : 'NOT MERGED'} · ${r.reason}${r.custody_label ? ` · ${r.custody_label}` : ''}`);
    return r.merged ? 0 : 1;
  }
  if (mode === 'verify') {
    const vp = G.verifierPorts(gh, { repo, canonicalBranch: CANONICAL, before: env('BEFORE_SHA'), after: need('AFTER_SHA', /^[0-9a-f]{40}$/), issueNumber: Number(need('EXCEPTION_ISSUE', /^\d+$/)), runId: env('GITHUB_RUN_ID') });
    const r = await O.runVerify(vp, { issueNumber: Number(env('EXCEPTION_ISSUE')), forced: env('FORCED') === 'true' });
    // completed=true tells the workflow's always() step that judgment happened (exceptions
    // included); without it the step records VERIFIER_DID_NOT_COMPLETE on #1913.
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'completed=true\n');
    summary(`post-admission verifier: ${r.exceptions.length} exception(s), ${r.records.length} interim record(s)${r.exceptions.map((x) => `\n- ${x.sha}: ${x.reasons.join(', ')}`).join('')}`);
    return r.exceptions.length ? 1 : 0;
  }
  throw new Error(`unknown mode ${mode}`);
}

main().then((code) => process.exit(code), (e) => {
  console.error(`canonical-custody: ${e && e.stack ? e.stack : e}`);
  process.exit(1);
});
