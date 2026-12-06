#!/usr/bin/env node
'use strict';
// canonical-custody CLI, run by the base-branch custody workflows only.
//
//   custody.cjs check      PR_NUMBER                      (pull_request_target)
//   custody.cjs relay      HEAD_SHA                       (workflow_run after a review event)
//   custody.cjs sweep                                     (schedule / manual recovery sweep)
//   custody.cjs admit      PR_NUMBER EXPECTED_HEAD_SHA    (canonical-admit, Class A only)
//   custody.cjs verify     BEFORE_SHA AFTER_SHA           (push to canonical; GITHUB_TOKEN)
//   custody.cjs coverage   PR_NUMBER                      (path-coverage falsifier; GITHUB_TOKEN)
//
// Inputs come from the environment, never from interpolated script text.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const G = require('./lib/github.cjs');
const O = require('./lib/orchestrate.cjs');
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
async function appInstallationToken(repo) {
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
  const tok = await call('POST', `/app/installations/${inst.id}/access_tokens`, { repositories: [repo.split('/')[1]] });
  return tok.token;
}

async function main() {
  const mode = process.argv[2];
  const repo = need('GITHUB_REPOSITORY', /^[\w.-]+\/[\w.-]+$/);
  const appModes = ['check', 'relay', 'sweep', 'admit'];
  const gh = G.client({ token: appModes.includes(mode) ? await appInstallationToken(repo) : need('GH_TOKEN') });
  const p = () => G.ports(gh, { repo, canonicalBranch: CANONICAL, appId: env('CUSTODY_APP_ID') || undefined });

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
    const r = await O.runSweep(p());
    summary(`recovery sweep re-evaluated ${r.evaluated.length} PR(s)${r.errors.length ? `; ${r.errors.length} error(s): ${r.errors.map((e) => `#${e.number} ${e.error}`).join('; ')}` : ''}`);
    return r.errors.length ? 1 : 0;
  }
  if (mode === 'admit') {
    const r = await O.runAdmit(p(), { prNumber: need('PR_NUMBER', /^\d+$/), expectedHeadSha: need('EXPECTED_HEAD_SHA', /^[0-9a-f]{40}$/) });
    summary(`canonical-admit: ${r.merged ? 'MERGED' : 'NOT MERGED'} · ${r.reason}${r.custody_label ? ` · ${r.custody_label}` : ''}`);
    return r.merged ? 0 : 1;
  }
  if (mode === 'verify') {
    const vp = G.verifierPorts(gh, { repo, canonicalBranch: CANONICAL, before: env('BEFORE_SHA'), after: need('AFTER_SHA', /^[0-9a-f]{40}$/), issueNumber: Number(need('EXCEPTION_ISSUE', /^\d+$/)) });
    const r = await O.runVerify(vp, { appBotLogin: env('CUSTODY_APP_BOT_LOGIN'), issueNumber: Number(env('EXCEPTION_ISSUE')) });
    summary(`post-admission verifier: ${r.exceptions.length} exception(s), ${r.records.length} interim record(s)${r.exceptions.map((x) => `\n- ${x.sha}: ${x.reasons.join(', ')}`).join('')}`);
    return r.exceptions.length ? 1 : 0;
  }
  if (mode === 'coverage') {
    const contractText = fs.readFileSync(path.resolve(__dirname, '../../', K.CONTRACT_PATH), 'utf8');
    const codeownersText = fs.readFileSync(path.resolve(__dirname, '../../.github/CODEOWNERS'), 'utf8');
    const added = await G.addedPaths(gh, { repo, prNumber: need('PR_NUMBER', /^\d+$/) });
    const v = K.coverageViolations({ addedPaths: added, contract: K.parseContract(contractText), codeownersText });
    summary(v.length
      ? `canonical-path-coverage FAILED: sacred-looking paths outside the Class A floor and not excluded (E3R1 C4):\n${v.map((x) => `- \`${x.path}\` (${[...x.keywords, ...x.codeowners].join(', ')})`).join('\n')}\nAdd each to the floor or to the contract's excluded map with a reason (a Class A change).`
      : `canonical-path-coverage: ${added.length} added path(s), none outside the floor.`);
    return v.length ? 1 : 0;
  }
  throw new Error(`unknown mode ${mode}`);
}

main().then((code) => process.exit(code), (e) => {
  console.error(`canonical-custody: ${e && e.stack ? e.stack : e}`);
  process.exit(1);
});
