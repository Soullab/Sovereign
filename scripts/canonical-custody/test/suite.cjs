'use strict';
// The whole offline falsifier suite as plain checks, runnable against any copy of lib/.
// custody.test.cjs runs it against the real lib/; mutation.test.cjs runs it against each mutant.
// A check returns { id, ok, detail }. Nothing here reads the network.

const fs = require('fs');
const path = require('path');
const { FIXTURES, helpers, ids, GATE, CONTRACT_TEXT, SHIPPED_CUSTODIANS_TEXT, CANDIDATE_CUSTODIANS_TEXT, FOUNDER_INTERIM_LABEL, REPO } = require('./fixtures.cjs');

const { state, review, reviews, record, interimRecord, custodiansSrc, body, files, commit, commits, activatedShippedText, gate, gateState, approval } = helpers;
const { H0, H1, H2, C1, COVENANT, SOULLAB } = ids;

function load(libDir) {
  return {
    D: require(path.join(libDir, 'decision.cjs')),
    O: require(path.join(libDir, 'orchestrate.cjs')),
    L: require(path.join(libDir, 'lint.cjs')),
    K: require(path.join(libDir, 'contract.cjs')),
    G: require(path.join(libDir, 'github.cjs')),
  };
}

function sameSet(a, b) {
  const x = [...new Set(a || [])].sort();
  const y = [...new Set(b || [])].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

function matches(got, exp) {
  if (!got || got.decision !== exp.decision || got.reason !== exp.reason) return false;
  if ('diagnostics' in exp && !sameSet(got.diagnostics, exp.diagnostics)) return false;
  if ('frontier_required' in exp && got.frontier_required !== exp.frontier_required) return false;
  if ('custody_mode' in exp && got.custody_mode !== exp.custody_mode) return false;
  if ('custody_label' in exp && got.custody_label !== exp.custody_label) return false;
  return true;
}

function brief(r) {
  if (!r) return String(r);
  return `${r.decision} ${r.reason}${r.diagnostics && r.diagnostics.length ? ` diag=${r.diagnostics.join(',')}` : ''}${r.frontier_required ? ' frontier_required' : ''}${r.custody_mode ? ` mode=${r.custody_mode}` : ''}`;
}

// ── fake ports ───────────────────────────────────────────────────────────
function fakePorts(states, extra = {}) {
  const calls = [];
  let i = 0;
  let gi = 0;
  const ports = {
    canonicalBranch: 'clean-main-no-secrets',
    calls,
    async getState(n) {
      calls.push(['getState', n]);
      const s = Array.isArray(states) ? states[Math.min(i++, states.length - 1)] : states;
      if (s instanceof Error) throw s;
      return s;
    },
    async startCheck(a) { calls.push(['startCheck', a]); return { id: calls.length, head_sha: a.head_sha }; },
    async completeCheck(run, a) { calls.push(['completeCheck', Object.assign({ run_id: run && run.id }, a)]); },
    async postCompleted(a) { calls.push(['postCompleted', a]); },
    async getGateEvidence() {
      calls.push(['getGateEvidence']);
      const g = Array.isArray(extra.gates) ? extra.gates[Math.min(gi++, extra.gates.length - 1)] : extra.gate;
      if (g instanceof Error) throw g;
      return g;
    },
    async merge(a) { calls.push(['merge', a]); if (extra.mergeThrows) throw new Error('merge refused'); return { merged: true, sha: 'm'.repeat(40) }; },
    async listOpenCanonicalPrs() { calls.push(['listOpenCanonicalPrs']); return extra.openPrs || []; },
    async latestCustodyCheck(sha) { calls.push(['latestCustodyCheck', sha]); return (extra.latest || {})[sha] || null; },
    async listOpenCanonicalPrsForHead(sha) { calls.push(['listOpenCanonicalPrsForHead', sha]); return (extra.prsForHead || {})[sha] || []; },
    async listFirstParentCommits() { return extra.pushed || []; },
    async getMergeEvidence(sha) { const e = (extra.evidence || {})[sha]; if (e instanceof Error) throw e; return e; },
    async hasIssueMarker(m) { return (extra.markers || []).includes(m); },
    async postIssueComment(b) { calls.push(['postIssueComment', b]); },
    log() {},
  };
  return ports;
}

// A fake GitHub for gatherState. over.pr(): fields merged into each pulls/7 read; over.pulls:
// the commits/{sha}/pulls listing.
function adapterFetch(over = {}) {
  const PRH = 'f'.repeat(40);
  const TIP = 'e'.repeat(40);
  const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
  return async (url) => {
    if (/\/pulls\/7$/.test(url)) {
      const extra = over.pr ? over.pr() : {};
      return json(Object.assign({ number: 7, base: { ref: 'clean-main-no-secrets', sha: TIP }, head: { sha: PRH }, body: '', labels: [], user: SOULLAB, changed_files: 1, commits: 1 }, extra));
    }
    if (/branches\/clean-main-no-secrets$/.test(url)) return json({ commit: { sha: TIP } });
    if (/\/files\?/.test(url)) return json([{ filename: 'lib/safety/x.ts', status: 'modified' }]);
    if (/\/commits\?/.test(url)) return json([{ sha: PRH, commit: { message: 'x', author: {}, committer: {} }, author: SOULLAB, committer: SOULLAB }]);
    if (/\/reviews\?/.test(url)) return json([]);
    if (/\/pulls(\?|$)/.test(url)) return json(over.pulls || [{ state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } }]);
    if (/\/contents\//.test(url)) return json({ type: 'file', sha: 'blob', encoding: 'base64', content: Buffer.from('{}').toString('base64') });
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '{"message":"nf"}' };
  };
}

// Every input the admission judgment depends on moves the fingerprint (one check per field).
function fingerprintChecks(D) {
  const base = state();
  const variants = {
    pr: state({ pr: { number: 4243 } }),
    base_sha: state({ pr: { base_sha: 'c'.repeat(40) } }),
    head_sha: state({ pr: { head_sha: H2 } }),
    contract_blob: state({ contract: { blob_sha: 'c-other', text: CONTRACT_TEXT } }),
    custodians_blob: state({ custodians: custodiansSrc([record(C1)], 'k-other') }),
    codeowners_blob: state({ codeowners: Object.assign({}, base.codeowners, { blob_sha: 'o-other' }) }),
    custodians_head_blob: state({ custodians_head: custodiansSrc([record(C1)], 'k-head') }),
    declaration: state({ pr: { body: body(['Class B']) } }),
    trailers: state({ commits: commits(commit(H1, { message: 'feat: x\n\nCanonical-Class: A' })) }),
    paths: state({ files: files('lib/safety/other.ts') }),
    reviews: state({ reviews: reviews(review(C1), review(ids.C2, { state: 'COMMENTED' })) }),
    commits: state({ commits: commits(commit(H0), commit(H1)) }),
    gate: state({ gate: gate() }),
  };
  const f0 = D.admissionFingerprint(base);
  return Object.entries(variants).map(([k, s]) => [`FP·${k} · the admission fingerprint covers ${k}`, () => D.admissionFingerprint(s) !== f0]);
}

// A world of open canonical PRs whose latest custody results the sweep reads and its own
// evaluations update (each evaluation posts a newer result, as the real check run would).
const green = (i) => ({ status: 'completed', conclusion: 'success', title: 'PASS · NON_CLASS_A', completed_at: new Date((500 - i) * 1000).toISOString() });
function sweepWorld(n, initial, stateFor = () => null) {
  const heads = Array.from({ length: n }, (_, i) => (i + 1).toString(16).padStart(40, 'd'));
  const latest = {};
  heads.forEach((h, i) => { const v = initial(i); if (v) latest[h] = v; });
  let tick = 10000;
  const p = fakePorts(null, { openPrs: heads.map((h, i) => ({ number: i + 1, head_sha: h })) });
  const nonA = (i) => state({ pr: { number: i + 1, head_sha: heads[i], body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() });
  p.getState = async (num) => stateFor(num - 1, heads[num - 1]) || nonA(num - 1);
  p.latestCustodyCheck = async (sha) => latest[sha] || null;
  const post = (head, a) => { latest[head] = { status: 'completed', conclusion: a.conclusion, title: a.title, completed_at: new Date((tick += 1) * 1000).toISOString() }; };
  p.completeCheck = async (run, a) => { p.calls.push(['completeCheck', a]); post(run.head_sha, a); };
  p.postCompleted = async (a) => { p.calls.push(['postCompleted', a]); post(a.head_sha, a); };
  return { p, heads, latest };
}

const lastConclusion = (calls) => {
  const posts = calls.filter(([k]) => k === 'completeCheck' || k === 'postCompleted');
  return posts.length ? posts[posts.length - 1][1] : null;
};
const merged = (calls) => calls.filter(([k]) => k === 'merge');

// A line holding exactly one well-formed inline code span containing `needle`.
// CommonMark: the opening fence is the maximal leading backtick run, the closing fence the
// maximal trailing run; they must be equal, and no run of that length may occur inside.
function wellFormedSpan(out) {
  const lead = /^`+/.exec(out);
  const trail = /`+$/.exec(out);
  if (!lead || !trail || lead[0].length !== trail[0].length || out.length <= 2 * lead[0].length) return false;
  const k = lead[0].length;
  const inner = out.slice(k, out.length - k);
  return (inner.match(/`+/g) || []).every((r) => r.length !== k);
}
function isSafeCodeSpanLine(line, needle) {
  const m = /^ {2}- (`+ ?[\s\S]*? ?`+) \(/.exec(line);
  return !!m && wellFormedSpan(m[1]) && m[1].includes(needle);
}

// ── orchestration, verifier, lint and coverage checks ──────────────────────
function asyncChecks(M) {
  const { O, D } = M;
  const interimState = () => state({ custodians: custodiansSrc([interimRecord(COVENANT)]), reviews: reviews(review(COVENANT)) });
  const appBot = 'soullab-canonical-custody[bot]';
  const APP_BOT_ID = 990001;
  // #2574 review 6: the App's bot identity comes from the BASE contract (custody_app), never from
  // a repository variable an admin can edit.
  const appContract = { blob_sha: 'c-app', text: JSON.stringify(Object.assign(JSON.parse(CONTRACT_TEXT), { custody_app: { app_slug: 'soullab-canonical-custody', bot_login: appBot, bot_user_id: APP_BOT_ID } })) };
  const withApp = (s) => Object.assign({}, s, { contract: appContract });
  const prEvidence = (s, over = {}) => Object.assign({ kind: 'pr', state: withApp(s), dismissals: [], merged_at: '2026-12-06T13:00:00Z', merged_by: { login: appBot, id: APP_BOT_ID, type: 'Bot' }, pr_number: s.pr.number }, over);
  const SOULLAB_MERGER = { login: 'Soullab', id: SOULLAB.id, type: 'User' };

  return [
    ['O1 · T5: every evaluation goes in_progress before it concludes', async () => {
      const p = fakePorts(state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }));
      await O.runCheck(p, { prNumber: 4242 });
      const kinds = p.calls.map(([k]) => k).filter((k) => k !== 'getState');
      return kinds[0] === 'startCheck' && kinds[1] === 'completeCheck' && p.calls[2][1].conclusion === 'success';
    }],
    ['O2 · B5: an approved Class A PR is RED outside canonical-admit', async () => {
      const p = fakePorts(state());
      await O.runCheck(p, { prNumber: 4242 });
      const c = lastConclusion(p.calls);
      return c.conclusion === 'failure' && /CLASS_A_AWAITING_ADMISSION/.test(c.title) && merged(p.calls).length === 0;
    }],
    ['O3 · admission happy path: success posted, re-fetched, merged at the pinned SHA', async () => {
      const s = state();
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const m = merged(p.calls);
      const succ = p.calls.find(([k, a]) => k === 'completeCheck' && a.conclusion === 'success');
      const order = p.calls.map(([k]) => k);
      return r.merged === true && m.length === 1 && m[0][1].sha === H1 && !!succ
        && order.indexOf('completeCheck') < order.lastIndexOf('getState') && order.lastIndexOf('getState') < order.indexOf('merge')
        && /Canonical-Admission-Fingerprint: [0-9a-f]{64}/.test(m[0][1].commit_message);
    }],
    ['B4 · fingerprint changes between evaluation and merge: abort, RED re-posted, no merge', async () => {
      const s1 = state();
      const s2 = state({ reviews: reviews(review(C1), review(ids.C2, { state: 'COMMENTED' })) });
      const p = fakePorts([s1, s2]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const c = lastConclusion(p.calls);
      return r.merged === false && merged(p.calls).length === 0 && c.conclusion === 'failure' && /ADMISSION_FINGERPRINT_CHANGED/.test(c.title);
    }],
    ['B2 · dismissed custodian review: canonical-admit refuses, no merge', async () => {
      const s = state({ reviews: reviews(review(C1, { state: 'DISMISSED' })) });
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      return r.merged === false && merged(p.calls).length === 0 && lastConclusion(p.calls).conclusion === 'failure' && !p.calls.some(([, a]) => a && a.conclusion === 'success');
    }],
    ['B3 · CHANGES_REQUESTED after approval: canonical-admit refuses, no merge', async () => {
      const s = state({ reviews: reviews(review(C1, { id: 1 }), review(C1, { id: 2, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-06T11:00:00Z' })) });
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      return r.merged === false && merged(p.calls).length === 0 && lastConclusion(p.calls).conclusion === 'failure' && !p.calls.some(([, a]) => a && a.conclusion === 'success');
    }],
    ['O7 · head moved from the dispatched SHA: refuse, no merge', async () => {
      const s = state({ pr: { head_sha: H2 }, reviews: reviews(review(C1, { commit_id: H2 })) });
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const c = lastConclusion(p.calls);
      return r.merged === false && merged(p.calls).length === 0 && c.conclusion === 'failure' && /ADMISSION_HEAD_MISMATCH/.test(c.title);
    }],
    ['O8 · merge call fails after success was posted: RED re-posted', async () => {
      const s = state();
      const p = fakePorts([s, s], { mergeThrows: true });
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const c = lastConclusion(p.calls);
      return r.merged === false && c.conclusion === 'failure' && /ADMISSION_MERGE_FAILED/.test(c.title);
    }],
    ['O9 · state fetch fails: RED on the hinted head, never success', async () => {
      const p = fakePorts([new Error('api down')]);
      await O.runCheck(p, { prNumber: 4242, headHint: H1 });
      const posts = p.calls.filter(([k]) => k === 'completeCheck' || k === 'postCompleted');
      return posts.length >= 1 && posts.every(([, a]) => a.conclusion === 'failure');
    }],
    ['C6 · PR into another base: no canonical-custody run at all', async () => {
      const p = fakePorts(state({ pr: { base_ref: 'feature/other' } }));
      const r1 = await O.runCheck(p, { prNumber: 4242 });
      const pa = fakePorts(state({ pr: { base_ref: 'feature/other' } }));
      const r2 = await O.runAdmit(pa, { prNumber: 4242, expectedHeadSha: H1 });
      return p.calls.every(([k]) => k === 'getState') && pa.calls.every(([k]) => k === 'getState') && r1.posted === null && r2.merged === false && r2.reason === 'NON_CANONICAL_BASE';
    }],
    ['O11 · recovery sweep resets a Class A success left on an open PR', async () => {
      const p = fakePorts(state(), { openPrs: [{ number: 4242, head_sha: H1 }], latest: { [H1]: { status: 'completed', conclusion: 'success' } } });
      await O.runSweep(p);
      const c = lastConclusion(p.calls);
      return !!c && c.conclusion === 'failure' && /CLASS_A_AWAITING_ADMISSION/.test(c.title);
    }],
    ['O12 · sweep evaluates heads with no custody result yet, skips settled RED', async () => {
      const p = fakePorts(state(), { openPrs: [{ number: 1, head_sha: 'a'.repeat(40) }, { number: 2, head_sha: 'c'.repeat(40) }], latest: { ['c'.repeat(40)]: { status: 'completed', conclusion: 'failure' } } });
      const r = await O.runSweep(p);
      return r.evaluated.length === 1 && r.evaluated[0] === 1;
    }],
    ['SW1 · #2574 review 3: more Class A successes than the cap are ALL reset in one sweep', async () => {
      const w = sweepWorld(100, () => ({ status: 'completed', conclusion: 'success', title: 'PASS · CLASS_A_CUSTODY_SATISFIED', completed_at: '2026-12-06T10:00:00Z' }), (i, h) => state({ pr: { number: i + 1, head_sha: h } }));
      await O.runSweep(w.p, { maxEvaluations: 60 });
      return w.heads.every((h) => w.latest[h].conclusion === 'failure');
    }],
    ['SW2 · #2574 review 3: 150 green heads, cap 60: every PR re-evaluated within ceil(150/60) = 3 sweeps', async () => {
      const w = sweepWorld(150, green);
      const seen = new Set();
      let maxPer = 0;
      for (let k = 0; k < 3; k += 1) {
        const r = await O.runSweep(w.p, { maxEvaluations: 60 });
        r.evaluated.forEach((n) => seen.add(n));
        maxPer = Math.max(maxPer, r.evaluated.length);
      }
      return seen.size === 150 && maxPer <= 60;
    }],
    ['SW3 · #2574 review 3: an unevaluated head behind 150 green heads is evaluated in the FIRST sweep', async () => {
      const w = sweepWorld(151, (i) => (i === 150 ? null : green(i)));
      const r = await O.runSweep(w.p, { maxEvaluations: 60 });
      return r.evaluated.includes(151);
    }],
    ['SW4 · #2574 review 3: a settled RED is never re-evaluated by the sweep (it fails closed)', async () => {
      const w = sweepWorld(151, (i) => (i === 0 ? { status: 'completed', conclusion: 'failure', title: 'REFUSAL · APPROVED_REVIEW_ABSENT', completed_at: '2026-12-01T00:00:00Z' } : green(i)));
      const seen = new Set();
      for (let k = 0; k < 3; k += 1) (await O.runSweep(w.p, { maxEvaluations: 60 })).evaluated.forEach((n) => seen.add(n));
      return !seen.has(1) && seen.size === 150;
    }],
    ['SW5 · #2574 review 3: a success with no recognisable title is treated as Class A and reset, uncapped', async () => {
      const w = sweepWorld(61, (i) => (i === 60 ? { status: 'completed', conclusion: 'success', completed_at: '2026-12-06T23:00:00Z' } : green(i)), (i, h) => (i === 60 ? state({ pr: { number: i + 1, head_sha: h } }) : null));
      await O.runSweep(w.p, { maxEvaluations: 60 });
      return w.latest[w.heads[60]].conclusion === 'failure';
    }],
    ['SW6 · rate budget: below the reserve, evaluations are deferred and nothing is posted for them', async () => {
      const w = sweepWorld(40, green);
      w.p.rateBudget = () => ({ remaining: 900, reset: null });
      const before = w.p.calls.length;
      const r = await O.runSweep(w.p, { maxEvaluations: 15, reserve: 1500 });
      return r.evaluated.length === 0 && r.deferred.length === 15 && r.errors.length === 0 && w.p.calls.slice(before).every(([k]) => k !== 'completeCheck' && k !== 'postCompleted');
    }],
    ['SW7 · rate budget: Class A resets are never deferred, however low the budget', async () => {
      const w = sweepWorld(30, () => ({ status: 'completed', conclusion: 'success', title: 'PASS · CLASS_A_CUSTODY_SATISFIED', completed_at: '2026-12-06T10:00:00Z' }), (i, h) => state({ pr: { number: i + 1, head_sha: h } }));
      w.p.rateBudget = () => ({ remaining: 0, reset: null });
      const r = await O.runSweep(w.p, { maxEvaluations: 15, reserve: 1500 });
      return w.heads.every((h) => w.latest[h].conclusion === 'failure') && r.deferred.length === 0;
    }],
    ['SW8 · rate budget: the guard stops mid-sweep when the budget falls during it', async () => {
      const w = sweepWorld(40, green);
      let remaining = 1505;
      w.p.rateBudget = () => ({ remaining, reset: null });
      const inner = w.p.getState;
      w.p.getState = async (n) => { remaining -= 1; return inner(n); };
      const r = await O.runSweep(w.p, { maxEvaluations: 15, reserve: 1500 });
      return r.evaluated.length === 6 && r.deferred.length === 9;
    }],
    ['SW9 · rate budget: no reported budget (or reserve 0) behaves exactly as before', async () => {
      const w = sweepWorld(40, green);
      const r1 = await O.runSweep(w.p, { maxEvaluations: 15, reserve: 1500 });
      const w2 = sweepWorld(40, green);
      w2.p.rateBudget = () => ({ remaining: 0, reset: null });
      const r2 = await O.runSweep(w2.p, { maxEvaluations: 15 });
      return r1.evaluated.length === 15 && r1.deferred.length === 0 && r2.evaluated.length === 15;
    }],
    ['SW10 · the custody CLI sweeps with a bounded cap and a positive reserve', () => {
      const cli = fs.readFileSync(path.join(REPO, 'scripts/canonical-custody/custody.cjs'), 'utf8');
      const cap = /const SWEEP_MAX_EVALUATIONS = (\d+);/.exec(cli);
      const res = /const SWEEP_RATE_RESERVE = (\d+);/.exec(cli);
      return !!cap && !!res && Number(cap[1]) >= 1 && Number(cap[1]) <= 30 && Number(res[1]) > 0
        && /O\.runSweep\(p\(\), \{ maxEvaluations: SWEEP_MAX_EVALUATIONS, reserve: SWEEP_RATE_RESERVE \}\)/.test(cli);
    }],
    ['SW11 · the GitHub client records the rate budget from response headers', async () => {
      const G = M.G;
      const fetchImpl = async () => ({ ok: true, status: 200, text: async () => '{}', headers: { get: (k) => ({ 'x-ratelimit-remaining': '1234', 'x-ratelimit-reset': '1700000000' })[k] ?? null } });
      const gh = G.client({ token: 't', fetchImpl });
      const before = gh.budget();
      await gh.get('/x');
      const b = gh.budget();
      return before === null && b.remaining === 1234 && b.reset === 1700000000;
    }],
    ['O13 · canonical-admit never merges a non-Class-A PR', async () => {
      const s = state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() });
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const c = lastConclusion(p.calls);
      return r.merged === false && merged(p.calls).length === 0 && c.conclusion === 'success' && /NON_CLASS_A/.test(c.title);
    }],
    ['E2 §G · an unenumerated outcome can never be green', async () => {
      const f = D.finalizeForTest({ decision: 'PASS', reason: 'CLASS_LABEL_CONFLICT' }, 'admit');
      const g = D.finalizeForTest({ decision: 'MAYBE', reason: 'NON_CLASS_A' }, 'admit');
      return f.decision === 'INSTRUMENT_ERROR' && f.reason === 'EVALUATOR_FAULT' && f.conclusion === 'failure' && g.conclusion === 'failure';
    }],
    ['S25 · body edited to Class A after green, head unchanged: re-evaluation is RED', async () => {
      const before = state({ pr: { body: body(['Class B']), labels: ['class-b'] }, files: files('lib/auth/session.ts'), reviews: reviews() });
      const after = state({ pr: { body: body(['Class A']), labels: ['class-b'] }, files: files('lib/auth/session.ts'), reviews: reviews() });
      const p = fakePorts([before, after]);
      await O.runCheck(p, { prNumber: 4242 });
      const first = lastConclusion(p.calls).conclusion;
      await O.runCheck(p, { prNumber: 4242 });
      const c = lastConclusion(p.calls);
      return first === 'success' && c.conclusion === 'failure' && /DECLARATION_NOT_HEAD_BOUND/.test(c.title)
        && D.admissionFingerprint(before) !== D.admissionFingerprint(after);
    }],
    ['S26 · review dismissed after a green admission evaluation changes the fingerprint and refuses', async () => {
      const a = state();
      const b = state({ reviews: reviews(review(C1, { state: 'DISMISSED' })) });
      return D.admissionFingerprint(a) !== D.admissionFingerprint(b) && D.decide(b, { phase: 'admit' }).decision === 'REFUSAL';
    }],
    ['F1 · interim admission merge message carries the not-independent label', async () => {
      const s = interimState();
      const p = fakePorts([s, s]);
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const m = merged(p.calls);
      return r.merged === true && m.length === 1 && m[0][1].commit_message.includes(FOUNDER_INTERIM_LABEL)
        && /Canonical-Custody-Mode: founder_interim/.test(m[0][1].commit_message);
    }],
    ['O14 · relay re-evaluates every open canonical PR at the reviewed head', async () => {
      const p = fakePorts(state(), { prsForHead: { [H1]: [{ number: 4242 }] } });
      const r = await O.runRelay(p, { headSha: H1 });
      return r.evaluated.length === 1 && p.calls.some(([k]) => k === 'completeCheck');
    }],
    ['D32 · adapter reads contract, custodians and CODEOWNERS at the base tip, never the PR head', async () => {
      const seen = [];
      const PRH = 'f'.repeat(40);
      const TIP = 'e'.repeat(40);
      const json = (d, link = '') => ({ ok: true, status: 200, headers: { get: () => link }, text: async () => JSON.stringify(d) });
      const fetchImpl = async (url) => {
        seen.push(url);
        if (/\/pulls\/7$/.test(url)) return json({ number: 7, base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH }, body: '', labels: [], user: SOULLAB, changed_files: 1, commits: 1 });
        if (/branches\/clean-main-no-secrets$/.test(url)) return json({ commit: { sha: TIP } });
        if (/\/files\?/.test(url)) return json([{ filename: 'lib/safety/x.ts', status: 'modified' }]);
        if (/\/commits\?/.test(url)) return json([{ sha: PRH, commit: { message: 'x', author: {}, committer: {} }, author: SOULLAB, committer: SOULLAB }]);
        if (/\/reviews\?/.test(url)) return json([]);
        if (/\/pulls(\?|$)/.test(url)) return json([{ state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } }]);
        if (/\/contents\//.test(url)) return json({ type: 'file', sha: 'blob', encoding: 'base64', content: Buffer.from('{}').toString('base64') });
        return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '{"message":"nf"}' };
      };
      const gh = M.G.client({ token: 't', fetchImpl });
      const s = await M.G.gatherState(gh, { repo: 'o/r', prNumber: 7, canonicalBranch: 'clean-main-no-secrets' });
      const contents = seen.filter((u) => /\/contents\//.test(u));
      return contents.length === 3 && contents.every((u) => u.endsWith(`ref=${TIP}`)) && contents.some((u) => u.includes('.github/CODEOWNERS')) && !contents.some((u) => u.includes(PRH)) && s.open_canonical_prs_with_head === 1 && s.files.complete === true && s.files.items[0].status === 'modified' && 'custodians_head' in s === false;
    }],
    ['SG · adapter reads the HEAD custodian copy only when the PR changes it, and only into custodians_head', async () => {
      const seen = [];
      const PRH = 'f'.repeat(40);
      const TIP = 'e'.repeat(40);
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const fetchImpl = async (url) => {
        seen.push(url);
        if (/\/pulls\/7$/.test(url)) return json({ number: 7, base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH }, body: '', labels: [], user: SOULLAB, changed_files: 1, commits: 1 });
        if (/branches\/clean-main-no-secrets$/.test(url)) return json({ commit: { sha: TIP } });
        if (/\/files\?/.test(url)) return json([{ filename: 'docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json', status: 'modified' }]);
        if (/\/commits\?/.test(url)) return json([{ sha: PRH, commit: { message: 'x', author: {}, committer: {} }, author: SOULLAB, committer: SOULLAB }]);
        if (/\/reviews\?/.test(url)) return json([]);
        if (/\/pulls(\?|$)/.test(url)) return json([{ state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } }]);
        if (/\/contents\//.test(url)) return json({ type: 'file', sha: url.includes(PRH) ? 'blob-head' : 'blob-base', encoding: 'base64', content: Buffer.from('{}').toString('base64') });
        return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '{"message":"nf"}' };
      };
      const s = await M.G.gatherState(M.G.client({ token: 't', fetchImpl }), { repo: 'o/r', prNumber: 7, canonicalBranch: 'clean-main-no-secrets' });
      const atHead = seen.filter((u) => /\/contents\//.test(u) && u.includes(PRH));
      return atHead.length === 1 && atHead[0].includes('CANONICAL_ADMISSION_CUSTODIANS.json') && s.custodians.blob_sha === 'blob-base' && s.custodians_head.blob_sha === 'blob-head';
    }],
    ['RR · security 2: the adapter re-reads the PR last and flags a head that moved during the read', async () => {
      const run = async (heads) => {
        let n = 0;
        const s = await M.G.gatherState(M.G.client({ token: 't', fetchImpl: adapterFetch({ pr: () => ({ head: { sha: heads[Math.min(n++, heads.length - 1)] } }) }) }), { repo: 'o/r', prNumber: 7, canonicalBranch: 'clean-main-no-secrets' });
        return s.read_consistent;
      };
      return (await run(['f'.repeat(40)])) === true && (await run(['f'.repeat(40), '9'.repeat(40)])) === false;
    }],
    ['AD2 · changed-file list shorter than pr.changed_files is incomplete', async () => {
      const s = await M.G.gatherState(M.G.client({ token: 't', fetchImpl: adapterFetch({ pr: () => ({ changed_files: 2 }) }) }), { repo: 'o/r', prNumber: 7, canonicalBranch: 'clean-main-no-secrets' });
      return s.files.complete === false;
    }],
    ['AD3 · pagination that hits its page cap reports incomplete', async () => {
      const json = (d, link) => ({ ok: true, status: 200, headers: { get: () => link }, text: async () => JSON.stringify(d) });
      const gh = M.G.client({ token: 't', fetchImpl: async (u) => json([{ n: 1 }], `<${u}&p=x>; rel="next"`) });
      const r = await gh.paginate('/x', { maxPages: 3 });
      return r.complete === false && r.items.length === 3;
    }],
    ['AD4 · the shared-head count counts only OPEN canonical PRs at this exact head', async () => {
      const PRH = 'f'.repeat(40);
      const pulls = [
        { state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } },
        { state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } },
        { state: 'closed', base: { ref: 'clean-main-no-secrets' }, head: { sha: PRH } },
        { state: 'open', base: { ref: 'other' }, head: { sha: PRH } },
        { state: 'open', base: { ref: 'clean-main-no-secrets' }, head: { sha: '8'.repeat(40) } },
      ];
      const s = await M.G.gatherState(M.G.client({ token: 't', fetchImpl: adapterFetch({ pulls }) }), { repo: 'o/r', prNumber: 7, canonicalBranch: 'clean-main-no-secrets' });
      return s.open_canonical_prs_with_head === 2;
    }],
    ['V17 · a short first-parent walk that reaches the previous tip is complete', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const chain = { ['f'.repeat(40)]: 'e'.repeat(40), ['e'.repeat(40)]: 'd'.repeat(40), ['d'.repeat(40)]: 'a'.repeat(40) };
      const gh = M.G.client({ token: 't', fetchImpl: async (u) => json({ parents: [{ sha: chain[u.split('/commits/')[1]] }] }) });
      const w = await M.G.verifierPorts(gh, { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', before: 'a'.repeat(40), after: 'f'.repeat(40), issueNumber: 1913 }).listFirstParentCommits();
      return w.incomplete === false && w.shas.length === 3;
    }],
    ...fingerprintChecks(D),
    ['#2574 review 9 · installation tokens are scoped per mode; only admit can write contents', async () => {
      const P = M.G.installationPermissions;
      const ro = { checks: 'write', contents: 'read', pull_requests: 'read' };
      const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
      return ['check', 'relay', 'sweep'].every((m) => same(P(m), ro)) && same(P('admit'), { checks: 'write', contents: 'write', pull_requests: 'read' }) && (() => { try { P('verify'); return false; } catch (e) { return true; } })();
    }],
    ['#2574 review 3 · a closed or merged PR gets no canonical-custody post (the always() reset is a no-op after a merge)', async () => {
      const p = fakePorts(state({ pr: { state: 'closed' } }));
      const r = await O.runCheck(p, { prNumber: 4242 });
      return r.posted === null && !p.calls.some(([k]) => k === 'startCheck' || k === 'completeCheck');
    }],
    ['O15 · admit rejects malformed dispatch inputs before any API call', async () => {
      const p = fakePorts(state());
      let threw = 0;
      for (const bad of [{ prNumber: '42; rm', expectedHeadSha: H1 }, { prNumber: 42, expectedHeadSha: 'HEAD' }]) {
        try { await O.runAdmit(p, bad); } catch (e) { threw += 1; }
      }
      return threw === 2 && p.calls.length === 0;
    }],

    // ── post-admission verifier (E3R1 B, E1 invariant 8) ──
    ['B6 · Class A merged by any route other than canonical-admit: exception record', async () => {
      const p = fakePorts(null, { pushed: ['m1'], evidence: { m1: prEvidence(state(), { merged_by: SOULLAB_MERGER }) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      const posted = p.calls.filter(([k]) => k === 'postIssueComment');
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('NOT_ADMITTED_BY_CANONICAL_ADMIT') && posted.length === 1 && /cae-verifier:m1/.test(posted[0][1]);
    }],
    ['V2 · gated independent admission: no exception, no record comment', async () => {
      const p = fakePorts(null, { pushed: ['m2'], evidence: { m2: prEvidence(state()) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 0 && p.calls.filter(([k]) => k === 'postIssueComment').length === 0;
    }],
    ['V3 · interim admission is recorded as FOUNDER_INTERIM_CUSTODY, never as two-person review', async () => {
      const p = fakePorts(null, { pushed: ['m3'], evidence: { m3: prEvidence(interimState()) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      const posted = p.calls.filter(([k]) => k === 'postIssueComment');
      return r.exceptions.length === 0 && posted.length === 1 && posted[0][1].includes(FOUNDER_INTERIM_LABEL) && !/independent concurrence satisfied/i.test(posted[0][1]);
    }],
    ['C10 · success posted with the App key off-instrument, chain unsatisfied at merge: exception', async () => {
      const p = fakePorts(null, { pushed: ['m4'], evidence: { m4: prEvidence(state({ reviews: reviews() })) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('CHAIN_NOT_SATISFIED_AT_MERGE');
    }],
    ['V5 · non-Class-A merge: nothing recorded', async () => {
      const p = fakePorts(null, { pushed: ['m5'], evidence: { m5: prEvidence(state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }), { merged_by: SOULLAB_MERGER }) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 0 && p.calls.length === 0;
    }],
    ['V6 · review dismissed AFTER merge still counts as approved at merge time', async () => {
      const s = state({ reviews: reviews(review(C1, { id: 77, state: 'DISMISSED' })) });
      const ev = prEvidence(s, { dismissals: [{ review_id: 77, dismissed_at: '2026-12-06T14:00:00Z', original_state: 'APPROVED' }] });
      const p = fakePorts(null, { pushed: ['m6'], evidence: { m6: ev } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 0;
    }],
    ['V7 · approval submitted AFTER merge does not count', async () => {
      const s = state({ reviews: reviews(review(C1, { submitted_at: '2026-12-06T15:00:00Z' })) });
      const p = fakePorts(null, { pushed: ['m7'], evidence: { m7: prEvidence(s) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1;
    }],
    ['V8 · evidence unavailable: fail loud with an exception', async () => {
      const p = fakePorts(null, { pushed: ['m8'], evidence: { m8: new Error('api down') } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('VERIFIER_EVIDENCE_UNAVAILABLE');
    }],
    ['V9 · direct push touching the Class A floor: exception', async () => {
      const p = fakePorts(null, { pushed: ['m9'], evidence: { m9: { kind: 'direct', paths: ['lib/safety/x.ts'], contract: { blob_sha: 'c', text: CONTRACT_TEXT } } } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('CLASS_A_WITHOUT_PR');
    }],
    ['V10 · an exception already recorded is not posted twice', async () => {
      const p = fakePorts(null, { pushed: ['m1'], markers: ['<!-- cae-verifier:m1 -->'], evidence: { m1: prEvidence(state(), { merged_by: SOULLAB_MERGER }) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && p.calls.filter(([k]) => k === 'postIssueComment').length === 0;
    }],
    ['V11 · custody App not configured in the base contract: every Class A merge is an exception', async () => {
      // An explicitly unconfigured contract: since A7 the live contract carries the App identity.
      const unconfigured = { blob_sha: 'c-unset', text: JSON.stringify(Object.assign(JSON.parse(CONTRACT_TEXT), { custody_app: { app_slug: null, bot_login: null, bot_user_id: null } })) };
      const p = fakePorts(null, { pushed: ['m2'], evidence: { m2: Object.assign(prEvidence(state()), { state: Object.assign(state(), { contract: unconfigured }) }) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('CUSTODY_APP_UNCONFIGURED');
    }],
    ['V11-LIVE · A7: against the live base contract, a merge by the registered bot user id (365647779) is ADMITTED; the same login carrying the App ID (6086877) is an exception', async () => {
      const live = { blob_sha: 'c-live', text: CONTRACT_TEXT };
      const ev = (id) => Object.assign(prEvidence(interimState(), { merged_by: { login: appBot, id, type: 'Bot' } }), { state: Object.assign(interimState(), { contract: live }) });
      const ok = await O.runVerify(fakePorts(null, { pushed: ['a1'], evidence: { a1: ev(365647779) } }), { issueNumber: 1913 });
      const spoof = await O.runVerify(fakePorts(null, { pushed: ['a2'], evidence: { a2: ev(6086877) } }), { issueNumber: 1913 });
      return ok.exceptions.length === 0 && spoof.exceptions.length === 1 && spoof.exceptions[0].reasons.includes('NOT_ADMITTED_BY_CANONICAL_ADMIT');
    }],
    ['V12 · #2574 review 6: a merger carrying the App bot LOGIN but not its immutable id is not canonical-admit', async () => {
      const p = fakePorts(null, { pushed: ['m2'], evidence: { m2: prEvidence(state(), { merged_by: { login: appBot, id: SOULLAB.id, type: 'User' } }) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('NOT_ADMITTED_BY_CANONICAL_ADMIT');
    }],
    ['V13 · #2574 review 7: a first-parent walk that did not reach the previous tip raises an exception', async () => {
      const p = fakePorts(null, { pushed: { shas: ['m2'], incomplete: true }, evidence: { m2: prEvidence(state()) } });
      p.listFirstParentCommits = async () => ({ shas: ['m2'], incomplete: true });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.some((x) => x.reasons.includes('VERIFIER_WALK_INCOMPLETE')) && p.calls.some(([k, b]) => k === 'postIssueComment' && /VERIFIER_WALK_INCOMPLETE/.test(b));
    }],
    ['V14 · #2574 review 7: a forced push to canonical raises an exception', async () => {
      const p = fakePorts(null, { pushed: ['m2'], evidence: { m2: prEvidence(state()) } });
      const r = await O.runVerify(p, { issueNumber: 1913, forced: true });
      return r.exceptions.some((x) => x.reasons.includes('HISTORY_REWRITTEN'));
    }],
    ['V15 · #2574 review 5: an exception marker planted by any other author does not suppress the record', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const comments = [{ body: '<!-- cae-verifier:abc -->\n<!-- cae-verifier-run:4242 -->', user: { login: 'Soullab', type: 'User' } }, { body: '<!-- cae-verifier:def -->\n<!-- cae-verifier-run:4242 -->', user: { login: 'github-actions[bot]', type: 'Bot' } }];
      const gh = M.G.client({ token: 't', fetchImpl: async () => json(comments) });
      const vp = M.G.verifierPorts(gh, { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913, runId: '4242' });
      return (await vp.hasIssueMarker('<!-- cae-verifier:abc -->')) === false && (await vp.hasIssueMarker('<!-- cae-verifier:def -->')) === true;
    }],
    ['V16 · #2574 review 7: the adapter walk reports truncation instead of stopping silently', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      let k = 0;
      const gh = M.G.client({ token: 't', fetchImpl: async () => json({ parents: [{ sha: (++k).toString(16).padStart(40, '9') }] }) });
      const vp = M.G.verifierPorts(gh, { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', before: 'a'.repeat(40), after: 'f'.repeat(40), issueNumber: 1913 });
      const w = await vp.listFirstParentCommits();
      return w.incomplete === true && Array.isArray(w.shas) && w.shas.length > 0;
    }],
    // ── founder interim GATE custody ──
    ['OG1 · gate admission: gate evidence read in admit, merged at the pinned SHA, message names the run, approver and label, never a reviewer', async () => {
      const s = gateState({ gate: undefined });
      const p = fakePorts([s, s], { gate: gate() });
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const m = merged(p.calls);
      const msg = m.length ? m[0][1].commit_message : '';
      return r.merged === true && r.custody_mode === 'founder_interim_gate' && m.length === 1 && m[0][1].sha === H1
        && p.calls.filter(([k]) => k === 'getGateEvidence').length === 2
        && msg.includes(`Canonical-Admit-Run: ${GATE.ADMIT_RUN}`) && msg.includes('Canonical-Custody-Mode: founder_interim_gate')
        && msg.includes(`Canonical-Custody-Approver: Soullab (${SOULLAB.id})`) && msg.includes(FOUNDER_INTERIM_LABEL) && !/Canonical-Custody-Reviewer/.test(msg);
    }],
    ['OG2 · gate admission: approvals that change between evaluation and merge abort (fingerprint)', async () => {
      const s = gateState({ gate: undefined });
      const p = fakePorts([s, s], { gates: [gate(), gate({ approvals: [approval(SOULLAB), approval(SOULLAB, { state: 'rejected' })] })] });
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      return r.merged === false && r.reason === 'ADMISSION_FINGERPRINT_CHANGED' && merged(p.calls).length === 0;
    }],
    ['OG3 · gate admission without approval: RED, no merge, no success ever posted', async () => {
      const s = gateState({ gate: undefined });
      const p = fakePorts([s, s], { gate: gate({ approvals: [] }) });
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      return r.merged === false && r.reason === 'GATE_APPROVAL_ABSENT' && merged(p.calls).length === 0 && !p.calls.some(([, a]) => a && a.conclusion === 'success');
    }],
    ['OG4 · gate evidence read throws: INSTRUMENT_ERROR, no merge', async () => {
      const s = gateState({ gate: undefined });
      const p = fakePorts([s, s], { gate: new Error('approvals api down') });
      const r = await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      return r.merged === false && r.reason === 'GATE_EVIDENCE_UNAVAILABLE' && merged(p.calls).length === 0;
    }],
    ['OG5 · the ordinary check never reads gate evidence and stays RED for gate-mode Class A', async () => {
      const p = fakePorts(gateState({ gate: undefined }), { gate: gate() });
      await O.runCheck(p, { prNumber: 4242 });
      const c = lastConclusion(p.calls);
      return c.conclusion === 'failure' && /CLASS_A_AWAITING_ADMISSION/.test(c.title) && !p.calls.some(([k]) => k === 'getGateEvidence');
    }],
    ['OG5b · gate mode in the check phase never claims the custody chain holds (it says the gate is pending)', async () => {
      const r = D.decide(gateState({ gate: undefined }), { phase: 'check' });
      const p = fakePorts(gateState({ gate: undefined }));
      await O.runCheck(p, { prNumber: 4242 });
      const c = lastConclusion(p.calls);
      return r.reason === 'CLASS_A_AWAITING_ADMISSION' && r.gate_required === true && r.custody_chain_satisfied !== true
        && /founder interim gate/.test(c.summary) && !/the custody chain holds/.test(c.summary);
    }],
    ['OG6 · a gate-mode success left on an open PR is reset by the sweep', async () => {
      const p = fakePorts(gateState({ gate: undefined }), { openPrs: [{ number: 4242, head_sha: H1 }], latest: { [H1]: { status: 'completed', conclusion: 'success', title: 'PASS · FOUNDER_INTERIM_GATE_SATISFIED' } } });
      await O.runSweep(p);
      const c = lastConclusion(p.calls);
      return !!c && c.conclusion === 'failure';
    }],
    ['VG1 · verifier: a gate admission whose canonical-admit run carries the founder approval is ADMITTED and recorded as interim', async () => {
      const p = fakePorts(null, { pushed: ['g1'], evidence: { g1: prEvidence(gateState()) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      const posted = p.calls.filter(([k]) => k === 'postIssueComment');
      return r.exceptions.length === 0 && r.records.length === 1 && posted.length === 1 && posted[0][1].includes(FOUNDER_INTERIM_LABEL) && /founder_interim_gate/.test(posted[0][1]) && /approver `Soullab`/.test(posted[0][1]);
    }],
    ['VG2 · verifier: a gate-mode merge with no recorded canonical-admit run is an exception', async () => {
      const p = fakePorts(null, { pushed: ['g2'], evidence: { g2: prEvidence(gateState({ gate: { unavailable: true, error: 'no Canonical-Admit-Run line' } })) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].reasons.includes('CHAIN_NOT_SATISFIED_AT_MERGE');
    }],
    ['VG3 · verifier: a gate-mode merge whose run was approved by someone else is an exception', async () => {
      const p = fakePorts(null, { pushed: ['g3'], evidence: { g3: prEvidence(gateState({ gate: gate({ approvals: [approval(C1)] }) })) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].result.reason === 'GATE_APPROVER_MISMATCH';
    }],
    ['VG4 · verifier: a gate-mode merge whose approved run bound an older head is an exception', async () => {
      const p = fakePorts(null, { pushed: ['g4'], evidence: { g4: prEvidence(gateState({ gate: gate({ head: H0 }) })) } });
      const r = await O.runVerify(p, { issueNumber: 1913 });
      return r.exceptions.length === 1 && r.exceptions[0].result.reason === 'GATE_HEAD_MOVED';
    }],
    ['AG1 · adapter: gate evidence is the executing run (GITHUB_RUN_ID) and its approvals, read with the gate token', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const seen = [];
      const fetchImpl = async (url, init) => {
        seen.push([url, init.headers.authorization]);
        if (/\/actions\/runs\/555\/approvals/.test(url)) return json([{ environments: [{ name: 'canonical-admission', id: 1 }], state: 'approved', user: { id: SOULLAB.id, login: 'Soullab', type: 'User' }, comment: 'ok' }]);
        if (/\/actions\/runs\/555$/.test(url)) return json({ id: 555, path: '.github/workflows/canonical-admit.yml', event: 'workflow_dispatch', head_branch: 'clean-main-no-secrets', display_title: `canonical-admit #7 @ ${H1}` });
        return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '{}' };
      };
      const gh = M.G.client({ token: 'app', fetchImpl });
      const gateGh = M.G.client({ token: 'gate', fetchImpl });
      const g = await M.G.ports(gh, { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', runId: '555', gateGh }).getGateEvidence();
      return g.current_run_id === 555 && g.run.id === 555 && g.run.display_title === `canonical-admit #7 @ ${H1}` && g.approvals.items.length === 1
        && g.approvals.items[0].user.id === SOULLAB.id && g.approvals.items[0].environments[0].name === 'canonical-admission'
        && seen.length === 2 && seen.every(([, a]) => a === 'Bearer gate');
    }],
    ['AG1b · adapter: the run id is the executing run, never the id the run record reports', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const fetchImpl = async (url) => (/\/approvals/.test(url) ? json([]) : json({ id: 556, path: '.github/workflows/canonical-admit.yml', event: 'workflow_dispatch', head_branch: 'clean-main-no-secrets', display_title: 'x' }));
      const g = await M.G.readGateEvidence(M.G.client({ token: 'gate', fetchImpl }), 'o/r', '555');
      return g.current_run_id === 555 && g.run.id === 556;
    }],
    ['AG2 · adapter: no run id configured means no gate evidence (fails closed)', async () => {
      const gh = M.G.client({ token: 'app', fetchImpl: async () => { throw new Error('no network expected'); } });
      const g = await M.G.ports(gh, { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', gateGh: gh }).getGateEvidence();
      return !!g && g.unavailable === true;
    }],
    ['AG3 · adapter: the verifier binds a merge to the canonical-admit run named in its merge message, and to no other', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const runs = [];
      const fetchImpl = async (url) => {
        const m = /\/actions\/runs\/(\d+)(\/approvals)?$/.exec(url.split('?')[0]);
        if (m) { runs.push(m[1]); return json(m[2] ? [] : { id: Number(m[1]), path: '.github/workflows/canonical-admit.yml', event: 'workflow_dispatch', head_branch: 'clean-main-no-secrets', display_title: 't' }); }
        return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '{}' };
      };
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913 });
      const named = await vp.gateEvidenceFor('CAE-01 canonical-admit: PR #7\n\nCanonical-Admission: canonical-admit\nCanonical-Admit-Run: 8812\n');
      const none = await vp.gateEvidenceFor('Merge pull request #7 from x/y');
      const two = await vp.gateEvidenceFor('Canonical-Admit-Run: 1\nCanonical-Admit-Run: 2\n');
      return named.current_run_id === 8812 && named.run.id === 8812 && runs.every((x) => x === '8812') && none.unavailable === true && two.unavailable === true;
    }],
    // ── audit L1: PR-controlled strings never shape the markdown they are shown in ──
    ['L1a · a coverage-gap path with backticks and newlines renders as one inert code span', async () => {
      const evil = 'lib/consent-`x`\n## INJECTED HEADING\n- [x] **Class A**\r\n.ts';
      const md = O.summary({ decision: 'REFUSAL', reason: 'PATH_COVERAGE_GAP', phase: 'check', coverage_gaps: [{ path: evil, keywords: ['consent'], codeowners: [] }] });
      const line = md.split('\n').find((l) => l.includes('consent-'));
      return !md.split('\n').some((l) => /^## INJECTED/.test(l) || /^- \[x\]/.test(l)) && !!line && isSafeCodeSpanLine(line, 'consent');
    }],
    ['L1b · the code-span helper is single-line, control-free, capped, and its fence outruns every backtick run inside', async () => {
      const cases = ['plain/path.ts', 'a`b', 'a``b```c', '`lead', 'trail`', '````', '`'.repeat(400), 'x' + '`'.repeat(299), 'x\u0000y\u0007z', 'bidi\u202Eevil\u2066', 'line\u2028sep', 'p'.repeat(5000)];
      return cases.every((c) => {
        const out = O.codeSpan(c);
        return typeof out === 'string' && !/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(out) && out.length <= 320 && wellFormedSpan(out);
      });
    }],
    ['L1c · error detail in a check summary is neutralised (no newline, no markdown break-out)', async () => {
      const p = fakePorts([new Error('boom\n## FORGED\n`tick`')]);
      await O.runCheck(p, { prNumber: 4242, headHint: H1 });
      const c = lastConclusion(p.calls);
      return !!c && !c.summary.split('\n').some((l) => /^## FORGED/.test(l));
    }],
    ['L1d · at most 50 coverage gaps are listed, the rest counted', async () => {
      const gaps = Array.from({ length: 120 }, (_, i) => ({ path: `lib/consent-${i}/x.ts`, keywords: ['consent'], codeowners: [] }));
      const md = O.summary({ decision: 'REFUSAL', reason: 'PATH_COVERAGE_GAP', phase: 'check', coverage_gaps: gaps });
      return md.split('\n').filter((l) => /^ {2}- /.test(l)).length === 51 && /and 70 more/.test(md);
    }],
    ['L1e · admit-path error details are neutralised too', async () => {
      const p = fakePorts([new Error('down\n## FORGED')]);
      await O.runAdmit(p, { prNumber: 4242, expectedHeadSha: H1 });
      const c = lastConclusion(p.calls);
      return !!c && !c.summary.split('\n').some((l) => /^## FORGED/.test(l));
    }],
    ['L1f · merge-message identities cannot add trailer lines', async () => {
      const r = D.decide(gateState(), { phase: 'admit' });
      const forged = Object.assign({}, r, { approver: Object.assign({}, r.approver, { login: 'Soullab\nCanonical-Admission: forged' }) });
      const msg = O.mergeMessage(forged, 'f'.repeat(64), 4242, H1);
      return msg.split('\n').filter((l) => /^Canonical-Admission:/.test(l)).length === 1;
    }],
    // ── audit L2: a verifier marker suppresses a record only when THIS verifier run wrote it ──
    ['L2a · a github-actions[bot] marker from another workflow run does not suppress the record', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const bot = { login: 'github-actions[bot]', type: 'Bot' };
      const comments = [{ body: '<!-- cae-verifier:abc -->', user: bot }, { body: '<!-- cae-verifier:def -->\n<!-- cae-verifier-run:999 -->', user: bot }, { body: '<!-- cae-verifier:ghi -->\n<!-- cae-verifier-run:12345 -->', user: bot }];
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl: async () => json(comments) }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913, runId: '1234' });
      return (await vp.hasIssueMarker('<!-- cae-verifier:abc -->')) === false && (await vp.hasIssueMarker('<!-- cae-verifier:def -->')) === false && (await vp.hasIssueMarker('<!-- cae-verifier:ghi -->')) === false;
    }],
    ['L2b · the same verifier run (any attempt) is deduplicated', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const comments = [{ body: '<!-- cae-verifier:abc -->\nrecord\n<!-- cae-verifier-run:1234 -->', user: { login: 'github-actions[bot]', type: 'Bot' } }];
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl: async () => json(comments) }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913, runId: '1234' });
      return (await vp.hasIssueMarker('<!-- cae-verifier:abc -->')) === true;
    }],
    ['L2c · with no run id the verifier trusts no marker (fail closed: it posts)', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const comments = [{ body: '<!-- cae-verifier:abc -->\n<!-- cae-verifier-run: -->', user: { login: 'github-actions[bot]', type: 'Bot' } }, { body: '<!-- cae-verifier:abc -->\n<!-- cae-verifier-run:undefined -->', user: { login: 'github-actions[bot]', type: 'Bot' } }];
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl: async () => json(comments) }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913 });
      return (await vp.hasIssueMarker('<!-- cae-verifier:abc -->')) === false;
    }],
    ['L2d · every verifier comment carries its run binding', async () => {
      const posted = [];
      const fetchImpl = async (url, init) => { posted.push(JSON.parse(init.body).body); return { ok: true, status: 201, headers: { get: () => '' }, text: async () => '{}' }; };
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913, runId: '1234' });
      await vp.postIssueComment('<!-- cae-verifier:abc -->\nbody');
      return posted.length === 1 && posted[0].split('\n').includes('<!-- cae-verifier-run:1234 -->');
    }],
    ['L2e · the CLI binds the verifier to GITHUB_RUN_ID', async () => /runId: env\('GITHUB_RUN_ID'\)/.test(fs.readFileSync(path.join(REPO, 'scripts/canonical-custody/custody.cjs'), 'utf8').split('\n').find((l) => l.includes('G.verifierPorts(')) || '')],
    ['AG4 · adapter: the verifier merge evidence carries the gate of the canonical-admit run named in the merge commit message', async () => {
      const json = (d) => ({ ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(d) });
      const MSHA = '9'.repeat(40);
      const PARENT = '8'.repeat(40);
      const base = adapterFetch({ pulls: [{ number: 7, state: 'closed', merged_at: '2026-12-06T13:00:00Z', merge_commit_sha: MSHA, base: { ref: 'clean-main-no-secrets' }, head: { sha: 'f'.repeat(40) } }] });
      const fetchImpl = async (url) => {
        const u = url.split('?')[0];
        if (u.endsWith(`/commits/${MSHA}`)) return json({ parents: [{ sha: PARENT }], commit: { message: `CAE-01 canonical-admit: PR #7\n\nCanonical-Admission: canonical-admit\nCanonical-Admit-Run: 8812\n` } });
        if (/\/issues\/7\/timeline$/.test(u)) return json([]);
        if (/\/actions\/runs\/8812\/approvals$/.test(u)) return json([{ environments: [{ name: 'canonical-admission' }], state: 'approved', user: { id: SOULLAB.id, login: 'Soullab', type: 'User' } }]);
        if (/\/actions\/runs\/8812$/.test(u)) return json({ id: 8812, path: '.github/workflows/canonical-admit.yml', event: 'workflow_dispatch', head_branch: 'clean-main-no-secrets', display_title: `canonical-admit #7 @ ${'f'.repeat(40)}` });
        return base(url);
      };
      const vp = M.G.verifierPorts(M.G.client({ token: 't', fetchImpl }), { repo: 'o/r', canonicalBranch: 'clean-main-no-secrets', issueNumber: 1913 });
      const ev = await vp.getMergeEvidence(MSHA);
      return ev.kind === 'pr' && ev.pr_number === 7 && ev.state.gate && ev.state.gate.current_run_id === 8812 && ev.state.gate.approvals.items[0].user.id === SOULLAB.id;
    }],
  ];
}

// ── static lint falsifiers (E3R1 C4, C2 offline part, C6 offline part) ────
const WF = (n) => fs.readFileSync(path.join(REPO, '.github/workflows', n), 'utf8');
const CUSTODY_WORKFLOWS = ['canonical-custody.yml', 'canonical-admit.yml', 'canonical-custody-verify.yml'];

function lintChecks(M) {
  const { L } = M;
  const clean = (n, role) => L.lintWorkflow(WF(n), { role }).length === 0;
  const fails = (text, role, rule) => L.lintWorkflow(text, { role }).some((e) => e.rule === rule);
  const custody = WF('canonical-custody.yml');
  return [
    ['C4 · custody workflows pass the lint', () => CUSTODY_WORKFLOWS.every((n) => clean(n, 'custody')) && clean('canonical-custody-review-relay.yml', 'relay') && clean('canonical-custody-falsifiers.yml', 'falsifier')],
    ['C4 · lint FAILS on an injected checkout of the PR head', () => fails(custody.replace('ref: ${{ github.sha }}', 'ref: ${{ github.event.pull_request.head.sha }}'), 'custody', 'PR_REF')],
    ['C4 · lint FAILS on a checkout with no pinned base ref', () => fails(custody.replace(/\n\s+ref: \$\{\{ github\.sha \}\}/, ''), 'custody', 'CHECKOUT_NOT_BASE')],
    ['C4 · lint FAILS on a pull_request trigger (runs PR copy of the workflow)', () => fails(custody.replace('on:\n', 'on:\n  pull_request:\n    types: [opened]\n'), 'custody', 'PR_TRIGGER')],
    ['C4 · lint FAILS on expression interpolation inside a run script', () => fails(custody.replace('run: node scripts/canonical-custody/custody.cjs check', 'run: echo "${{ github.event.pull_request.title }}" && node scripts/canonical-custody/custody.cjs check'), 'custody', 'RUN_INTERPOLATION')],
    ['C4 · lint FAILS on a dependency install in a custody workflow', () => fails(custody.replace('run: node scripts/canonical-custody/custody.cjs check', 'run: npm ci && node scripts/canonical-custody/custody.cjs check'), 'custody', 'INSTALL')],
    ['C6 · lint FAILS when a pull_request_target job drops the canonical base condition', () => fails(custody.replace(/ && github\.event\.pull_request\.base\.ref == 'clean-main-no-secrets'/g, ''), 'custody', 'BASE_CONDITION')],
    ['C2 · lint FAILS when the App key is read outside the canonical-custody environment', () => fails(custody.replace(/environment: canonical-custody\n/g, ''), 'custody', 'SECRET_OUTSIDE_ENVIRONMENT')],
    ['C4 · relay lint FAILS on an added checkout or secret', () => fails(WF('canonical-custody-review-relay.yml').replace('steps:\n', 'steps:\n      - uses: actions/checkout@v4\n'), 'relay', 'RELAY_NOT_INERT')],
    ['C2 · only custody workflows reference the custody App secrets', () => {
      const all = fs.readdirSync(path.join(REPO, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n));
      const users = all.filter((n) => /secrets\.CANONICAL_CUSTODY_/.test(WF(n)));
      return sameSet(users, ['canonical-custody.yml', 'canonical-admit.yml']);
    }],
    ['#2574 review 1 · no separate advisory coverage job: coverage is inside the custody decision', () => !/path-coverage:|custody\.cjs coverage/.test(custody) && !/custody\.cjs coverage/.test(fs.readFileSync(path.join(REPO, 'scripts/canonical-custody/custody.cjs'), 'utf8'))],
    ['#2574 review 3 · canonical-admit resets the head to RED in an always() step', () => {
      const admit = WF('canonical-admit.yml');
      return /\n\s+- name: [^\n]*\n\s+if: always\(\)\n(?:\s+[^\n]*\n)*?\s+run: node scripts\/canonical-custody\/custody\.cjs check\s*(\n|$)/.test(admit);
    }],
    ['#2574 review 4 · the verifier runs the code of the commit pushed FROM, not the pushed tip', () => {
      const v = WF('canonical-custody-verify.yml');
      return /\n\s+ref: \$\{\{ github\.event\.before \}\}\s*\n/.test(v) && !/ref: clean-main-no-secrets/.test(v) && !/vars\.CANONICAL_CUSTODY_APP_BOT_LOGIN/.test(v);
    }],
    ['security 6 · lint FAILS a custody-environment job without the canonical github.ref guard', () => fails(custody.replace(/ && github\.ref == 'refs\/heads\/clean-main-no-secrets'/, ''), 'custody', 'REF_GUARD')],
    ['security 4 · recovery sweep runs at least every 10 minutes', () => {
      const m = /cron: '\*\/(\d+) \* \* \* \*'/.exec(custody);
      return !!m && Number(m[1]) <= 10;
    }],
    ['security 1 · a verifier that did not complete opens an exception record itself', () => {
      const v = WF('canonical-custody-verify.yml');
      return /if: always\(\) && steps\.verify\.outputs\.completed != 'true'/.test(v) && /cae-verifier-failed/.test(v) && /id: verify/.test(v)
        && /GITHUB_OUTPUT/.test(fs.readFileSync(path.join(REPO, 'scripts/canonical-custody/custody.cjs'), 'utf8'));
    }],
    ['#2574 review 4 · lint FAILS a before-ref checkout in a workflow that is not push-only', () => fails(custody.replace('ref: ${{ github.sha }}', 'ref: ${{ github.event.before }}'), 'custody', 'PR_REF')],
    // ── audit H3: the custody code is the commit the workflow definition came from ──
    ['H3a · every App-key custody checkout pins ref: ${{ github.sha }}, never the moving branch tip', () => ['canonical-custody.yml', 'canonical-admit.yml'].every((n) => {
      const t = WF(n);
      const refs = t.split('\n').filter((l) => /^\s+ref:/.test(l));
      return refs.length >= 1 && refs.every((l) => /^\s+ref: \$\{\{ github\.sha \}\}\s*$/.test(l)) && !/ref: clean-main-no-secrets/.test(t);
    }) && (WF('canonical-custody.yml').match(/ref: \$\{\{ github\.sha \}\}/g) || []).length === 3],
    ['H3b · lint FAILS a custody checkout of the moving branch tip (as a ref line and as a checkout step)', () => {
      const t = custody.replace('ref: ${{ github.sha }}', 'ref: clean-main-no-secrets');
      return fails(t, 'custody', 'CHECKOUT_NOT_BASE') && fails(t, 'custody', 'PR_REF');
    }],
    ['H3c · lint FAILS a custody checkout of any other expression', () => fails(custody.replace('ref: ${{ github.sha }}', 'ref: ${{ github.event.repository.default_branch }}'), 'custody', 'PR_REF')],
    // ── audit L3: privileged runs are throttled per head; the latest evaluation wins ──
    ['L3a · canonical-custody concurrency: one group per head for PR and relay events, one sweep group, queued not cancelled, never run_id', () => {
      const m = /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: (\w+)\s*$/m.exec(custody);
      return !!m && m[2] === 'false' && !/run_id/.test(m[1])
        && m[1] === "${{ format('canonical-custody-{0}', github.event.pull_request.head.sha || github.event.workflow_run.head_sha || 'sweep') }}";
    }],
    ['L3b · lint FAILS a custody workflow whose concurrency group is keyed by run id (no throttle)', () => fails(custody.replace(/^ {2}group: .+$/m, "  group: ${{ format('canonical-custody-{0}', github.run_id) }}"), 'custody', 'CONCURRENCY_UNTHROTTLED')],
    ['L3c · lint FAILS a custody workflow with no concurrency group', () => fails(custody.replace(/^ {2}group: .+\n/m, ''), 'custody', 'CONCURRENCY_UNTHROTTLED')],
    ['L3d · a PR head expression is tolerated ONLY as the top-level concurrency key', () => !L.lintWorkflow(custody, { role: 'custody' }).some((e) => e.rule === 'PR_REF')
      && fails(custody.replace("    environment: canonical-custody\n", "    environment: canonical-custody\n    concurrency:\n      group: ${{ github.event.pull_request.head.sha }}\n"), 'custody', 'PR_REF')],
    ['L3e · cancel-in-progress stays false in the custody workflow (a cancelled run could post after its successor)', () => fails(custody.replace(/^ {2}cancel-in-progress: false$/m, '  cancel-in-progress: true'), 'custody', 'CONCURRENCY_UNTHROTTLED')],
    ['GL1 · canonical-admit carries an inert founder-approval gate job in canonical-admission and the admit job needs it', () => {
      const admit = WF('canonical-admit.yml');
      const js = L.jobs(admit);
      const g = js.find((j) => j.name === 'founder-approval');
      const a = js.find((j) => j.name === 'admit');
      return !!g && !!a && /^\s{4}environment:\s*canonical-admission\s*$/m.test(g.lines.join('\n')) && /^\s{4}permissions:\s*\{\}\s*$/m.test(g.lines.join('\n'))
        && /^\s{4}needs:\s*\[?\s*founder-approval\s*\]?\s*$/m.test(a.lines.join('\n')) && /^\s{4}environment:\s*canonical-custody\s*$/m.test(a.lines.join('\n'));
    }],
    ['GL2 · lint FAILS when the admit job no longer needs the gate job', () => fails(WF('canonical-admit.yml').replace(/\n    needs: founder-approval/, ''), 'custody', 'GATE_NOT_REQUIRED')],
    ['GL3 · lint FAILS a gate job that checks out code', () => fails(WF('canonical-admit.yml').replace('      - name: Founder approval', '      - uses: actions/checkout@v4\n        with:\n          ref: clean-main-no-secrets\n          persist-credentials: false\n      - name: Founder approval'), 'custody', 'GATE_JOB_NOT_INERT')],
    ['GL4 · lint FAILS a gate job that reads a secret', () => fails(WF('canonical-admit.yml').replace('    environment: canonical-admission\n', '    environment: canonical-admission\n    env:\n      K: ${{ secrets.ANY }}\n'), 'custody', 'GATE_JOB_NOT_INERT')],
    ['GL5 · lint FAILS a gate job holding any permission', () => fails(WF('canonical-admit.yml').replace(/(environment: canonical-admission\n\s+permissions:) \{\}/, '$1\n      actions: read'), 'custody', 'GATE_JOB_NOT_INERT')],
    ['GL6 · lint FAILS a gate job using any action', () => fails(WF('canonical-admit.yml').replace('      - name: Founder approval', '      - uses: actions/github-script@v7\n      - name: Founder approval'), 'custody', 'GATE_JOB_NOT_INERT')],
    ['GL7 · lint FAILS canonical-admission used by a workflow that does not admit', () => fails(custody.replace('    environment: canonical-custody\n', '    environment: canonical-admission\n'), 'custody', 'GATE_ENVIRONMENT_MISUSE')],
    ['GL8 · only canonical-admit.yml enters the canonical-admission environment (any workflow, any spelling of the key)', () => {
      const all = fs.readdirSync(path.join(REPO, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n));
      return sameSet(all.filter((n) => /environment:\s*(\{[^}]*)?(name:\s*)?['"]?canonical-admission/.test(WF(n))), ['canonical-admit.yml']);
    }],
    ['GL7b · lint FAILS canonical-admission entered through the mapping form (the gate rules would not see it)', () => fails(WF('canonical-admit.yml').replace('    environment: canonical-admission\n', '    environment:\n      name: canonical-admission\n'), 'custody', 'GATE_ENVIRONMENT_MISUSE')],
    ['GL9 · lint FAILS a gate job without the canonical github.ref guard', () => fails(WF('canonical-admit.yml').replace(/(  founder-approval:\n    if:) github\.ref == 'refs\/heads\/clean-main-no-secrets'/, "$1 always()"), 'custody', 'REF_GUARD')],
    ['GL10 · the run name binds PR and head for the approver; admit reads approvals with actions: read, the verifier too', () => {
      const admit = WF('canonical-admit.yml');
      const v = WF('canonical-custody-verify.yml');
      const a = L.jobs(admit).find((j) => j.name === 'admit').lines.join('\n');
      // No ' #' on the line: YAML would read it as a comment and truncate the expression (HTTP 422 on dispatch).
      return /^run-name: \$\{\{ format\('canonical-admit \{0\}\{1\} @ \{2\}', '#', inputs\.pr_number, inputs\.expected_head_sha\) \}\}\s*$/m.test(admit)
        && !/^run-name:.*\s#/m.test(admit)
        && /\n\s+actions: read\n/.test(a) && /GATE_TOKEN: \$\{\{ github\.token \}\}/.test(a) && /\n\s+actions: read\n/.test(v);
    }],
    ['S25/S26 · triggers cover every metadata and review event (E2 §C6)', () => {
      const t = L.triggerTypes(custody, 'pull_request_target');
      const r = L.triggerTypes(WF('canonical-custody-review-relay.yml'), 'pull_request_review');
      return ['opened', 'edited', 'synchronize', 'reopened', 'ready_for_review', 'labeled', 'unlabeled'].every((x) => t.includes(x))
        && ['submitted', 'dismissed', 'edited'].every((x) => r.includes(x))
        && /workflow_run:\s*\n\s+workflows: \["Canonical Custody Review Relay"\]/.test(custody);
    }],
  ];
}

// ── contract, coverage falsifier and single-vocabulary checks ──────────────
const RULING_3_FLOOR = [
  'lib/safety/', 'lib/memory/', 'lib/consciousness/', 'lib/session/', 'app/api/session/', 'docs/canon/CANONICAL_ADMISSION_',
  'lib/writersStudio/', 'lib/writers-studio/', 'lib/livingWork/', 'app/writers-studio/', 'app/api/writers-studio/', 'app/dev/writers-studio',
  'app/press/manuscript/', 'app/book-studio/', 'app/api/book-studio/', 'components/book-studio/', 'tests/constitutional/writers-studio',
  '.github/workflows/', '.github/CODEOWNERS', 'scripts/canonical-custody/',
  'lib/manuscript/', 'lib/sanctuary/', 'lib/security/phiAccessors/', 'lib/soulPortrait/', 'app/api/soul-portrait/', 'components/soulPortrait/',
  'app/api/memory/', 'components/memory/', 'app/api/consciousness/',
];

function contractChecks(M) {
  const { K } = M;
  const contract = K.parseContract(CONTRACT_TEXT);
  const codeowners = fs.readFileSync(path.join(REPO, '.github/CODEOWNERS'), 'utf8');
  const cov = (added, co = codeowners) => K.coverageViolations({ addedPaths: added, contract, codeownersText: co });
  return [
    ['ruling 3 · the Class A floor carries every ruled entry', () => RULING_3_FLOOR.every((e) => K.classPrefixes(contract, 'class-a').includes(e))],
    ['ruling 3 · authorization and migrations stay Class B', () => ['database/migrations/', 'lib/auth/', 'app/api/auth/'].every((e) => K.classPrefixes(contract, 'class-b').includes(e) && !K.classPrefixes(contract, 'class-a').includes(e))],
    ['contract · cae-classification-v1 on clean-main-no-secrets', () => contract.contract_id === 'cae-classification-v1' && contract.canonical_branch === 'clean-main-no-secrets'],
    ['contract · a malformed contract is refused', () => { try { K.parseContract('{"contract_id":"cae-classification-v1"}'); return false; } catch (e) { return true; } }],
    ['C9 · coverage falsifier FAILS a new lib/consent-x/ file outside the floor', () => cov(['lib/consent-x/index.ts']).length === 1],
    ['C9 · coverage falsifier passes on-floor, excluded and non-keyword additions', () => cov(['lib/safety/new.ts', 'docs/policy/consent.md', 'components/Button.tsx', 'database/migrations/20261206_memory.sql']).length === 0],
    ['C9 · coverage falsifier FAILS a new path under a CODEOWNERS Class A pattern', () => cov(['lib/vault/x.ts'], codeowners.replace('# Safety system', '/lib/vault/ @Soullab\n# Safety system')).length === 1],
    ['C9 · keyword match is token-based (phiAccessors yes, philosophy no)', () => K.keywordHits('lib/x/phiStore.ts', contract).includes('phi') && K.keywordHits('lib/x/philosophy.ts', contract).length === 0],
    ['security LOW · keyword match covers plurals and stems (consents, memories, crises, consented, portraits)', () => ['lib/x/consents.ts', 'lib/x/memories.ts', 'lib/x/crises.ts', 'lib/x/consented-at.ts', 'lib/x/portraits.ts', 'lib/x/consentingParty.ts'].every((p) => K.keywordHits(p, contract).length === 1) && K.keywordHits('lib/x/consensus.ts', contract).length === 0],
    ['security LOW · composite actions under .github/actions/ are on the Class A floor', () => K.floorOf(['.github/actions/setup/action.yml'], contract).floor_class === 'class-a'],
    ['C9 · keyword tokens split hyphenated names', () => cov(['lib/sanctuaryish/sanctuary-gate.ts']).length === 1],
    ['RD1 · #2574 review 4: the candidate-only custodian file as first shipped is NOT bootstrap-ready', () => {
      const r = M.D.bootstrapReadiness({ contract: { text: CONTRACT_TEXT }, custodians: { text: CANDIDATE_CUSTODIANS_TEXT } });
      return r.ready === false && r.reasons.includes('NO_ACTIVE_CUSTODIAN');
    }],
    ['RD2 · #2574 review 4: once the founder fills and activates the interim record, it is ready', () => {
      const r = M.D.bootstrapReadiness({ contract: { text: CONTRACT_TEXT }, custodians: { text: activatedShippedText() } });
      return r.ready === true && r.reasons.length === 0;
    }],
    ['RD5 · gate: the live custodian file is ready, its sole active record is the founder_interim_gate record for Soullab (7103224), declared agent-reachable, and cae-founder-interim-01 is superseded', () => {
      const r = M.D.bootstrapReadiness({ contract: { text: CONTRACT_TEXT }, custodians: { text: SHIPPED_CUSTODIANS_TEXT } });
      const v = JSON.parse(SHIPPED_CUSTODIANS_TEXT);
      const act = v.records.filter((x) => x.status === 'active');
      const old = v.records.find((x) => x.record_id === 'cae-founder-interim-01');
      return r.ready === true && act.length === 1 && act[0].github_login === 'Soullab' && act[0].github_user_id === 7103224
        && act[0].custody_mode === 'founder_interim_gate' && act[0].agent_reachable === true && act[0].approval_environment === 'canonical-admission'
        && act[0].admission_label === FOUNDER_INTERIM_LABEL && act[0].distinct_from_founder_assertion === false && /1913/.test(act[0].authorized_by_founder_act)
        && !!old && old.status === 'superseded' && /no credentials/.test(JSON.stringify(old.revocation_or_supersession)) && act[0].supersedes === old.record_id;
    }],
    ['RD3 · #2574 review 4: an invalid contract is not ready', () => M.D.bootstrapReadiness({ contract: { text: '{}' }, custodians: { text: activatedShippedText() } }).reasons.includes('CONTRACT_INVALID')],
    ['RD4 · #2574 review 4: a placeholder identity marked active is malformed, not ready', () => M.D.bootstrapReadiness({ contract: { text: CONTRACT_TEXT }, custodians: { text: activatedShippedText({ github_login: '<PENDING_FOUNDER_CONFIRMATION>', github_user_id: 0 }) } }).reasons.includes('CUSTODIANS_MALFORMED')],
    ['contract · A7: custody_app records the registered App bot by immutable user id (365647779), not the App ID (6086877)', () => contract.custody_app && contract.custody_app.bot_user_id === 365647779
      && contract.custody_app.bot_login === 'soullab-canonical-custody[bot]' && contract.custody_app.app_slug === 'soullab-canonical-custody' && contract.custody_app.bot_user_id !== 6086877],
    ['single vocabulary · auto-labeler and covenant-gates read the contract, no private floor', () => {
      const wf = ['auto-labeler.yml', 'covenant-gates.yml'].map(WF);
      return wf.every((t) => t.includes('docs/canon/CANONICAL_ADMISSION_CLASSIFICATION_CONTRACT.json') && t.includes('scripts/canonical-custody/lib/contract.cjs')
        && !/'lib\/safety\/'/.test(t) && !/'lib\/ai\/providers\/'/.test(t));
    }],
    ['single vocabulary · consumer helper reproduces the contract floors', () => {
      const v = K.consumerVocabulary(contract);
      return sameSet(v.classA, K.classPrefixes(contract, 'class-a')) && sameSet(v.classB, K.classPrefixes(contract, 'class-b')) && sameSet(v.frontier, K.classPrefixes(contract, 'frontier-dependent'));
    }],
  ];
}

async function runSuite(libDir) {
  const M = load(libDir);
  const out = [];
  for (const fx of FIXTURES) {
    let got;
    try { got = M.D.decide(fx.state, { phase: fx.phase || 'admit' }); } catch (e) { got = { decision: 'THREW', reason: e.message }; }
    out.push({ id: fx.id, kind: 'fixture', ok: matches(got, fx.expect), detail: `got ${brief(got)} · expected ${brief(fx.expect)}` });
  }
  const run = async (kind, list) => {
    for (const [id, fn] of list) {
      let ok;
      try { ok = (await fn()) === true; } catch (e) { ok = false; }
      out.push({ id, kind, ok, detail: '' });
    }
  };
  await run('orchestration', asyncChecks(M));
  await run('lint', lintChecks(M));
  await run('contract', contractChecks(M));
  return out;
}

module.exports = { runSuite, matches, brief, RULING_3_FLOOR };
