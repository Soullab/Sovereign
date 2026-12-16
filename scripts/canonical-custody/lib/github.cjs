'use strict';
// Thin GitHub REST adapter for canonical-custody (E3 §2.2). It fetches FRESH state through the
// API only: it never checks out, builds or executes PR code. Base-branch records (contract,
// custodians) are read at the base-branch tip, never at the PR head (E3 T4). Every partial or
// failed read is reported as such, so the pure decision function can fail closed.

const K = require('./contract.cjs');

const API = 'https://api.github.com';

function client({ token, fetchImpl = globalThis.fetch, apiBase = API } = {}) {
  if (!token) throw new Error('no GitHub token');
  // Last rate-limit state GitHub reported for this token (x-ratelimit-* headers). The recovery
  // sweep reads it so that it never spends the installation's whole hourly budget: the custody
  // check on new PR heads and canonical-admit share that budget and must keep headroom.
  let budget = null;
  async function request(method, path, body) {
    const res = await fetchImpl(path.startsWith('http') ? path : `${apiBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'soullab-canonical-custody',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const remaining = Number(res.headers.get('x-ratelimit-remaining'));
    if (res.headers.get('x-ratelimit-remaining') !== null && Number.isFinite(remaining)) {
      budget = { remaining, reset: Number(res.headers.get('x-ratelimit-reset')) || null };
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const e = new Error(`${method} ${path} → ${res.status} ${data && data.message ? data.message : ''}`.trim());
      e.status = res.status;
      throw e;
    }
    return { data, link: res.headers.get('link') || '' };
  }
  const get = async (p) => (await request('GET', p)).data;
  // Follows rel="next". complete=false only if a page cap is hit; a failing page throws.
  async function paginate(p, { maxPages = 40 } = {}) {
    const items = [];
    let url = p + (p.includes('?') ? '&' : '?') + 'per_page=100';
    for (let page = 0; page < maxPages; page += 1) {
      const { data, link } = await request('GET', url);
      items.push(...(Array.isArray(data) ? data : []));
      const next = /<([^>]+)>;\s*rel="next"/.exec(link);
      if (!next) return { items, complete: true };
      url = next[1];
    }
    return { items, complete: false };
  }
  return { request, get, paginate, budget: () => budget };
}

const pickUser = (u) => (u ? { id: u.id, login: u.login, type: u.type } : null);

async function capture(fn) {
  try {
    return await fn();
  } catch (e) {
    return { unavailable: true, error: String(e && e.message) };
  }
}

async function readFileAt(gh, repo, path, ref, { absentOk }) {
  try {
    const d = await gh.get(`/repos/${repo}/contents/${encodeURI(path)}?ref=${ref}`);
    if (!d || d.type !== 'file' || typeof d.content !== 'string') return { unavailable: true };
    return { blob_sha: d.sha, text: Buffer.from(d.content, d.encoding || 'base64').toString('utf8') };
  } catch (e) {
    if (e.status === 404 && absentOk) return { absent: true };
    return { unavailable: true, error: String(e && e.message) };
  }
}

// state for decide(). opts.baseSha pins the records (the verifier uses the merge's parent).
async function gatherState(gh, { repo, prNumber, canonicalBranch, baseSha, sharingOverride } = {}) {
  const pr = await gh.get(`/repos/${repo}/pulls/${prNumber}`);
  const state = {
    pr: {
      number: pr.number,
      base_ref: pr.base.ref,
      head_sha: pr.head.sha,
      body: pr.body,
      labels: (pr.labels || []).map((l) => l.name),
      author: pickUser(pr.user),
      state: pr.state,
      merged_at: pr.merged_at,
      merged_by: pickUser(pr.merged_by),
    },
  };
  if (pr.base.ref !== canonicalBranch) return state;

  const tip = baseSha || (await capture(async () => (await gh.get(`/repos/${repo}/branches/${canonicalBranch}`)).commit.sha));
  state.pr.base_sha = typeof tip === 'string' ? tip : undefined;

  state.files = await capture(async () => {
    const { items, complete } = await gh.paginate(`/repos/${repo}/pulls/${prNumber}/files`, { maxPages: 30 });
    return {
      complete: complete && items.length === pr.changed_files && items.length < 3000,
      items: items.map((f) => ({ filename: f.filename, previous_filename: f.previous_filename || undefined, status: f.status })),
    };
  });
  state.commits = await capture(async () => {
    const { items, complete } = await gh.paginate(`/repos/${repo}/pulls/${prNumber}/commits`, { maxPages: 3 });
    return {
      complete: complete && items.length === pr.commits && items.length < 250,
      items: items.map((c) => ({
        sha: c.sha,
        message: c.commit && c.commit.message,
        author: pickUser(c.author),
        committer: pickUser(c.committer),
        author_git: c.commit && c.commit.author ? { name: c.commit.author.name, email: c.commit.author.email } : null,
        committer_git: c.commit && c.commit.committer ? { name: c.commit.committer.name, email: c.commit.committer.email } : null,
      })),
    };
  });
  state.reviews = await capture(async () => {
    const { items, complete } = await gh.paginate(`/repos/${repo}/pulls/${prNumber}/reviews`);
    return { complete, items: items.map((r) => ({ id: r.id, user: pickUser(r.user), state: r.state, commit_id: r.commit_id, submitted_at: r.submitted_at })) };
  });
  if (sharingOverride !== undefined) state.open_canonical_prs_with_head = sharingOverride;
  else {
    const sharing = await capture(async () => (await gh.paginate(`/repos/${repo}/commits/${pr.head.sha}/pulls`, { maxPages: 10 })).items.filter((p) => p.state === 'open' && p.base.ref === canonicalBranch && p.head.sha === pr.head.sha).length);
    state.open_canonical_prs_with_head = typeof sharing === 'number' ? sharing : null;
  }
  if (state.pr.base_sha) {
    state.contract = await readFileAt(gh, repo, K.CONTRACT_PATH, state.pr.base_sha, { absentOk: false });
    state.custodians = await readFileAt(gh, repo, K.CUSTODIANS_PATH, state.pr.base_sha, { absentOk: true });
    state.codeowners = await readFileAt(gh, repo, K.CODEOWNERS_PATH, state.pr.base_sha, { absentOk: true });
  } else {
    state.contract = { unavailable: true };
    state.custodians = { unavailable: true };
    state.codeowners = { unavailable: true };
  }
  // Read consistency (#2574 security review, item 2): re-read the PR last. If its head or base
  // moved while files, commits and reviews were being read, the state is void.
  const again = await capture(async () => gh.get(`/repos/${repo}/pulls/${prNumber}`));
  state.read_consistent = !again.unavailable && again.head && again.head.sha === pr.head.sha && again.base && again.base.sha === pr.base.sha && again.base.ref === pr.base.ref;
  // The head copy of the custodian file, only when the PR changes it, only for the succession
  // refusal (review of #2574, item 4). It never supplies authority.
  const items = state.files && Array.isArray(state.files.items) ? state.files.items : [];
  if (items.some((f) => f.filename === K.CUSTODIANS_PATH || f.previous_filename === K.CUSTODIANS_PATH)) {
    state.custodians_head = await readFileAt(gh, repo, K.CUSTODIANS_PATH, pr.head.sha, { absentOk: true });
  }
  return state;
}

// The founder interim gate evidence for one canonical-admit run: the run record and its
// environment approvals (GET /actions/runs/{id}/approvals). Read with a token holding
// actions: read (the job's GITHUB_TOKEN); the custody App holds no actions permission.
async function readGateEvidence(gh, repo, runId) {
  if (!gh || !/^[0-9]+$/.test(String(runId || ''))) return { unavailable: true, error: 'no canonical-admit run id' };
  const id = Number(runId);
  const run = await capture(async () => {
    const r = await gh.get(`/repos/${repo}/actions/runs/${id}`);
    return { id: r.id, path: r.path, event: r.event, head_branch: r.head_branch, display_title: r.display_title };
  });
  const approvals = await capture(async () => {
    const d = await gh.get(`/repos/${repo}/actions/runs/${id}/approvals`);
    if (!Array.isArray(d)) return { unavailable: true };
    return { items: d.map((a) => ({ state: a.state, user: pickUser(a.user), environments: (a.environments || []).map((e) => ({ name: e && e.name })) })) };
  });
  return { current_run_id: id, run, approvals };
}

// Ports for orchestrate.cjs. Check runs are created with the custody App's installation token,
// which is what pins the required context to the App (E3 T2). runId is GITHUB_RUN_ID of the
// executing canonical-admit run; gateGh is the client that reads its approvals.
function ports(gh, { repo, canonicalBranch, checkName = 'canonical-custody', appId, runId, gateGh, log = console.log } = {}) {
  const checkBody = (a) => ({ name: checkName, head_sha: a.head_sha, external_id: a.external_id });
  return {
    canonicalBranch,
    log,
    getState: (n) => gatherState(gh, { repo, prNumber: n, canonicalBranch }),
    getGateEvidence: () => readGateEvidence(gateGh, repo, runId),
    // null when no response has reported a budget yet; the sweep then proceeds as before.
    rateBudget: () => (typeof gh.budget === 'function' ? gh.budget() : null),
    async startCheck(a) {
      const { data } = await gh.request('POST', `/repos/${repo}/check-runs`, Object.assign(checkBody(a), { status: 'in_progress', started_at: new Date().toISOString() }));
      return data;
    },
    async completeCheck(run, a) {
      await gh.request('PATCH', `/repos/${repo}/check-runs/${run.id}`, { status: 'completed', conclusion: a.conclusion, completed_at: new Date().toISOString(), output: { title: a.title.slice(0, 250), summary: a.summary.slice(0, 60000) } });
    },
    async postCompleted(a) {
      await gh.request('POST', `/repos/${repo}/check-runs`, Object.assign(checkBody(a), { status: 'completed', conclusion: a.conclusion, completed_at: new Date().toISOString(), output: { title: a.title.slice(0, 250), summary: a.summary.slice(0, 60000) } }));
    },
    async merge({ prNumber, sha, commit_title, commit_message }) {
      return (await gh.request('PUT', `/repos/${repo}/pulls/${prNumber}/merge`, { sha, merge_method: 'merge', commit_title, commit_message })).data;
    },
    async listOpenCanonicalPrs() {
      const { items } = await gh.paginate(`/repos/${repo}/pulls?state=open&base=${canonicalBranch}`);
      return items.map((p) => ({ number: p.number, head_sha: p.head.sha }));
    },
    async latestCustodyCheck(sha) {
      const q = `/repos/${repo}/commits/${sha}/check-runs?check_name=${encodeURIComponent(checkName)}&filter=latest${appId ? `&app_id=${appId}` : ''}`;
      const d = await gh.get(q);
      const run = (d.check_runs || [])[0];
      return run ? { status: run.status, conclusion: run.conclusion, title: run.output && run.output.title, completed_at: run.completed_at, started_at: run.started_at } : null;
    },
    async listOpenCanonicalPrsForHead(sha) {
      const { items: d } = await gh.paginate(`/repos/${repo}/commits/${sha}/pulls`, { maxPages: 10 });
      return d.filter((p) => p.state === 'open' && p.base.ref === canonicalBranch && p.head.sha === sha).map((p) => ({ number: p.number }));
    },
  };
}

// Ports for the post-admission verifier (GITHUB_TOKEN; it posts issue comments only).
// Audit L2: a marker suppresses a record only when it was written by THIS verifier run (any
// attempt of it): every verifier comment ends with a run-binding line carrying GITHUB_RUN_ID,
// and only github-actions[bot] comments that carry the marker AND this run's binding line
// count. A comment planted by any other workflow, or by an earlier run, suppresses nothing.
// No run id → no marker is trusted (fail closed: the record is posted).
function verifierPorts(gh, { repo, canonicalBranch, before, after, issueNumber, runId, log = console.log } = {}) {
  const runLine = /^[0-9]+$/.test(String(runId || '')) ? `<!-- cae-verifier-run:${runId} -->` : null;
  // Exactly one `Canonical-Admit-Run:` line, written by canonical-admit into the merge commit.
  async function gateEvidenceFor(message) {
    const ids = [...String(message || '').matchAll(/^Canonical-Admit-Run: ([0-9]+)\s*$/gm)].map((m) => m[1]);
    if (ids.length !== 1) return { unavailable: true, error: `merge message names ${ids.length} canonical-admit runs` };
    return readGateEvidence(gh, repo, ids[0]);
  }
  return {
    log,
    // { shas, incomplete }: incomplete when the walk did not reach the previous tip (review of
    // #2574, item 7) — reported as an exception, never silently truncated.
    async listFirstParentCommits() {
      if (!/^[0-9a-f]{40}$/.test(after)) throw new Error('verifier needs the pushed SHA');
      if (!before || /^0+$/.test(before)) return { shas: [after], incomplete: true };
      const shas = [];
      let sha = after;
      for (let i = 0; i < 100 && sha && sha !== before; i += 1) {
        shas.push(sha);
        const c = await gh.get(`/repos/${repo}/commits/${sha}`);
        sha = c.parents && c.parents[0] ? c.parents[0].sha : null;
      }
      return { shas, incomplete: sha !== before };
    },
    async getMergeEvidence(sha) {
      const c = await gh.get(`/repos/${repo}/commits/${sha}`);
      const parent = c.parents && c.parents[0] ? c.parents[0].sha : null;
      const { items: pulls } = await gh.paginate(`/repos/${repo}/commits/${sha}/pulls`, { maxPages: 10 });
      const pr = pulls.find((p) => p.merged_at && p.merge_commit_sha === sha && p.base.ref === canonicalBranch);
      if (!pr) {
        // a merge commit pushed directly lists no files of its own: diff against the first parent
        const files = (c.parents || []).length > 1 && parent ? (await gh.get(`/repos/${repo}/compare/${parent}...${sha}`)).files || [] : c.files || [];
        if (files.length >= 300) return { unavailable: true, error: 'direct push file list may be truncated' };
        const contract = parent ? await readFileAt(gh, repo, K.CONTRACT_PATH, parent, { absentOk: false }) : { unavailable: true };
        return { kind: 'direct', paths: files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean)), contract };
      }
      const state = await gatherState(gh, { repo, prNumber: pr.number, canonicalBranch, baseSha: parent, sharingOverride: 1 });
      // founder interim gate: the merge is bound to the canonical-admit run its message names
      state.gate = await gateEvidenceFor(c.commit && c.commit.message);
      const { items: timeline } = await gh.paginate(`/repos/${repo}/issues/${pr.number}/timeline`);
      const dismissals = timeline
        .filter((e) => e.event === 'review_dismissed' && e.dismissed_review)
        .map((e) => ({ review_id: e.dismissed_review.review_id, dismissed_at: e.created_at, original_state: String(e.dismissed_review.state || '').toUpperCase() }));
      return { kind: 'pr', pr_number: pr.number, state, dismissals, merged_at: state.pr.merged_at, merged_by: state.pr.merged_by };
    },
    gateEvidenceFor,
    // Only the verifier's own comments count (review of #2574, item 5): a marker planted by any
    // other author cannot suppress an exception record.
    async hasIssueMarker(marker) {
      const { items } = await gh.paginate(`/repos/${repo}/issues/${issueNumber}/comments`, { maxPages: 100 });
      if (!runLine) return false;
      return items.some((c) => c.user && c.user.login === 'github-actions[bot]' && c.user.type === 'Bot' && (c.body || '').includes(marker) && (c.body || '').split('\n').includes(runLine));
    },
    async postIssueComment(body) {
      await gh.request('POST', `/repos/${repo}/issues/${issueNumber}/comments`, { body: runLine ? `${body}\n${runLine}` : body });
    },
  };
}

// Installation-token permissions per mode (review of #2574, item 9): only canonical-admit may
// write contents (the merge). Admitting a change to .github/workflows/ would also need the
// App's `workflows` permission, which is a founder configuration decision; without it that
// merge fails closed.
function installationPermissions(mode) {
  if (['check', 'relay', 'sweep'].includes(mode)) return { checks: 'write', contents: 'read', pull_requests: 'read' };
  if (mode === 'admit') return { checks: 'write', contents: 'write', pull_requests: 'read' };
  throw new Error(`no custody App token for mode ${mode}`);
}

module.exports = { client, gatherState, ports, verifierPorts, readFileAt, readGateEvidence, installationPermissions };
