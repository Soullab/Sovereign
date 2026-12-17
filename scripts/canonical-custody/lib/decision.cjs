'use strict';
// canonical-custody · the pure decision function (CAE-01, E3 §2.2).
//
//   (fresh PR state, base-branch records) -> { decision, reason, diagnostics, ... }
//
// No I/O. Implements E2 §C/§D/§E/§F/§G as amended by E2R1, E3 §3, E3R1 and founder rulings
// 1–6 (#1913 issuecomment-7451646766) and the founder interim custody ruling
// (issuecomment-7451661511), and the founder interim GATE ruling ("Yes, build it", 2026-12-06):
// with no founder-only review identity available, Class A admission under founder interim
// custody is a GitHub environment approval (canonical-admission) on the canonical-admit run
// itself, by the founder's account id. Where an amendment and E2 differ, the amendment governs.
//
// Fail-closed shape: every unknown, malformed, truncated or unresolved input is RED, and
// no catch-all can return PASS (E2 §G). Labels never reach the decision (E2R1).

const crypto = require('crypto');
const K = require('./contract.cjs');

const FOUNDER_INTERIM_LABEL = 'FOUNDER_INTERIM_CUSTODY: not independent concurrence';
const GATE_ENVIRONMENT = 'canonical-admission';
const ADMIT_WORKFLOW_PATH = '.github/workflows/canonical-admit.yml';
// The run-name of canonical-admit; it is what the founder sees when approving the deployment.
const ADMIT_RUN_TITLE = /^canonical-admit #(\d+) @ ([0-9a-f]{40})$/;

const REASONS = Object.freeze({
  PASS: Object.freeze(['NON_CLASS_A', 'CLASS_A_CUSTODY_SATISFIED', 'FOUNDER_INTERIM_CUSTODY_SATISFIED', 'FOUNDER_INTERIM_GATE_SATISFIED']),
  REFUSAL: Object.freeze([
    'CLASS_DECLARATION_MISSING',
    'CLASS_DECLARATION_CONFLICT',
    'DECLARED_BELOW_PATH_MINIMUM',
    'DECLARATION_NOT_HEAD_BOUND',
    'CUSTODIAN_RECORD_ABSENT',
    'CUSTODIAN_NOT_ACTIVE',
    'CUSTODIAN_LOGIN_MISMATCH',
    'CUSTODIAN_ID_MISMATCH',
    'REVIEWER_UNGOVERNED',
    'REVIEWER_IS_FOUNDER',
    'REVIEWER_IS_PR_AUTHOR',
    'REVIEWER_IS_COMMIT_ACTOR',
    'REVIEWER_NOT_HUMAN_ACTOR',
    'APPROVED_REVIEW_ABSENT',
    'REVIEW_STALE_HEAD',
    'CLASS_A_AWAITING_ADMISSION',
    'PATH_COVERAGE_GAP',
    'CUSTODIAN_SUCCESSION_GAP',
    'GATE_APPROVAL_ABSENT',
    'GATE_APPROVER_MISMATCH',
    'GATE_APPROVAL_NOT_FOR_THIS_RUN',
    'GATE_HEAD_MOVED',
  ]),
  INSTRUMENT_ERROR: Object.freeze([
    'CLASSIFICATION_RESOLVER_UNAVAILABLE',
    'CURRENT_PR_STATE_UNAVAILABLE',
    'PR_STATE_MOVED_DURING_READ',
    'NON_CANONICAL_BASE',
    'AMBIGUOUS_PR_FOR_HEAD',
    'CHANGED_PATHS_UNAVAILABLE',
    'CHANGED_PATHS_INCOMPLETE',
    'COMMIT_RANGE_UNAVAILABLE',
    'COMMIT_RANGE_INCOMPLETE',
    'CUSTODIAN_RECORD_UNREADABLE',
    'CUSTODIAN_RECORD_MALFORMED',
    'CODEOWNERS_UNREADABLE',
    'AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD',
    'REVIEW_API_UNAVAILABLE',
    'COAUTHOR_IDENTITY_UNRESOLVED',
    'COMMIT_ACTOR_IDENTITY_UNRESOLVED',
    'GATE_EVIDENCE_UNAVAILABLE',
    'EVALUATOR_FAULT',
  ]),
  // ⛔ never affects the decision (E2 §C7)
  DIAGNOSTIC: Object.freeze(['CLASS_LABEL_DIVERGENCE', 'FRONTIER_LABEL_DIVERGENCE', 'BODY_DECLARATION_DIVERGENCE', 'FOUNDER_INTERIM_CUSTODY']),
});

function conclusionFor(decision) {
  return decision === 'PASS' ? 'success' : 'failure';
}

// decision and reason are never overridable by the extra fields.
function outcome(decision, reason, extra = {}) {
  return Object.assign({}, extra, { decision, reason });
}
const pass = (reason, extra) => outcome('PASS', reason, extra);
const refusal = (reason, extra) => outcome('REFUSAL', reason, extra);
const ie = (reason, extra) => outcome('INSTRUMENT_ERROR', reason, extra);

// ── public entry ─────────────────────────────────────────────────────────
// phase 'check' : the canonical-custody required check. Class A is RED by default
//                 (CLASS_A_AWAITING_ADMISSION) even when the chain holds (E3R1 B).
// phase 'admit' : inside canonical-admit, the only place Class A can turn green.
function decide(state, opts = {}) {
  const phase = opts.phase === 'admit' ? 'admit' : 'check';
  let r;
  try {
    r = evaluate(state, phase);
  } catch (err) {
    r = ie('EVALUATOR_FAULT', { detail: String((err && err.message) || err) });
  }
  return finalize(r, phase);
}

function finalize(r, phase) {
  const known = r && REASONS[r.decision] && REASONS[r.decision].includes(r.reason);
  const out = known ? r : ie('EVALUATOR_FAULT', { detail: `unenumerated outcome ${r && r.decision}/${r && r.reason}` });
  out.diagnostics = [...new Set(out.diagnostics || [])].sort();
  out.conclusion = conclusionFor(out.decision);
  out.phase = phase;
  return out;
}

function evaluate(state, phase) {
  const contract = readContract(state.contract);
  if (!contract) return ie('CLASSIFICATION_RESOLVER_UNAVAILABLE');

  const pr = state.pr;
  if (!pr || pr.unavailable || typeof pr.head_sha !== 'string' || !(typeof pr.body === 'string' || pr.body === null)) return ie('CURRENT_PR_STATE_UNAVAILABLE');
  if (pr.base_ref !== contract.canonical_branch) return ie('NON_CANONICAL_BASE');
  // the adapter re-reads the PR last; a head or base that moved mid-read voids the state
  if (state.read_consistent !== true) return ie('PR_STATE_MOVED_DURING_READ');
  const sharing = state.open_canonical_prs_with_head;
  if (!Number.isInteger(sharing) || sharing < 1) return ie('CURRENT_PR_STATE_UNAVAILABLE');
  if (sharing > 1) return ie('AMBIGUOUS_PR_FOR_HEAD');

  const files = state.files;
  if (!files || files.unavailable || !Array.isArray(files.items)) return ie('CHANGED_PATHS_UNAVAILABLE');
  if (files.complete !== true) return ie('CHANGED_PATHS_INCOMPLETE');
  const commits = state.commits;
  if (!commits || commits.unavailable || !Array.isArray(commits.items)) return ie('COMMIT_RANGE_UNAVAILABLE');
  if (commits.complete !== true) return ie('COMMIT_RANGE_INCOMPLETE');

  const labels = Array.isArray(pr.labels) ? pr.labels.slice() : [];
  const cls = classify({ contract, body: pr.body || '', labels, files: files.items, commits: commits.items });
  if (cls.refusal) return refusal(cls.refusal);
  const base = { effective_class: cls.effective_class, frontier_required: cls.frontier_required, diagnostics: cls.diagnostics };

  // E3R1 C4 as a decision input (review of #2574, item 1): a NEW sacred-looking path outside the
  // Class A floor and the excluded map refuses admission of every class, Class A included. The
  // gap closes only through a contract change already on the base.
  const owners = readCodeowners(state.codeowners);
  if (owners === null) return ie('CODEOWNERS_UNREADABLE');
  const gaps = K.coverageViolations({ addedPaths: addedPaths(files.items), contract, codeownersText: owners });
  if (gaps.length) return refusal('PATH_COVERAGE_GAP', { effective_class: cls.effective_class, coverage_gaps: gaps });

  // Review of #2574, item 4: a custodian-file change may never leave the base without an active
  // custodian, or the next activation would need a custodian to admit it.
  if (files.items.some((f) => f.filename === K.CUSTODIANS_PATH || f.previous_filename === K.CUSTODIANS_PATH)) {
    const gap = successionGap(state.custodians_head);
    if (gap) return gap;
  }

  if (cls.effective_class !== 'class-a') return pass('NON_CLASS_A', base);

  const custody = evaluateCustody(state, { head: pr.head_sha, prNumber: pr.number, prAuthor: pr.author, commits: commits.items, phase });
  const merged = Object.assign({}, custody, {
    effective_class: base.effective_class,
    frontier_required: base.frontier_required,
    diagnostics: base.diagnostics.concat(custody.diagnostics || []),
  });
  if (merged.decision === 'PASS' && phase !== 'admit') {
    return refusal('CLASS_A_AWAITING_ADMISSION', Object.assign({}, merged, { custody_chain_satisfied: true }));
  }
  return merged;
}

const NOT_ADDED = new Set(['modified', 'removed', 'changed', 'unchanged']);

// Paths that did not exist on the base: added, copied, the new name of a rename, and any
// status not positively known to be an existing path (fail closed).
function addedPaths(items) {
  return items.filter((f) => !NOT_ADDED.has(f.status)).map((f) => f.filename);
}

// Base CODEOWNERS text; '' when the base has none; null when it could not be read.
function readCodeowners(src) {
  if (src && src.absent) return '';
  if (!src || src.unavailable || typeof src.text !== 'string') return null;
  return src.text;
}

// The head copy of the custodian file is read for this refusal only; it never supplies
// authority (E3 T4: authority is read from the base).
function successionGap(head) {
  if (!head || head.unavailable) return ie('CUSTODIAN_RECORD_UNREADABLE');
  const reg = readCustodians(head);
  if (reg.status === 'unreadable') return ie('CUSTODIAN_RECORD_UNREADABLE');
  if (reg.status !== 'ok' || !activeCustodians(reg.value).length) return refusal('CUSTODIAN_SUCCESSION_GAP');
  return null;
}

function activeCustodians(reg) {
  return reg.records.filter((r) => r.status === 'active' && r.scope.includes('canonical_class_a'));
}

// B5 pre-flight (review of #2574, item 4): the founder-only act that makes canonical-custody a
// required check may follow only a base on which Class A can actually be admitted. Requiring
// the check over a candidate-only base deadlocks every Class A PR, the activation PR included.
function bootstrapReadiness({ contract, custodians } = {}) {
  const reasons = [];
  if (!readContract(contract)) reasons.push('CONTRACT_INVALID');
  const reg = readCustodians(custodians);
  if (reg.status !== 'ok' && reg.status !== 'absent') reasons.push(`CUSTODIANS_${reg.status.toUpperCase()}`);
  else if (reg.status === 'absent' || activeCustodians(reg.value).length === 0) reasons.push('NO_ACTIVE_CUSTODIAN');
  return { ready: reasons.length === 0, reasons };
}

function readContract(src) {
  if (!src || src.unavailable || typeof src.text !== 'string') return null;
  try {
    return K.parseContract(src.text);
  } catch (e) {
    return null;
  }
}

// ── classification (E2 §C4 as amended by ruling 2) ────────────────────────
function classify({ contract, body, labels, files, commits }) {
  const diagnostics = new Set();
  const rank = contract.rank;
  const paths = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  const floor = K.floorOf(paths, contract);

  const declared = parseBodyDeclaration(body, contract);
  if (declared.status === 'missing') return { refusal: 'CLASS_DECLARATION_MISSING' };
  if (declared.status === 'conflict') return { refusal: 'CLASS_DECLARATION_CONFLICT' };
  const trailers = parseTrailers(commits, contract);
  if (trailers.status === 'conflict') return { refusal: 'CLASS_DECLARATION_CONFLICT' };
  if (rank[declared.cls] < rank[floor.floor_class]) return { refusal: 'DECLARED_BELOW_PATH_MINIMUM' };

  const classLabels = labels.filter((l) => contract.labels.class_labels.includes(l));
  // ruling 2: effective = max(path floor, commit-bound trailers). Never the body, never a label.
  const effective = maxClass(rank, [floor.floor_class].concat(trailers.classes));
  if (declared.cls === 'class-a' && effective !== 'class-a') return { refusal: 'DECLARATION_NOT_HEAD_BOUND' };
  if (declared.cls !== effective) diagnostics.add('BODY_DECLARATION_DIVERGENCE');

  // frontier_required is orthogonal to the risk class (E2 §C4, E2R1 §C5b).
  const frontierRequired = floor.frontier_touched;
  for (const label of classLabels) {
    if (label !== effective) diagnostics.add('CLASS_LABEL_DIVERGENCE');
  }
  const frontierLabelled = labels.includes(contract.labels.frontier_label);
  if (frontierLabelled !== frontierRequired) diagnostics.add('FRONTIER_LABEL_DIVERGENCE');

  return { effective_class: effective, frontier_required: frontierRequired, diagnostics: [...diagnostics] };
}

function maxClass(rank, classes) {
  return classes.reduce((a, b) => (rank[b] > rank[a] ? b : a));
}

// Exactly one recognised checkbox. Zero → missing. More than one, or an unrecognised
// classification checkbox → conflict (E2 §C4, E3 §3). Free text never resolves to Class C.
function parseBodyDeclaration(body, contract) {
  const map = contract.body_declaration.checkbox_labels;
  const checked = new Set();
  let unrecognised = false;
  for (const line of String(body).split(/\r?\n/)) {
    const m = /^\s*[-*+]\s*\[[xX]\]\s*\*\*([^*]+)\*\*/.exec(line);
    if (!m) continue;
    const label = m[1].split(/\s+[—–-]\s+/)[0].trim();
    if (!/^(class\b|frontier)/i.test(label)) continue;
    if (Object.prototype.hasOwnProperty.call(map, label)) checked.add(map[label]);
    else unrecognised = true;
  }
  if (checked.size === 0 && !unrecognised) return { status: 'missing' };
  if (unrecognised || checked.size > 1) return { status: 'conflict' };
  return { status: 'ok', cls: [...checked][0] };
}

// Canonical-Class trailers on every commit in merge-base..head (ruling 2). They can only raise.
function parseTrailers(commits, contract) {
  const key = contract.commit_trailer.key.toLowerCase();
  const values = contract.commit_trailer.values;
  const classes = [];
  for (const c of commits) {
    for (const line of String(c.message || '').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(line);
      if (!m || m[1].toLowerCase() !== key) continue;
      if (!Object.prototype.hasOwnProperty.call(values, m[2])) return { status: 'conflict' };
      classes.push(values[m[2]]);
    }
  }
  return { status: 'ok', classes };
}

// ── custodian registry (E2 §D, founder interim ruling) ───────────────────
const STATUSES = ['candidate', 'active', 'suspended', 'revoked', 'superseded'];
const MODES = ['independent', 'founder_interim', 'founder_interim_gate'];

function lc(s) {
  return String(s || '').toLowerCase();
}

function validIdentity(x) {
  return x && typeof x.github_login === 'string' && x.github_login.length > 0 && Number.isInteger(x.github_user_id) && x.github_user_id > 0;
}

function validRecord(r, reg) {
  if (!r || typeof r !== 'object') return false;
  for (const k of ['record_id', 'custodian_human_name', 'github_login', 'authorized_by_founder_act']) if (typeof r[k] !== 'string' || !r[k]) return false;
  if (!Number.isInteger(r.github_user_id) || r.github_user_id < 0) return false;
  if (r.github_actor_type !== 'User' || r.role !== 'canonical_class_a_custodian') return false;
  if (!Array.isArray(r.scope) || !r.scope.every((s) => typeof s === 'string')) return false;
  if (!STATUSES.includes(r.status)) return false;
  const mode = r.custody_mode === undefined ? 'independent' : r.custody_mode;
  if (!MODES.includes(mode)) return false;
  if (r.status === 'active') {
    if (r.github_user_id === 0 || /[<>]/.test(r.github_login)) return false;
    if (typeof r.effective_at !== 'string' || Number.isNaN(Date.parse(r.effective_at))) return false;
  }
  if (mode === 'independent' && r.status === 'active' && r.distinct_from_founder_assertion !== true) return false;
  if (mode === 'founder_interim_gate') {
    // The founder's account approves the canonical-admission environment. That account is
    // agent-reachable; the record must say so truthfully (it may not hide the weakness).
    if (r.admission_label !== FOUNDER_INTERIM_LABEL || r.distinct_from_founder_assertion !== false) return false;
    if (r.approval_environment !== GATE_ENVIRONMENT) return false;
    const reachable = reg.agent_reachable_identities.some((a) => a.github_user_id === r.github_user_id || lc(a.github_login) === lc(r.github_login));
    if (r.agent_reachable !== reachable) return false;
    if (!reg.founder_identities.some((f) => f.github_user_id === r.github_user_id && lc(f.github_login) === lc(r.github_login))) return false;
  }
  if (mode === 'founder_interim') {
    if (r.admission_label !== FOUNDER_INTERIM_LABEL || r.distinct_from_founder_assertion !== false) return false;
    if (r.status === 'active') {
      // the founder-only identity: a governed founder identity that no agent can reach
      if (reg.agent_reachable_identities.some((a) => a.github_user_id === r.github_user_id || lc(a.github_login) === lc(r.github_login))) return false;
      if (!reg.founder_identities.some((f) => f.github_user_id === r.github_user_id && lc(f.github_login) === lc(r.github_login))) return false;
    }
  }
  return true;
}

function readCustodians(src) {
  if (!src || src.unavailable) return { status: 'unreadable' };
  if (src.absent) return { status: 'absent' };
  if (typeof src.text !== 'string') return { status: 'unreadable' };
  let v;
  try {
    v = JSON.parse(src.text);
  } catch (e) {
    return { status: 'malformed' };
  }
  if (!v || v.schema_version !== '1' || !Array.isArray(v.records)) return { status: 'malformed' };
  if (!Array.isArray(v.founder_identities) || v.founder_identities.length === 0 || !v.founder_identities.every(validIdentity)) return { status: 'malformed' };
  if (!Array.isArray(v.agent_reachable_identities) || !v.agent_reachable_identities.every(validIdentity)) return { status: 'malformed' };
  if (!v.records.every((r) => validRecord(r, v))) return { status: 'malformed' };
  if (ambiguous(v.records)) return { status: 'ambiguous' };
  return { status: 'ok', value: v };
}

function ambiguous(records) {
  const ids = new Set(records.map((r) => r.record_id));
  if (ids.size !== records.length) return true;
  const active = records.filter((r) => r.status === 'active' && r.scope.includes('canonical_class_a'));
  if (new Set(active.map((r) => r.github_user_id)).size !== active.length) return true;
  if (new Set(active.map((r) => lc(r.github_login))).size !== active.length) return true;
  // an interim record (review or gate) is the sole active record: exactly one active
  const interim = active.filter((r) => r.custody_mode === 'founder_interim' || r.custody_mode === 'founder_interim_gate');
  if (interim.length > 1 || (interim.length === 1 && active.length > 1)) return true;
  return false;
}

// ── review selection (E2 §E4) ────────────────────────────────────────────
const RELEVANT = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

function latestApprovals(items) {
  const sorted = items
    .filter((r) => r && r.user && RELEVANT.has(r.state))
    .slice()
    .sort((a, b) => (String(a.submitted_at) < String(b.submitted_at) ? -1 : String(a.submitted_at) > String(b.submitted_at) ? 1 : a.id - b.id));
  const byUser = new Map();
  for (const r of sorted) byUser.set(r.user.id, r);
  return [...byUser.values()].filter((r) => r.state === 'APPROVED');
}

// ── commit participation (E2 §F3–§F5) ────────────────────────────────────
function coAuthors(message) {
  const out = [];
  const re = /^\s*Co-authored-by:\s*(.*?)\s*<([^>]*)>\s*$/gim;
  let m;
  while ((m = re.exec(String(message || '')))) out.push({ name: m[1], email: m[2] });
  return out;
}

function noreplyIdentity(email) {
  const a = /^(\d+)\+([^@]+)@users\.noreply\.github\.com$/i.exec(String(email || ''));
  if (a) return { id: Number(a[1]), login: a[2] };
  const b = /^([^@+]+)@users\.noreply\.github\.com$/i.exec(String(email || ''));
  if (b) return { login: b[1] };
  return null;
}

function plausiblyNames(g, user, record) {
  const name = lc(g.name).trim();
  const email = lc(g.email);
  const login = lc(user.login);
  const human = lc(record.custodian_human_name).trim();
  return (login && (name.includes(login) || email.includes(login))) || (human && name === human);
}

function participation(user, record, commits) {
  let unresolved = null;
  for (const c of commits) {
    for (const actor of [c.author, c.committer]) {
      if (actor && actor.id === user.id) return 'actor';
    }
    for (const g of [c.author ? null : c.author_git, c.committer ? null : c.committer_git]) {
      if (g && plausiblyNames(g, user, record)) unresolved = unresolved || 'unresolved-actor';
    }
    for (const co of coAuthors(c.message)) {
      const known = noreplyIdentity(co.email);
      if (known) {
        if (known.id === user.id || (known.id === undefined && lc(known.login) === lc(user.login))) return 'actor';
        continue;
      }
      if (plausiblyNames(co, user, record)) unresolved = unresolved || 'unresolved-coauthor';
    }
  }
  return unresolved;
}

// ── the custody chain (E2 §E3 / §F, founder interim ruling) ──────────────
function evaluateCustody(state, ctx) {
  const reg = readCustodians(state.custodians);
  if (reg.status === 'unreadable') return ie('CUSTODIAN_RECORD_UNREADABLE');
  if (reg.status === 'malformed') return ie('CUSTODIAN_RECORD_MALFORMED');
  if (reg.status === 'ambiguous') return ie('AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD');
  const gateRecord = reg.status === 'ok' ? activeCustodians(reg.value).find((r) => r.custody_mode === 'founder_interim_gate') : null;
  if (gateRecord) return evaluateGate(state.gate, gateRecord, ctx);
  const rv = state.reviews;
  if (!rv || rv.unavailable || !Array.isArray(rv.items) || rv.complete !== true) return ie('REVIEW_API_UNAVAILABLE');

  const records = reg.status === 'absent' ? [] : reg.value.records.filter((r) => r.scope.includes('canonical_class_a'));
  if (records.length === 0) return refusal('CUSTODIAN_RECORD_ABSENT');
  const active = records.filter((r) => r.status === 'active');
  const founderIds = new Set(reg.value.founder_identities.map((f) => f.github_user_id));

  const candidates = latestApprovals(rv.items);
  if (candidates.length === 0) return refusal(active.length ? 'APPROVED_REVIEW_ABSENT' : 'CUSTODIAN_RECORD_ABSENT');

  let best = null;
  for (const review of candidates) {
    const r = evaluateCandidate(review, Object.assign({ state, records, founderIds }, ctx));
    if (r.decision === 'PASS') return r;
    if (!best || r.depth > best.depth) best = r;
  }
  if (best.reason === 'REVIEWER_UNGOVERNED' && active.length === 0) return refusal('CUSTODIAN_RECORD_ABSENT');
  return best;
}

function evaluateCandidate(review, ctx) {
  const u = review.user;
  const fail = (reason, depth) => refusal(reason, { depth, reviewer: { id: u.id, login: u.login } });
  const err = (reason, depth) => ie(reason, { depth, reviewer: { id: u.id, login: u.login } });

  // 1 · a human actor
  if (u.type !== 'User') return fail('REVIEWER_NOT_HUMAN_ACTOR', 1);
  // 2 · a governed record: immutable id first, then login (E2 §D4)
  // order-independent: an active record for this id wins over its revoked or superseded
  // predecessors (two ACTIVE records for one id are rejected as ambiguous)
  const forId = ctx.records.filter((r) => r.github_user_id === u.id);
  let record = forId.find((r) => r.status === 'active') || forId[0];
  if (!record) {
    if (ctx.records.some((r) => lc(r.github_login) === lc(u.login))) return fail('CUSTODIAN_ID_MISMATCH', 2);
    return fail('REVIEWER_UNGOVERNED', 2);
  }
  if (lc(record.github_login) !== lc(u.login)) return fail('CUSTODIAN_LOGIN_MISMATCH', 3);
  // 4 · eligible at evaluation time (E2 §D3)
  if (record.status !== 'active') return fail('CUSTODIAN_NOT_ACTIVE', 4);
  const interim = record.custody_mode === 'founder_interim';
  // 5 · not the Founder — reopened for the founder_interim record only (issuecomment-7451661511)
  if (!interim && ctx.founderIds.has(u.id)) return fail('REVIEWER_IS_FOUNDER', 5);
  // 6 · not the PR author
  if (ctx.prAuthor && ctx.prAuthor.id === u.id) return fail('REVIEWER_IS_PR_AUTHOR', 6);
  // 7 · not an author / committer / co-author in merge-base..head
  const part = participation(u, record, ctx.commits);
  if (part === 'actor') return fail('REVIEWER_IS_COMMIT_ACTOR', 7);
  if (part === 'unresolved-coauthor') return err('COAUTHOR_IDENTITY_UNRESOLVED', 7);
  if (part === 'unresolved-actor') return err('COMMIT_ACTOR_IDENTITY_UNRESOLVED', 7);
  // 8 · exact current head (E2 §F1): commit identity, never tree equivalence
  if (review.commit_id !== ctx.head) return fail('REVIEW_STALE_HEAD', 8);

  const reviewer = { id: u.id, login: u.login, record_id: record.record_id };
  if (interim) {
    return pass('FOUNDER_INTERIM_CUSTODY_SATISFIED', { custody_mode: 'founder_interim', custody_label: record.admission_label, reviewer, review_id: review.id, diagnostics: ['FOUNDER_INTERIM_CUSTODY'] });
  }
  return pass('CLASS_A_CUSTODY_SATISFIED', { custody_mode: 'independent', reviewer, review_id: review.id });
}

// ── founder interim gate (environment approval on the canonical-admit run) ──
// No PR review is consulted. Outside canonical-admit the chain is never satisfied: the check
// phase reports CLASS_A_AWAITING_ADMISSION. Inside it, the evidence is the run approvals API
// for the EXECUTING run: the canonical-admission environment approved, every approval by the
// recorded founder id (id, never login), the run is this canonical-admit dispatch on the
// canonical branch for this PR, and its run-name binds the head the founder approved.
function evaluateGate(g, record, ctx) {
  const mode = { custody_mode: 'founder_interim_gate', custody_label: record.admission_label };
  if (ctx.phase !== 'admit') return refusal('CLASS_A_AWAITING_ADMISSION', Object.assign({ gate_required: true }, mode));
  if (!g || g.unavailable || !Number.isInteger(g.current_run_id)) return ie('GATE_EVIDENCE_UNAVAILABLE', mode);
  const run = g.run;
  const ap = g.approvals;
  if (!run || run.unavailable || !ap || ap.unavailable || !Array.isArray(ap.items)) return ie('GATE_EVIDENCE_UNAVAILABLE', mode);

  const forGate = ap.items.filter((a) => a && Array.isArray(a.environments) && a.environments.some((e) => e && e.name === GATE_ENVIRONMENT));
  if (forGate.some((a) => a.state !== 'approved')) return refusal('GATE_APPROVAL_ABSENT', mode);
  if (forGate.length === 0) return refusal('GATE_APPROVAL_ABSENT', mode);
  if (!forGate.every((a) => a.user && a.user.id === record.github_user_id)) return refusal('GATE_APPROVER_MISMATCH', mode);

  if (run.id !== g.current_run_id) return refusal('GATE_APPROVAL_NOT_FOR_THIS_RUN', mode);
  if (String(run.path || '').split('@')[0] !== ADMIT_WORKFLOW_PATH) return refusal('GATE_APPROVAL_NOT_FOR_THIS_RUN', mode);
  if (run.event !== 'workflow_dispatch') return refusal('GATE_APPROVAL_NOT_FOR_THIS_RUN', mode);
  if (run.head_branch !== 'clean-main-no-secrets') return refusal('GATE_APPROVAL_NOT_FOR_THIS_RUN', mode);
  const t = ADMIT_RUN_TITLE.exec(String(run.display_title || ''));
  if (!t || Number(t[1]) !== ctx.prNumber) return refusal('GATE_APPROVAL_NOT_FOR_THIS_RUN', mode);
  if (t[2] !== ctx.head) return refusal('GATE_HEAD_MOVED', mode);

  const approver = { id: record.github_user_id, login: record.github_login, record_id: record.record_id };
  return pass('FOUNDER_INTERIM_GATE_SATISFIED', Object.assign({ approver, admit_run_id: run.id, diagnostics: ['FOUNDER_INTERIM_CUSTODY'] }, mode));
}

// ── fingerprints (E2 §C6, E3R1 C2) ───────────────────────────────────────
function sha256(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function safe(fn, fallback) {
  try {
    return fn();
  } catch (e) {
    return fallback;
  }
}

// external_id for a check run: (PR number, base SHA, head SHA, contract blob, custodian blob).
function checkExternalId(state) {
  const pr = state.pr || {};
  return sha256([pr.number, pr.base_sha, pr.head_sha, state.contract && state.contract.blob_sha, state.custodians && (state.custodians.blob_sha || (state.custodians.absent ? 'absent' : 'unavailable'))]);
}

// The admission fingerprint: everything the judgment depends on. canonical-admit re-fetches
// and refuses to merge if this moved between evaluation and the merge call (E3R1 B).
function admissionFingerprint(state) {
  const pr = state.pr || {};
  const contract = safe(() => readContract(state.contract), null);
  const declaration = contract ? safe(() => parseBodyDeclaration(pr.body || '', contract), 'unparsed') : 'no-contract';
  const trailers = contract && state.commits && Array.isArray(state.commits.items) ? safe(() => parseTrailers(state.commits.items, contract), 'unparsed') : 'none';
  const paths = state.files && Array.isArray(state.files.items) ? state.files.items.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean)).sort() : 'unavailable';
  const reviews = state.reviews && Array.isArray(state.reviews.items)
    ? state.reviews.items.map((r) => [r.id, r.user ? r.user.id : null, r.state, r.commit_id]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    : 'unavailable';
  return sha256({
    v: 2,
    pr: pr.number,
    base_sha: pr.base_sha,
    head_sha: pr.head_sha,
    contract_blob: state.contract && state.contract.blob_sha,
    custodians_blob: state.custodians && (state.custodians.blob_sha || (state.custodians.absent ? 'absent' : 'unavailable')),
    codeowners_blob: state.codeowners && (state.codeowners.blob_sha || (state.codeowners.absent ? 'absent' : 'unavailable')),
    custodians_head_blob: state.custodians_head ? state.custodians_head.blob_sha || (state.custodians_head.absent ? 'absent' : 'unavailable') : 'not-read',
    declaration,
    trailers,
    paths,
    reviews,
    commits: state.commits && Array.isArray(state.commits.items) ? state.commits.items.map((c) => c.sha) : 'unavailable',
    gate: gateFingerprint(state.gate),
  });
}

function gateFingerprint(g) {
  if (!g) return 'not-read';
  if (g.unavailable) return 'unavailable';
  const run = g.run && !g.run.unavailable ? [g.run.id, g.run.path, g.run.event, g.run.head_branch, g.run.display_title] : 'unavailable';
  const ap = g.approvals && Array.isArray(g.approvals.items)
    ? g.approvals.items.map((a) => [a.state, a.user ? a.user.id : null, (a.environments || []).map((e) => e && e.name).sort()]).map((x) => JSON.stringify(x)).sort()
    : 'unavailable';
  return [g.current_run_id, run, ap];
}

// ── post-admission verifier (E3R1 B; E1 invariant 8) ─────────────────────
// Reconstruct review state as of the merge: reviews submitted after it do not count; a review
// dismissed after it counts in its original state.
function reviewsAsOf(items, dismissals, at) {
  const t = Date.parse(at);
  const byReview = new Map((dismissals || []).map((d) => [d.review_id, d]));
  return items
    .filter((r) => r && Date.parse(r.submitted_at) <= t)
    .map((r) => {
      if (r.state !== 'DISMISSED') return r;
      const d = byReview.get(r.id);
      if (d && Date.parse(d.dismissed_at) > t && typeof d.original_state === 'string') return Object.assign({}, r, { state: d.original_state.toUpperCase() });
      return r;
    });
}

function possiblyClassA(state, contract) {
  const paths = state.files && Array.isArray(state.files.items) ? state.files.items.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean)) : null;
  if (!paths || state.files.complete !== true) return true;
  if (K.floorOf(paths, contract).floor_class === 'class-a') return true;
  const commits = state.commits && Array.isArray(state.commits.items) ? state.commits.items : null;
  if (!commits || state.commits.complete !== true) return true;
  const t = parseTrailers(commits, contract);
  if (t.status !== 'ok' || t.classes.includes('class-a')) return true;
  const d = parseBodyDeclaration((state.pr && state.pr.body) || '', contract);
  return d.status === 'ok' && d.cls === 'class-a';
}

// The custody App's bot identity is read from the BASE contract (custody_app), compared by
// immutable id (review of #2574, item 6).
function verifyAdmission(evidence) {
  const exception = (reasons, extra = {}) => Object.assign({ status: 'EXCEPTION', reasons }, extra);
  try {
    if (!evidence || evidence.unavailable) return exception(['VERIFIER_EVIDENCE_UNAVAILABLE']);
    if (evidence.kind === 'direct') {
      const contract = readContract(evidence.contract);
      if (!contract || !Array.isArray(evidence.paths)) return exception(['VERIFIER_EVIDENCE_UNAVAILABLE']);
      return K.floorOf(evidence.paths, contract).floor_class === 'class-a' ? exception(['CLASS_A_WITHOUT_PR']) : { status: 'NOT_CLASS_A', reasons: [] };
    }
    if (evidence.kind !== 'pr' || !evidence.state || !evidence.merged_at) return exception(['VERIFIER_EVIDENCE_UNAVAILABLE']);
    const contract = readContract(evidence.state.contract);
    if (!contract) return exception(['VERIFIER_EVIDENCE_UNAVAILABLE']);
    if (!possiblyClassA(evidence.state, contract)) return { status: 'NOT_CLASS_A', reasons: [] };

    const rv = evidence.state.reviews;
    const asOf = Object.assign({}, evidence.state, {
      open_canonical_prs_with_head: 1,
      reviews: rv && Array.isArray(rv.items) ? { complete: rv.complete, items: reviewsAsOf(rv.items, evidence.dismissals, evidence.merged_at) } : rv,
    });
    const r = decide(asOf, { phase: 'admit' });
    if (r.decision === 'PASS' && r.reason === 'NON_CLASS_A') return { status: 'NOT_CLASS_A', reasons: [], result: r };

    const reasons = [];
    const app = contract.custody_app || {};
    if (!Number.isInteger(app.bot_user_id)) reasons.push('CUSTODY_APP_UNCONFIGURED');
    else if (!evidence.merged_by || evidence.merged_by.id !== app.bot_user_id) reasons.push('NOT_ADMITTED_BY_CANONICAL_ADMIT');
    if (r.decision !== 'PASS') reasons.push('CHAIN_NOT_SATISFIED_AT_MERGE');
    if (reasons.length) return exception(reasons, { result: r });
    return { status: 'ADMITTED', reasons: [], result: r, custody_mode: r.custody_mode, custody_label: r.custody_label || null };
  } catch (e) {
    return exception(['VERIFIER_EVIDENCE_UNAVAILABLE'], { detail: String(e && e.message) });
  }
}

module.exports = {
  REASONS,
  FOUNDER_INTERIM_LABEL,
  GATE_ENVIRONMENT,
  ADMIT_RUN_TITLE,
  decide,
  conclusionFor,
  checkExternalId,
  admissionFingerprint,
  reviewsAsOf,
  verifyAdmission,
  bootstrapReadiness,
  // exposed for adapters and diagnostics; the decision is decide() alone
  parseBodyDeclaration,
  parseTrailers,
  readCustodians,
  finalizeForTest: finalize,
};
