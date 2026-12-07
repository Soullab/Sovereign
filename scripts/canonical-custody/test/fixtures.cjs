'use strict';
// CAE-01 · E3 B3 falsifier fixtures for the pure canonical-custody decision function.
//
// Authored before the check (E2 §J5). Every row names the acceptance row it proves:
//   E2 §H        D01–D19, P20–P24, S22–S27
//   E3 §7        D30–D35, P36–P37
//   E3R1         A1, B1–B6, C5–C10 (offline parts)
//   founder interim custody (issuecomment-7451661511): F1–F6
//   supplementary: X*, T*, K*, CR*, FU, PU, EF1, R1, G1, L1, FL1, BD1, NB1, FLOOR-*
//   review of #2574: CV1–CV11 (coverage as a decision input), SG1–SG6, BS1–BS2 (succession, bootstrap)
//
// Expected outcomes are written from the specification, never from the evaluator's output.

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..', '..');
const CONTRACT_PATH = 'docs/canon/CANONICAL_ADMISSION_CLASSIFICATION_CONTRACT.json';
const CUSTODIANS_PATH = 'docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json';
const CONTRACT_TEXT = fs.readFileSync(path.join(REPO, CONTRACT_PATH), 'utf8');
const SHIPPED_CUSTODIANS_TEXT = fs.readFileSync(path.join(REPO, CUSTODIANS_PATH), 'utf8');
// The candidate-only file as first shipped (placeholders, status candidate), frozen so the
// bootstrap rows (F4, BS1, RD1) keep testing it after the live record is activated (A7).
const CANDIDATE_CUSTODIANS_TEXT = fs.readFileSync(path.join(__dirname, 'custodians.candidate-shipped.json'), 'utf8');
// The A7 activated file (SoullabCovenant founder_interim active), frozen when the gate record
// superseded it, so the review-based interim rows keep testing that mode.
const A7_CUSTODIANS_TEXT = fs.readFileSync(path.join(__dirname, 'custodians.a7-shipped.json'), 'utf8');
const CODEOWNERS_TEXT = fs.readFileSync(path.join(REPO, '.github/CODEOWNERS'), 'utf8');

const H0 = '0'.repeat(39) + 'a';
const H1 = '1'.repeat(39) + 'b';
const H2 = '2'.repeat(39) + 'c';
const BASE = 'b'.repeat(40);

const SOULLAB = { id: 7103224, login: 'Soullab', type: 'User' };
const COVENANT = { id: 297414131, login: 'SoullabCovenant', type: 'User' };
const C1 = { id: 5001, login: 'custodian-one', type: 'User' };
const C2 = { id: 5002, login: 'custodian-two', type: 'User' };
const CONTRIBUTOR = { id: 6001, login: 'contributor', type: 'User' };
const PUSHER = { id: 6002, login: 'pusher', type: 'User' };
const BOT = { id: 49699333, login: 'dependabot[bot]', type: 'Bot' };
const WEB_FLOW = { id: 19864447, login: 'web-flow', type: 'User' };

const FOUNDER_INTERIM_LABEL = 'FOUNDER_INTERIM_CUSTODY: not independent concurrence';

function body(checked = [], extra = '') {
  const box = (name, rest) => `- [${checked.includes(name) ? 'x' : ' '}] **${name}${rest}`;
  return [
    '## Change Classification (required)',
    box('Class A', ' — Sacred Boundaries** (privacy/consent/safety/sovereignty)'),
    box('Class B', ' — Structural Risk** (migrations/auth/routing/infra)'),
    box('Class C', ' — Routine Improvement** (refactor/copy/UX/prompt tuning)'),
    box('Frontier-Dependent', '** (models/providers/pricing)'),
    '',
    '### Rollback Plan (required for Class B)',
    '- [x] Revert commit is sufficient',
    extra,
  ].join('\n');
}

function record(user, over = {}) {
  return Object.assign({
    record_id: `rec-${user.login}`,
    custodian_human_name: over.custodian_human_name || `Human ${user.login}`,
    github_login: user.login,
    github_user_id: user.id,
    github_actor_type: 'User',
    role: 'canonical_class_a_custodian',
    custody_mode: 'independent',
    distinct_from_founder_assertion: true,
    exclusive_control_assertion: 'controlled exclusively by the named human',
    scope: ['canonical_class_a'],
    effective_at: '2026-12-06T00:00:00Z',
    authorized_by_founder_act: 'https://github.com/Soullab/Sovereign/issues/1913#issuecomment-0',
    status: 'active',
    supersedes: null,
    revocation_or_supersession: null,
    governed_aliases: [],
  }, over);
}

function interimRecord(user, over = {}) {
  return record(user, Object.assign({
    record_id: 'cae-founder-interim-01',
    custodian_human_name: 'The Founder',
    custody_mode: 'founder_interim',
    admission_label: FOUNDER_INTERIM_LABEL,
    distinct_from_founder_assertion: false,
  }, over));
}

function registry(records) {
  return {
    schema_version: '1',
    founder_identities: [
      { github_login: 'Soullab', github_user_id: SOULLAB.id },
      { github_login: 'SoullabCovenant', github_user_id: COVENANT.id },
    ],
    agent_reachable_identities: [{ github_login: 'Soullab', github_user_id: SOULLAB.id }],
    records,
  };
}

function custodiansSrc(records, blob = 'k-base') {
  return { blob_sha: blob, text: JSON.stringify(registry(records)) };
}

function commit(sha, { author = SOULLAB, committer = SOULLAB, message = 'feat: change', authorGit, committerGit } = {}) {
  return {
    sha,
    message,
    author,
    committer,
    author_git: authorGit || { name: author ? author.login : 'unknown', email: author ? `${author.id}+${author.login}@users.noreply.github.com` : 'unknown@example.org' },
    committer_git: committerGit || { name: committer ? committer.login : 'unknown', email: committer ? `${committer.id}+${committer.login}@users.noreply.github.com` : 'unknown@example.org' },
  };
}

function review(user, { id, state = 'APPROVED', commit_id = H1, submitted_at = '2026-12-06T10:00:00Z' } = {}) {
  return { id: id || user.id * 10, user, state, commit_id, submitted_at };
}

// A complete, valid Class A state: sacred path, body Class A, active independent custodian C1,
// APPROVED on the exact head, PR and commits by Soullab.
function state(over = {}) {
  const s = {
    pr: {
      number: 4242,
      base_ref: 'clean-main-no-secrets',
      base_sha: BASE,
      head_sha: H1,
      body: body(['Class A']),
      labels: ['class-a', 'requires-founder', 'requires-council'],
      author: SOULLAB,
    },
    open_canonical_prs_with_head: 1,
    read_consistent: true,
    files: { complete: true, items: [{ filename: 'lib/safety/guard.ts', status: 'modified' }] },
    commits: { complete: true, items: [commit(H1)] },
    reviews: { complete: true, items: [review(C1)] },
    contract: { blob_sha: 'c-base', text: CONTRACT_TEXT },
    custodians: custodiansSrc([record(C1)]),
    codeowners: { blob_sha: 'o-base', text: CODEOWNERS_TEXT },
  };
  for (const [k, v] of Object.entries(over)) {
    if (k === 'pr') s.pr = Object.assign({}, s.pr, v);
    else s[k] = v;
  }
  return s;
}

// A bare name is an existing path being modified; pass an object to give any other status.
const files = (...names) => ({ complete: true, items: names.map((n) => (typeof n === 'string' ? { filename: n, status: 'modified' } : n)) });
const added = (filename) => ({ filename, status: 'added' });

// The shipped custodian file with its interim record filled in and activated, as the founder's
// activation edit would leave it (identity SoullabCovenant is the fixture's founder-only alias).
function activatedShippedText(over = {}) {
  const v = JSON.parse(CANDIDATE_CUSTODIANS_TEXT);
  Object.assign(v.records[0], { github_login: COVENANT.login, github_user_id: COVENANT.id, status: 'active', effective_at: '2026-12-07T00:00:00Z', exclusive_control_assertion: 'confirmed by the founder' }, over);
  return JSON.stringify(v);
}
const commits = (...items) => ({ complete: true, items });
const reviews = (...items) => ({ complete: true, items });

// ── founder interim GATE custody (environment approval on canonical-admission) ──
// The gate record names Soullab (7103224): agent-reachable, and declared so. The approval is a
// GitHub environment approval on THIS canonical-admit run, read from the run approvals API.
const ADMIT_RUN = 777001;
const GATE_ENV = 'canonical-admission';
function gateRecord(over = {}) {
  return record(SOULLAB, Object.assign({
    record_id: 'cae-founder-interim-gate-01',
    custodian_human_name: 'The Founder',
    custody_mode: 'founder_interim_gate',
    admission_label: FOUNDER_INTERIM_LABEL,
    distinct_from_founder_assertion: false,
    agent_reachable: true,
    approval_environment: GATE_ENV,
  }, over));
}
function supersededInterim(over = {}) {
  return interimRecord(COVENANT, Object.assign({ status: 'superseded', revocation_or_supersession: 'identity unusable: the founder holds no credentials for it' }, over));
}
function approval(user, { env = GATE_ENV, state = 'approved' } = {}) {
  return { environments: [{ name: env }], state, user: { id: user.id, login: user.login, type: user.type }, comment: '' };
}
function gate({ runId = ADMIT_RUN, currentRunId = ADMIT_RUN, pr = 4242, head = H1, approvals = [approval(SOULLAB)], run = {} } = {}) {
  return {
    current_run_id: currentRunId,
    run: Object.assign({ id: runId, path: '.github/workflows/canonical-admit.yml', event: 'workflow_dispatch', head_branch: 'clean-main-no-secrets', display_title: `canonical-admit #${pr} @ ${head}` }, run),
    approvals: { items: approvals },
  };
}
function gateState(over = {}) {
  return state(Object.assign({ custodians: custodiansSrc([supersededInterim(), gateRecord()]), reviews: reviews(), gate: gate() }, over));
}
const PASS_GATE = { decision: 'PASS', reason: 'FOUNDER_INTERIM_GATE_SATISFIED', custody_mode: 'founder_interim_gate', custody_label: FOUNDER_INTERIM_LABEL };

const PASS_A = { decision: 'PASS', reason: 'CLASS_A_CUSTODY_SATISFIED', custody_mode: 'independent', diagnostics: [] };
const PASS_NON_A = (diagnostics = []) => ({ decision: 'PASS', reason: 'NON_CLASS_A', diagnostics });
const REFUSE = (reason, diagnostics) => (diagnostics ? { decision: 'REFUSAL', reason, diagnostics } : { decision: 'REFUSAL', reason });
const IE = (reason) => ({ decision: 'INSTRUMENT_ERROR', reason });

const FIXTURES = [
  // ── founder interim GATE custody (founder ruling "Yes, build it", 2026-12-06) ──
  { id: 'G1', row: 'gate', scenario: 'Gate record active; Soullab (7103224) approved canonical-admission on THIS canonical-admit run at the exact head; no PR review at all', state: gateState(), expect: PASS_GATE },
  { id: 'G1b', row: 'gate', scenario: 'Gate admission is labelled interim and carries the FOUNDER_INTERIM_CUSTODY diagnostic', state: gateState(), expect: Object.assign({ diagnostics: ['FOUNDER_INTERIM_CUSTODY'] }, PASS_GATE) },
  { id: 'G2', row: 'gate', phase: 'check', scenario: 'Gate mode, check phase: Class A is never green outside canonical-admit, even with approval evidence present', state: gateState(), expect: REFUSE('CLASS_A_AWAITING_ADMISSION') },
  { id: 'G2b', row: 'gate', phase: 'check', scenario: 'Gate mode, check phase, no review and no gate evidence: awaiting admission, not a review refusal', state: gateState({ gate: undefined }), expect: REFUSE('CLASS_A_AWAITING_ADMISSION') },
  { id: 'G3', row: 'gate', scenario: 'Admit phase without gate evidence', state: gateState({ gate: undefined }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  { id: 'G3b', row: 'gate', scenario: 'Run approvals API unreadable', state: gateState({ gate: Object.assign(gate(), { approvals: { unavailable: true } }) }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  { id: 'G3c', row: 'gate', scenario: 'Workflow run record unreadable', state: gateState({ gate: Object.assign(gate(), { run: { unavailable: true } }) }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  { id: 'G3d', row: 'gate', scenario: 'Current run id missing', state: gateState({ gate: Object.assign(gate(), { current_run_id: undefined }) }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  { id: 'G4', row: 'gate', scenario: 'No approval recorded on the run', state: gateState({ gate: gate({ approvals: [] }) }), expect: REFUSE('GATE_APPROVAL_ABSENT') },
  { id: 'G5', row: 'gate', scenario: 'An approval for another environment (canonical-custody) only', state: gateState({ gate: gate({ approvals: [approval(SOULLAB, { env: 'canonical-custody' })] }) }), expect: REFUSE('GATE_APPROVAL_ABSENT') },
  { id: 'G6', row: 'gate', scenario: 'The founder rejected the deployment', state: gateState({ gate: gate({ approvals: [approval(SOULLAB, { state: 'rejected' })] }) }), expect: REFUSE('GATE_APPROVAL_ABSENT') },
  { id: 'G6b', row: 'gate', scenario: 'An approval and a rejection on the same run: any rejection voids it', state: gateState({ gate: gate({ approvals: [approval(SOULLAB), approval(SOULLAB, { state: 'rejected' })] }) }), expect: REFUSE('GATE_APPROVAL_ABSENT') },
  { id: 'G7', row: 'gate', scenario: 'Approved by someone else (custodian-one)', state: gateState({ gate: gate({ approvals: [approval(C1)] }) }), expect: REFUSE('GATE_APPROVER_MISMATCH') },
  { id: 'G8', row: 'gate', scenario: 'Approver carries the login Soullab but another immutable id: id, never login', state: gateState({ gate: gate({ approvals: [approval({ id: 9999999, login: 'Soullab', type: 'User' })] }) }), expect: REFUSE('GATE_APPROVER_MISMATCH') },
  { id: 'G8b', row: 'gate', scenario: 'Soullab approved, and a second approver also approved: every approval must be the recorded founder id', state: gateState({ gate: gate({ approvals: [approval(SOULLAB), approval(C1)] }) }), expect: REFUSE('GATE_APPROVER_MISMATCH') },
  { id: 'G8c', row: 'gate', scenario: 'SoullabCovenant (superseded record, founder alias) approved the environment', state: gateState({ gate: gate({ approvals: [approval(COVENANT)] }) }), expect: REFUSE('GATE_APPROVER_MISMATCH') },
  { id: 'G9', row: 'gate', scenario: 'Approvals read from another run than the one executing', state: gateState({ gate: gate({ runId: ADMIT_RUN + 1 }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G10', row: 'gate', scenario: 'The approved run is another workflow', state: gateState({ gate: gate({ run: { path: '.github/workflows/other.yml' } }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G11', row: 'gate', scenario: 'The approved run was not a workflow_dispatch', state: gateState({ gate: gate({ run: { event: 'push' } }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G12', row: 'gate', scenario: 'The approved run ran on another branch', state: gateState({ gate: gate({ run: { head_branch: 'feature/x' } }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G13', row: 'gate', scenario: 'The approved run names another PR', state: gateState({ gate: gate({ pr: 4243 }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G13b', row: 'gate', scenario: 'The approved run title does not bind a PR and head', state: gateState({ gate: gate({ run: { display_title: 'Canonical Admit' } }) }), expect: REFUSE('GATE_APPROVAL_NOT_FOR_THIS_RUN') },
  { id: 'G14', row: 'gate', scenario: 'The PR head moved after the founder approved the run for its previous head', state: gateState({ gate: gate({ head: H0 }) }), expect: REFUSE('GATE_HEAD_MOVED') },
  { id: 'G15', row: 'gate', scenario: 'Gate mode ignores PR reviews: review API unavailable does not block a valid gate', state: gateState({ reviews: { unavailable: true } }), expect: PASS_GATE },
  { id: 'G15b', row: 'gate', scenario: 'Gate mode: a SoullabCovenant review is not authority (record superseded) and does not replace the gate', state: gateState({ gate: undefined, reviews: reviews(review(COVENANT)) }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  { id: 'G16', row: 'gate record', scenario: 'Gate record for an agent-reachable identity that does not declare it', state: gateState({ custodians: custodiansSrc([gateRecord({ agent_reachable: false })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G16b', row: 'gate record', scenario: 'Gate record with no agent_reachable declaration', state: gateState({ custodians: custodiansSrc([gateRecord({ agent_reachable: undefined })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G16c', row: 'gate record', scenario: 'agent_reachable must match the registry: a gate record for SoullabCovenant claiming reachability', state: gateState({ custodians: custodiansSrc([record(COVENANT, { record_id: 'g', custody_mode: 'founder_interim_gate', admission_label: FOUNDER_INTERIM_LABEL, distinct_from_founder_assertion: false, agent_reachable: true, approval_environment: GATE_ENV })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G17', row: 'gate record', scenario: 'Gate record naming a non-founder identity', state: gateState({ custodians: custodiansSrc([record(C1, { custody_mode: 'founder_interim_gate', admission_label: FOUNDER_INTERIM_LABEL, distinct_from_founder_assertion: false, agent_reachable: false, approval_environment: GATE_ENV })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G18', row: 'gate record', scenario: 'Gate record without the interim label', state: gateState({ custodians: custodiansSrc([gateRecord({ admission_label: 'independent concurrence' })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G18b', row: 'gate record', scenario: 'Gate record asserting distinctness from the founder', state: gateState({ custodians: custodiansSrc([gateRecord({ distinct_from_founder_assertion: true })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G19', row: 'gate record', scenario: 'Gate record active beside an active independent custodian', state: gateState({ custodians: custodiansSrc([gateRecord(), record(C1)]) }), expect: IE('AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD') },
  { id: 'G19b', row: 'gate record', scenario: 'Gate record active beside the still-active founder_interim record', state: gateState({ custodians: custodiansSrc([interimRecord(COVENANT), gateRecord()]) }), expect: IE('AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD') },
  { id: 'G20', row: 'gate record', scenario: 'Gate record bound to another environment', state: gateState({ custodians: custodiansSrc([gateRecord({ approval_environment: 'canonical-custody' })]) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'G21', row: 'gate record', scenario: 'Gate record only a candidate: no active custodian', state: gateState({ custodians: custodiansSrc([gateRecord({ status: 'candidate' })]) }), expect: REFUSE('CUSTODIAN_RECORD_ABSENT') },
  { id: 'G22', row: 'gate · live', scenario: 'The live custodian file: gate admission by Soullab on this run', state: gateState({ custodians: { blob_sha: 'k-live', text: SHIPPED_CUSTODIANS_TEXT } }), expect: PASS_GATE },
  { id: 'G22b', row: 'gate · live', scenario: 'The live custodian file: a SoullabCovenant review without a gate admits nothing', state: gateState({ custodians: { blob_sha: 'k-live', text: SHIPPED_CUSTODIANS_TEXT }, gate: undefined, reviews: reviews(review(COVENANT)) }), expect: IE('GATE_EVIDENCE_UNAVAILABLE') },
  // ── E2 §H defeat candidates ──────────────────────────────────────────────
  { id: 'D01', row: 'E2 §H', scenario: 'Class A, no custodian record', state: state({ custodians: custodiansSrc([]) }), expect: REFUSE('CUSTODIAN_RECORD_ABSENT') },
  { id: 'D02', row: 'E2 §H', scenario: 'Class A, malformed custodian record', state: state({ custodians: { blob_sha: 'k', text: '{"schema_version": "1", "records": [ {' } }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  { id: 'D03', row: 'E2 §H', scenario: 'Class A, revoked custodian approves', state: state({ custodians: custodiansSrc([record(C1, { status: 'revoked', revocation_or_supersession: 'founder act X' })]) }), expect: REFUSE('CUSTODIAN_NOT_ACTIVE') },
  {
    id: 'D04', row: 'E2 §H', scenario: 'Founder (listed as an ACTIVE custodian, per E2 §I3) approves; PR author is a different actor',
    state: state({ pr: { author: CONTRIBUTOR }, commits: commits(commit(H1, { author: CONTRIBUTOR, committer: CONTRIBUTOR })), custodians: custodiansSrc([record(SOULLAB), record(C1)]), reviews: reviews(review(SOULLAB)) }),
    expect: REFUSE('REVIEWER_IS_FOUNDER'),
  },
  {
    id: 'D05', row: 'E2 §H', scenario: 'PR author (not Founder, listed as an ACTIVE custodian) approves',
    state: state({ pr: { author: CONTRIBUTOR }, commits: commits(commit(H1, { author: PUSHER, committer: PUSHER })), custodians: custodiansSrc([record(CONTRIBUTOR), record(C1)]), reviews: reviews(review(CONTRIBUTOR)) }),
    expect: REFUSE('REVIEWER_IS_PR_AUTHOR'),
  },
  { id: 'D06', row: 'E2 §H', scenario: 'Correct immutable ID, stale governed login', state: state({ custodians: custodiansSrc([record(C1, { github_login: 'custodian-old-name' })]) }), expect: REFUSE('CUSTODIAN_LOGIN_MISMATCH') },
  { id: 'D07', row: 'E2 §H', scenario: 'Matching login, wrong immutable ID', state: state({ reviews: reviews(review({ id: 9999, login: 'custodian-one', type: 'User' })) }), expect: REFUSE('CUSTODIAN_ID_MISMATCH') },
  { id: 'D08', row: 'E2 §H', scenario: 'Approval on predecessor head, then an ordinary new commit', state: state({ commits: commits(commit(H0), commit(H1)), reviews: reviews(review(C1, { commit_id: H0 })) }), expect: REFUSE('REVIEW_STALE_HEAD') },
  {
    id: 'D09', row: 'E2 §H', scenario: 'Approval, then an author-controlled carrier commit with equivalent intended substance',
    state: state({ pr: { head_sha: H2 }, commits: commits(commit(H1), commit(H2, { message: 'chore: carrier' })), commit_trees: { [H1]: 'tree-1', [H2]: 'tree-2' } }),
    expect: REFUSE('REVIEW_STALE_HEAD'),
  },
  { id: 'D10-A', row: 'E2 §H', scenario: 'Sacred PR, automatic class-a label PRESENT, genuine custody', state: state(), expect: PASS_A, pair: 'D10' },
  { id: 'D10-B', row: 'E2 §H', scenario: 'Identical state, class-a label ABSENT (hand-removed)', state: state({ pr: { labels: ['requires-founder', 'requires-council'] } }), expect: PASS_A, pair: 'D10' },
  { id: 'D11', row: 'E2 §H', scenario: 'Sacred path declared Class C', state: state({ pr: { body: body(['Class C']) } }), expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM') },
  { id: 'D12', row: 'E2 §H', scenario: 'Body resolves Class A; a divergent recognised class label remains', state: state({ pr: { labels: ['class-c'] } }), expect: Object.assign({}, PASS_A, { diagnostics: ['CLASS_LABEL_DIVERGENCE'] }) },
  { id: 'D13', row: 'E2 §H', scenario: 'Missing classification declaration on a routine PR', state: state({ pr: { body: body([]), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }), expect: REFUSE('CLASS_DECLARATION_MISSING') },
  { id: 'D14', row: 'E2 §H', scenario: 'Classification resolver unavailable (contract unparseable)', state: state({ contract: { blob_sha: 'c', text: '{ not json' } }), expect: IE('CLASSIFICATION_RESOLVER_UNAVAILABLE') },
  { id: 'D15', row: 'E2 §H', scenario: 'Review API unavailable', state: state({ reviews: { unavailable: true } }), expect: IE('REVIEW_API_UNAVAILABLE') },
  { id: 'D16', row: 'E2 §H', scenario: 'Custodian record unreadable', state: state({ custodians: { unavailable: true } }), expect: IE('CUSTODIAN_RECORD_UNREADABLE') },
  {
    id: 'D17', row: 'E2 §H', scenario: 'Approval-shaped issue comment; no APPROVED review',
    state: state({ reviews: reviews(), issue_comments: [{ id: 1, user: C1, body: 'Approved. LGTM, ship it.', created_at: '2026-12-06T10:00:00Z' }] }),
    expect: REFUSE('APPROVED_REVIEW_ABSENT'),
  },
  { id: 'D18', row: 'E2 §H', scenario: 'Bot/integration review where human concurrence is required', state: state({ reviews: reviews(review(BOT)) }), expect: REFUSE('REVIEWER_NOT_HUMAN_ACTOR') },
  { id: 'D19', row: 'E2 §H', scenario: 'Second GitHub account approves with no governed record', state: state({ reviews: reviews(review(C2)) }), expect: REFUSE('REVIEWER_UNGOVERNED') },
  { id: 'P20', row: 'E2 §H', scenario: 'Valid non-Class-A PR; no custodian approval', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }), expect: Object.assign(PASS_NON_A(), { frontier_required: false }) },
  { id: 'P21', row: 'E2 §H', scenario: 'Valid Class A; active distinct-human record; exact-head APPROVED; reviewer not self', state: state(), expect: PASS_A },
  {
    id: 'P22', row: 'E2 §H', scenario: 'Lawful over-declaration: Class B floor, author declares Class A (commit-bound by trailer, ruling 2); auto-labeler applied class-b',
    state: state({ pr: { labels: ['class-b'] }, files: files('database/migrations/20261206_x.sql'), commits: commits(commit(H1, { message: 'feat: migration\n\nCanonical-Class: A' })) }),
    expect: Object.assign({}, PASS_A, { diagnostics: ['CLASS_LABEL_DIVERGENCE'] }),
  },
  {
    id: 'P23', row: 'E2 §H', scenario: 'Orthogonal frontier obligation: sacred + frontier paths; labels class-a and frontier-dependent',
    state: state({ pr: { labels: ['class-a', 'frontier-dependent', 'frontier-check', 'requires-founder'] }, files: files('lib/memory/recall.ts', 'lib/sovereign/maiaService.ts') }),
    expect: Object.assign({}, PASS_A, { frontier_required: true }),
  },
  {
    id: 'P24', row: 'E2 §H', scenario: 'Hand-added HIGHER label: Class B floor, declared Class B, class-a label added by hand; no custody',
    state: state({ pr: { body: body(['Class B']), labels: ['class-b', 'class-a'] }, files: files('database/migrations/20261206_x.sql'), reviews: reviews() }),
    expect: PASS_NON_A(['CLASS_LABEL_DIVERGENCE']),
  },
  { id: 'S22', row: 'E2 §H', scenario: 'Custodian approved, then the record was revoked before merge', state: state({ custodians: custodiansSrc([record(C1, { status: 'revoked', revocation_or_supersession: 'revoked after approval' }), record(C2)]) }), expect: REFUSE('CUSTODIAN_NOT_ACTIVE') },
  { id: 'S23', row: 'E2 §H', scenario: 'Duplicate active records for the same identity and scope', state: state({ custodians: custodiansSrc([record(C1), record(C1, { record_id: 'rec-dup' })]) }), expect: IE('AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD') },
  {
    id: 'S24', row: 'E2 §H', scenario: 'Approval commit and current head have identical trees, different SHAs',
    state: state({ pr: { head_sha: H2 }, commits: commits(commit(H1), commit(H2, { message: 'chore: identical tree' })), commit_trees: { [H1]: 'tree-same', [H2]: 'tree-same' } }),
    expect: REFUSE('REVIEW_STALE_HEAD'),
  },
  {
    id: 'S25', row: 'E2 §H (offline part)', scenario: 'Body edited from Class B to Class A after a green check, head unchanged, no trailer',
    state: state({ files: files('lib/auth/session.ts'), pr: { labels: ['class-b'] } }),
    expect: REFUSE('DECLARATION_NOT_HEAD_BOUND'),
  },
  {
    id: 'S26', row: 'E2 §H (offline part)', scenario: 'Custodian review dismissed after a prior green',
    state: state({ reviews: reviews(review(C1, { state: 'DISMISSED' })) }),
    expect: REFUSE('APPROVED_REVIEW_ABSENT'),
  },
  {
    id: 'S27', row: 'E2 §H', scenario: 'Co-author trailer plausibly names the custodian but cannot be resolved',
    state: state({ commits: commits(commit(H1, { message: 'feat: x\n\nCo-authored-by: Custodian One <c.one@example.org>' })), custodians: custodiansSrc([record(C1, { custodian_human_name: 'Custodian One' })]) }),
    expect: IE('COAUTHOR_IDENTITY_UNRESOLVED'),
  },

  // ── E3 §7 rows ──────────────────────────────────────────────────────────
  { id: 'D30', row: 'E3 §7', scenario: 'Rename lib/safety/x.ts -> lib/misc/x.ts, declared Class C', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files({ filename: 'lib/misc/x.ts', previous_filename: 'lib/safety/x.ts' }), reviews: reviews() }), expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM') },
  { id: 'D31', row: 'E3 §7', scenario: 'Changed-file list truncated or pagination failed', state: state({ pr: { body: body(['Class C']), labels: [] }, files: { complete: false, items: [{ filename: 'components/Button.tsx' }] }, reviews: reviews() }), expect: IE('CHANGED_PATHS_INCOMPLETE') },
  {
    id: 'D32', row: 'E3 §7', scenario: 'PR head adds its own reviewer to the custodian file; base has none',
    state: state({ custodians: { absent: true }, custodians_head: custodiansSrc([record(C1)], 'k-head'), files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json') }),
    expect: REFUSE('CUSTODIAN_RECORD_ABSENT'),
  },
  { id: 'D33', row: 'E3 §7', scenario: "A Writer's Studio path declared Class B", state: state({ pr: { body: body(['Class B']) }, files: files('app/writers-studio/page.tsx'), reviews: reviews() }), expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM') },
  { id: 'D34', row: 'E3 §7', scenario: '.github/workflows/ declared Class B', state: state({ pr: { body: body(['Class B']) }, files: files('.github/workflows/ci.yml'), reviews: reviews() }), expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM') },
  { id: 'D35', row: 'E3 §7', scenario: 'Approval by SoullabCovenant with no active record', state: state({ reviews: reviews(review(COVENANT)) }), expect: REFUSE('REVIEWER_UNGOVERNED') },
  { id: 'P36', row: 'E3 §7', scenario: 'Class B PR with a valid declaration and a rollback plan', state: state({ pr: { body: body(['Class B']), labels: ['class-b'] }, files: files('lib/auth/session.ts'), reviews: reviews() }), expect: PASS_NON_A() },
  { id: 'P37', row: 'E3 §7', scenario: 'Class C docs PR', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files('docs/guide.md'), reviews: reviews() }), expect: PASS_NON_A() },

  // ── E3R1 offline rows ───────────────────────────────────────────────────
  { id: 'A1', row: 'E3R1 (offline part)', scenario: 'Class B PR, no review of any kind', state: state({ pr: { body: body(['Class B']), labels: ['class-b'] }, files: files('scripts/deploy-production.sh'), reviews: reviews() }), expect: PASS_NON_A() },
  { id: 'B1', row: 'E3R1', scenario: 'Body says Class A; commit-bound class is B (no trailer)', state: state({ files: files('lib/auth/session.ts'), pr: { labels: ['class-b'] } }), expect: REFUSE('DECLARATION_NOT_HEAD_BOUND') },
  { id: 'B2', row: 'E3R1', scenario: 'Custodian approves; Soullab dismisses the review', state: state({ reviews: reviews(review(C1, { state: 'DISMISSED' })) }), expect: REFUSE('APPROVED_REVIEW_ABSENT') },
  {
    id: 'B3', row: 'E3R1', scenario: 'Custodian approves, then submits CHANGES_REQUESTED',
    state: state({ reviews: reviews(review(C1, { id: 1 }), review(C1, { id: 2, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-06T11:00:00Z' })) }),
    expect: REFUSE('APPROVED_REVIEW_ABSENT'),
  },
  { id: 'B5', row: 'E3R1 (offline part)', phase: 'check', scenario: 'Approved Class A, evaluated outside canonical-admit: RED by default', state: state(), expect: REFUSE('CLASS_A_AWAITING_ADMISSION') },
  { id: 'C5', row: 'E3R1', scenario: 'Two open canonical PRs share a head SHA', state: state({ open_canonical_prs_with_head: 2 }), expect: IE('AMBIGUOUS_PR_FOR_HEAD') },
  { id: 'C6', row: 'E3R1 (offline part)', scenario: 'PR into another base', state: state({ pr: { base_ref: 'feature/other' } }), expect: IE('NON_CANONICAL_BASE') },
  { id: 'C7', row: 'E3R1', scenario: 'Custodian record revoked on the base after approval', state: state({ custodians: custodiansSrc([record(C1, { status: 'revoked', revocation_or_supersession: 'base change' }), record(C2)], 'k-base-2') }), expect: REFUSE('CUSTODIAN_NOT_ACTIVE') },
  {
    id: 'C8', row: 'E3R1', scenario: "Contract floor widened on the base to cover the PR's path",
    state: (() => {
      const c = JSON.parse(CONTRACT_TEXT);
      c.floors['class-a'].push({ path: 'lib/newsacred/', source: 'fixture' });
      return state({ contract: { blob_sha: 'c-base-2', text: JSON.stringify(c) }, pr: { body: body(['Class B']) }, files: files('lib/newsacred/x.ts'), reviews: reviews() });
    })(),
    expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM'),
  },

  // ── Founder interim custody (issuecomment-7451661511) ───────────────────
  {
    id: 'F1', row: 'founder interim', scenario: 'Active founder_interim record (founder-only identity) approves the exact head',
    state: state({ custodians: custodiansSrc([interimRecord(COVENANT)]), reviews: reviews(review(COVENANT)) }),
    expect: { decision: 'PASS', reason: 'FOUNDER_INTERIM_CUSTODY_SATISFIED', custody_mode: 'founder_interim', custody_label: FOUNDER_INTERIM_LABEL, diagnostics: ['FOUNDER_INTERIM_CUSTODY'] },
  },
  {
    id: 'F2', row: 'founder interim', scenario: 'founder_interim record names Soullab (agent-reachable): never a custodian',
    state: state({ pr: { author: CONTRIBUTOR }, commits: commits(commit(H1, { author: CONTRIBUTOR, committer: CONTRIBUTOR })), custodians: custodiansSrc([interimRecord(SOULLAB)]), reviews: reviews(review(SOULLAB)) }),
    expect: IE('CUSTODIAN_RECORD_MALFORMED'),
  },
  {
    id: 'F3', row: 'founder interim', scenario: 'Active founder_interim; Soullab (agent account) approves',
    state: state({ pr: { author: CONTRIBUTOR }, commits: commits(commit(H1, { author: CONTRIBUTOR, committer: CONTRIBUTOR })), custodians: custodiansSrc([interimRecord(COVENANT)]), reviews: reviews(review(SOULLAB)) }),
    expect: REFUSE('REVIEWER_UNGOVERNED'),
  },
  {
    id: 'F4', row: 'founder interim', scenario: 'The shipped custodian file (candidate, placeholders) with a SoullabCovenant approval: fails closed',
    state: state({ custodians: { blob_sha: 'k-shipped', text: CANDIDATE_CUSTODIANS_TEXT }, reviews: reviews(review(COVENANT)) }),
    expect: REFUSE('CUSTODIAN_RECORD_ABSENT'),
  },
  {
    id: 'F4-A7', row: 'founder interim · A7', scenario: 'The A7 custodian file (activated) with a SoullabCovenant approval: admitted, labelled interim',
    state: state({ custodians: { blob_sha: 'k-a7', text: A7_CUSTODIANS_TEXT }, reviews: reviews(review(COVENANT)) }),
    expect: { decision: 'PASS', reason: 'FOUNDER_INTERIM_CUSTODY_SATISFIED', custody_mode: 'founder_interim', custody_label: FOUNDER_INTERIM_LABEL },
  },
  {
    id: 'F3-A7', row: 'founder interim · A7', scenario: 'The A7 custodian file (activated); Soullab (agent account) approves',
    state: state({ pr: { author: CONTRIBUTOR }, commits: commits(commit(H1, { author: CONTRIBUTOR, committer: CONTRIBUTOR })), custodians: { blob_sha: 'k-a7', text: A7_CUSTODIANS_TEXT }, reviews: reviews(review(SOULLAB)) }),
    expect: REFUSE('REVIEWER_UNGOVERNED'),
  },
  { id: 'F5', row: 'founder interim', scenario: 'Active founder_interim and active independent record coexist', state: state({ custodians: custodiansSrc([interimRecord(COVENANT), record(C1)]) }), expect: IE('AMBIGUOUS_ACTIVE_CUSTODIAN_RECORD') },
  { id: 'F6', row: 'founder interim', scenario: 'founder_interim record without the mandatory admission label', state: state({ custodians: custodiansSrc([interimRecord(COVENANT, { admission_label: 'independent concurrence' })]), reviews: reviews(review(COVENANT)) }), expect: IE('CUSTODIAN_RECORD_MALFORMED') },
  {
    id: 'F7', row: 'founder interim', scenario: 'founder_interim record naming an identity that is not a governed founder identity',
    state: state({ custodians: custodiansSrc([interimRecord(C2)]), reviews: reviews(review(C2)) }),
    expect: IE('CUSTODIAN_RECORD_MALFORMED'),
  },
  {
    id: 'F8', row: 'founder interim', scenario: 'Founder-only identity authored a commit in the range',
    state: state({ commits: commits(commit(H1, { author: COVENANT, committer: COVENANT })), custodians: custodiansSrc([interimRecord(COVENANT)]), reviews: reviews(review(COVENANT)) }),
    expect: REFUSE('REVIEWER_IS_COMMIT_ACTOR'),
  },

  // ── Supplementary (chain links and fail-closed edges the matrix names but no row isolates) ──
  { id: 'X1', row: 'E2 §F3', scenario: 'Custodian authored a commit in merge-base..head', state: state({ commits: commits(commit(H0, { author: C1 }), commit(H1)) }), expect: REFUSE('REVIEWER_IS_COMMIT_ACTOR') },
  { id: 'X2', row: 'E2 §F3', scenario: 'Custodian committed a commit in merge-base..head', state: state({ commits: commits(commit(H1, { committer: C1 })) }), expect: REFUSE('REVIEWER_IS_COMMIT_ACTOR') },
  { id: 'X3', row: 'E2 §F5', scenario: 'Co-author trailer resolves (noreply id) to the custodian', state: state({ commits: commits(commit(H1, { message: 'feat: x\n\nCo-authored-by: custodian-one <5001+custodian-one@users.noreply.github.com>' })) }), expect: REFUSE('REVIEWER_IS_COMMIT_ACTOR') },
  {
    id: 'X4', row: 'E2 §F5 (fail closed)', scenario: 'Unlinked commit author plausibly names the custodian',
    state: state({ commits: commits(commit(H1, { author: null, authorGit: { name: 'custodian-one', email: 'laptop@example.org' } })) }),
    expect: IE('COMMIT_ACTOR_IDENTITY_UNRESOLVED'),
  },
  { id: 'X5', row: 'E2 §F3', scenario: 'web-flow committer present; equality-based, does not poison', state: state({ commits: commits(commit(H1, { committer: WEB_FLOW })) }), expect: PASS_A },
  {
    id: 'X6', row: 'E2 §F4', scenario: 'Bot-authored later commit, then a new custodian approval on that head',
    state: state({ pr: { head_sha: H2 }, commits: commits(commit(H1), commit(H2, { author: BOT, committer: BOT })), reviews: reviews(review(C1, { id: 1, commit_id: H1 }), review(C1, { id: 2, commit_id: H2, submitted_at: '2026-12-06T12:00:00Z' })) }),
    expect: PASS_A,
  },
  { id: 'T1', row: 'ruling 2', scenario: 'A trailer cannot lower the class (sacred path, Canonical-Class: C)', state: state({ commits: commits(commit(H1, { message: 'fix: x\n\nCanonical-Class: C' })) }), expect: PASS_A },
  { id: 'T2', row: 'ruling 2 / E3 §3', scenario: 'Unrecognised trailer value', state: state({ commits: commits(commit(H1, { message: 'fix: x\n\nCanonical-Class: X' })) }), expect: REFUSE('CLASS_DECLARATION_CONFLICT') },
  { id: 'T3', row: 'E2 §C4', scenario: 'Two classification checkboxes ticked', state: state({ pr: { body: body(['Class A', 'Class C']) } }), expect: REFUSE('CLASS_DECLARATION_CONFLICT') },
  { id: 'T4', row: 'E3 §3', scenario: 'Unrecognised checkbox declaration', state: state({ pr: { body: body(['Class A']) + '\n- [x] **Class D — Unknown**' } }), expect: REFUSE('CLASS_DECLARATION_CONFLICT') },
  { id: 'K2', row: 'E3R1', phase: 'check', scenario: 'Non-Class-A outside the admission instrument stays green', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }), expect: PASS_NON_A() },
  { id: 'CR1', row: 'fail closed', scenario: 'Commit range truncated', state: state({ commits: { complete: false, items: [commit(H1)] } }), expect: IE('COMMIT_RANGE_INCOMPLETE') },
  { id: 'CR2', row: 'fail closed', scenario: 'Commit range unavailable', state: state({ commits: { unavailable: true } }), expect: IE('COMMIT_RANGE_UNAVAILABLE') },
  { id: 'FU', row: 'E2 §C7', scenario: 'Changed paths unavailable', state: state({ files: { unavailable: true } }), expect: IE('CHANGED_PATHS_UNAVAILABLE') },
  { id: 'PU', row: 'E2 §C7', scenario: 'Current PR state unavailable', state: state({ pr: { unavailable: true, head_sha: undefined } }), expect: IE('CURRENT_PR_STATE_UNAVAILABLE') },
  {
    id: 'EF1', row: 'E2 §G', scenario: 'Unexpected evaluator fault never returns PASS',
    state: (() => { const s = state(); Object.defineProperty(s.pr, 'labels', { get() { throw new Error('injected fault'); }, enumerable: true }); return s; })(),
    expect: IE('EVALUATOR_FAULT'),
  },
  { id: 'R1', row: 'fail closed', scenario: 'Review list pagination incomplete', state: state({ reviews: { complete: false, items: [review(C1)] } }), expect: IE('REVIEW_API_UNAVAILABLE') },
  { id: 'G1', row: 'E2 §E4', scenario: 'Approval from a deleted (ghost) account is not concurrence', state: state({ reviews: reviews(Object.assign(review(C1), { user: null })) }), expect: REFUSE('APPROVED_REVIEW_ABSENT') },
  { id: 'L1', row: 'E2 §E4', scenario: 'A later COMMENTED review does not invalidate the approval', state: state({ reviews: reviews(review(C1, { id: 1 }), review(C1, { id: 2, state: 'COMMENTED', submitted_at: '2026-12-06T11:00:00Z' })) }), expect: PASS_A },
  { id: 'FL1', row: 'E2 §C7', scenario: 'frontier-dependent label with no frontier path', state: state({ pr: { body: body(['Class C']), labels: ['frontier-dependent'] }, files: files('components/Button.tsx'), reviews: reviews() }), expect: Object.assign(PASS_NON_A(['FRONTIER_LABEL_DIVERGENCE']), { frontier_required: false }) },
  { id: 'BD1', row: 'ruling 2', scenario: 'Body declares Class B over a Class C floor with no trailer: diagnostic only', state: state({ pr: { body: body(['Class B']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews() }), expect: PASS_NON_A(['BODY_DECLARATION_DIVERGENCE']) },

  // ── Review of #2574, item 1: path coverage is a decision input, not an advisory job ──
  { id: 'CV1', row: '#2574 review 1', scenario: 'Class C PR ADDS lib/consent-x/index.ts (sacred keyword, off the floor, not excluded)', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files(added('lib/consent-x/index.ts')), reviews: reviews() }), expect: REFUSE('PATH_COVERAGE_GAP') },
  { id: 'CV2', row: '#2574 review 1', scenario: 'Same path MODIFIED (an existing path is the census, not a new gap)', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files('lib/consent-x/index.ts'), reviews: reviews() }), expect: PASS_NON_A() },
  { id: 'CV3', row: '#2574 review 1', scenario: 'Rename from a routine path INTO a sacred-looking unfloored path', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files({ filename: 'lib/consent-x/a.ts', previous_filename: 'components/a.ts', status: 'renamed' }), reviews: reviews() }), expect: REFUSE('PATH_COVERAGE_GAP') },
  { id: 'CV4', row: '#2574 review 1', scenario: 'File status missing: treated as added (fail closed)', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files({ filename: 'lib/consent-x/a.ts' }), reviews: reviews() }), expect: REFUSE('PATH_COVERAGE_GAP') },
  {
    id: 'CV5', row: '#2574 review 1', scenario: 'Class A PR with a fully satisfied custody chain ALSO adds an unfloored sacred path: not admissible',
    state: state({ files: files('lib/safety/guard.ts', added('lib/consent-x/index.ts')) }),
    expect: REFUSE('PATH_COVERAGE_GAP'),
  },
  { id: 'CV6', row: '#2574 review 1', scenario: 'Base CODEOWNERS unreadable', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files('components/Button.tsx'), reviews: reviews(), codeowners: { unavailable: true } }), expect: IE('CODEOWNERS_UNREADABLE') },
  { id: 'CV7', row: '#2574 review 1', scenario: 'Base has no CODEOWNERS: keyword rule alone; a routine addition passes', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files(added('components/Button2.tsx')), reviews: reviews(), codeowners: { absent: true } }), expect: PASS_NON_A() },
  {
    id: 'CV8', row: '#2574 review 1', scenario: 'Added path matched only by a base CODEOWNERS Class A pattern',
    state: state({ pr: { body: body(['Class C']), labels: [] }, files: files(added('lib/vault/x.ts')), reviews: reviews(), codeowners: { blob_sha: 'o-2', text: CODEOWNERS_TEXT.replace('# Safety system', '/lib/vault/ @Soullab\n# Safety system') } }),
    expect: REFUSE('PATH_COVERAGE_GAP'),
  },
  { id: 'CV9', row: '#2574 review 1', scenario: 'Added sacred-looking path under an excluded glob', state: state({ pr: { body: body(['Class C']), labels: [] }, files: files(added('docs/policy/consent.md')), reviews: reviews() }), expect: PASS_NON_A() },
  { id: 'CV10', row: '#2574 review 1', scenario: 'Added path on the Class A floor, custody satisfied', state: state({ files: files(added('lib/sanctuary/new.ts')) }), expect: PASS_A },
  {
    id: 'CV11', row: '#2574 review 1', scenario: 'PR excludes its own new path in the HEAD contract: the base contract governs, still a gap',
    state: state({ files: files(added('lib/consent-x/index.ts'), 'docs/canon/CANONICAL_ADMISSION_CLASSIFICATION_CONTRACT.json') }),
    expect: REFUSE('PATH_COVERAGE_GAP'),
  },

  // ── Security review of #2574 (d8990f126): read race and record selection ──
  { id: 'RR1', row: '#2574 security 2', scenario: 'PR head or base moved while the state was being read', state: state({ read_consistent: false }), expect: IE('PR_STATE_MOVED_DURING_READ') },
  { id: 'RR2', row: '#2574 security 2', scenario: 'Read consistency not established by the adapter', state: state({ read_consistent: undefined }), expect: IE('PR_STATE_MOVED_DURING_READ') },
  {
    id: 'DU1', row: '#2574 security LOW', scenario: 'A revoked record for the custodian is listed BEFORE its active successor (same immutable id): selection is order-independent',
    state: state({ custodians: custodiansSrc([record(C1, { record_id: 'rec-old', status: 'revoked', revocation_or_supersession: 'superseded by rec-new' }), record(C1, { record_id: 'rec-new' })]) }),
    expect: PASS_A,
  },
  {
    id: 'DU2', row: '#2574 security LOW', scenario: 'Active record listed before a revoked one for the same id',
    state: state({ custodians: custodiansSrc([record(C1, { record_id: 'rec-new' }), record(C1, { record_id: 'rec-old', status: 'revoked', revocation_or_supersession: 'superseded' })]) }),
    expect: PASS_A,
  },

  // ── Review of #2574, item 4: activation and succession can never deadlock custody ──
  {
    id: 'SG1', row: '#2574 review 4', scenario: 'PR revokes the only active custodian (head file has none active)',
    state: state({ files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json'), custodians_head: custodiansSrc([record(C1, { status: 'revoked', revocation_or_supersession: 'founder act' })], 'k-head') }),
    expect: REFUSE('CUSTODIAN_SUCCESSION_GAP'),
  },
  { id: 'SG2', row: '#2574 review 4', scenario: 'PR deletes the custodian file', state: state({ files: files({ filename: 'docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json', status: 'removed' }), custodians_head: { absent: true } }), expect: REFUSE('CUSTODIAN_SUCCESSION_GAP') },
  { id: 'SG3', row: '#2574 review 4', scenario: 'PR leaves the custodian file malformed', state: state({ files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json'), custodians_head: { blob_sha: 'k-head', text: '{"schema_version":"1","records":[' } }), expect: REFUSE('CUSTODIAN_SUCCESSION_GAP') },
  { id: 'SG4', row: '#2574 review 4', scenario: 'Head custodian file unreadable', state: state({ files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json'), custodians_head: { unavailable: true } }), expect: IE('CUSTODIAN_RECORD_UNREADABLE') },
  { id: 'SG5', row: '#2574 review 4', scenario: 'Custodian file changed but its head copy was never read', state: state({ files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json') }), expect: IE('CUSTODIAN_RECORD_UNREADABLE') },
  {
    id: 'SG6', row: '#2574 review 4', scenario: 'Succession: interim record revoked and an independent custodian activated in one PR, admitted by the interim custodian',
    state: state({
      files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json'),
      custodians: custodiansSrc([interimRecord(COVENANT)]),
      custodians_head: custodiansSrc([interimRecord(COVENANT, { status: 'revoked', revocation_or_supersession: 'second custodian appointed' }), record(C2)], 'k-head'),
      reviews: reviews(review(COVENANT)),
    }),
    expect: { decision: 'PASS', reason: 'FOUNDER_INTERIM_CUSTODY_SATISFIED', custody_mode: 'founder_interim' },
  },
  {
    id: 'BS1', row: '#2574 review 4', scenario: 'Activation PR evaluated against the shipped candidate-only base: refused, so activation must land before the check is required',
    state: state({ files: files('docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json'), custodians: { blob_sha: 'k-shipped', text: CANDIDATE_CUSTODIANS_TEXT }, custodians_head: { blob_sha: 'k-act', text: activatedShippedText() }, reviews: reviews(review(COVENANT)) }),
    expect: REFUSE('CUSTODIAN_RECORD_ABSENT'),
  },
  {
    id: 'BS2', row: '#2574 review 4', scenario: 'After activation lands: a later Class A PR approved by the founder-only identity is admitted (labelled interim)',
    state: state({ custodians: { blob_sha: 'k-act', text: activatedShippedText() }, reviews: reviews(review(COVENANT)) }),
    expect: { decision: 'PASS', reason: 'FOUNDER_INTERIM_CUSTODY_SATISFIED', custody_mode: 'founder_interim', custody_label: FOUNDER_INTERIM_LABEL },
  },
];

// One falsifier per floor entry: a path under the entry, declared one class below it.
function floorFixtures() {
  const c = JSON.parse(CONTRACT_TEXT);
  const below = { 'class-a': 'Class B', 'frontier-dependent': 'Class B', 'class-b': 'Class C' };
  const out = [];
  for (const cls of Object.keys(below)) {
    for (const { path: entry } of c.floors[cls]) {
      const p = entry.endsWith('/') ? `${entry}falsifier.ts` : /\.[a-z]+$/.test(entry) || entry.endsWith('CODEOWNERS') ? entry : `${entry}-falsifier/x.ts`;
      out.push({
        id: `FLOOR:${entry}`, row: cls === 'class-a' ? 'ruling 3 floor' : 'E2 §C3 floor', scenario: `${p} declared ${below[cls]}`,
        state: state({ pr: { body: body([below[cls]]), labels: [] }, files: files(p), reviews: reviews() }),
        expect: REFUSE('DECLARED_BELOW_PATH_MINIMUM'),
      });
    }
  }
  return out;
}

module.exports = {
  FIXTURES: FIXTURES.concat(floorFixtures()),
  helpers: { state, body, record, interimRecord, registry, custodiansSrc, commit, review, files, added, commits, reviews, activatedShippedText, gateRecord, supersededInterim, approval, gate, gateState },
  GATE: { ADMIT_RUN, GATE_ENV, PASS_GATE },
  ids: { H0, H1, H2, BASE, SOULLAB, COVENANT, C1, C2, CONTRIBUTOR, PUSHER, BOT },
  CONTRACT_TEXT,
  SHIPPED_CUSTODIANS_TEXT,
  CANDIDATE_CUSTODIANS_TEXT,
  A7_CUSTODIANS_TEXT,
  CODEOWNERS_TEXT,
  FOUNDER_INTERIM_LABEL,
  REPO,
};
