'use strict';
// Mutant catalogue for the E2 §I lethality run. Each mutant is one exact source patch.
// family: E2 §I1 (the ratified operators), E3, E3R1, interim (founder interim custody),
// orchestration, verifier, lint, coverage, adapter.

const D = 'decision.cjs';
const O = 'orchestrate.cjs';
const L = 'lint.cjs';
const K = 'contract.cjs';
const G = 'github.cjs';
const PASS_A = "pass('CLASS_A_CUSTODY_SATISFIED', { custody_mode: 'independent' })";

module.exports = [
  // ── E2 §I1 ──
  { id: 'M01', family: 'E2 §I1', title: 'allow missing custodian record', file: D, find: "  if (records.length === 0) return refusal('CUSTODIAN_RECORD_ABSENT');", replace: `  if (records.length === 0) return ${PASS_A};` },
  { id: 'M02', family: 'E2 §I1', title: 'convert record parse failure to PASS', file: D, find: "  if (reg.status === 'malformed') return ie('CUSTODIAN_RECORD_MALFORMED');", replace: `  if (reg.status === 'malformed') return ${PASS_A};` },
  { id: 'M03', family: 'E2 §I1', title: 'ignore custodian status', file: D, find: "  if (record.status !== 'active') return fail('CUSTODIAN_NOT_ACTIVE', 4);\n", replace: '' },
  { id: 'M04', family: 'E2 §I1', title: 'omit Founder exclusion', file: D, find: "  if (!interim && ctx.founderIds.has(u.id)) return fail('REVIEWER_IS_FOUNDER', 5);\n", replace: '' },
  { id: 'M05', family: 'E2 §I1', title: 'omit PR-author exclusion', file: D, find: "  if (ctx.prAuthor && ctx.prAuthor.id === u.id) return fail('REVIEWER_IS_PR_AUTHOR', 6);\n", replace: '' },
  { id: 'M06', family: 'E2 §I1', title: 'ignore governed-login mismatch', file: D, find: "  if (lc(record.github_login) !== lc(u.login)) return fail('CUSTODIAN_LOGIN_MISMATCH', 3);\n", replace: '' },
  { id: 'M07', family: 'E2 §I1', title: 'accept login match without immutable-ID match', file: D, find: '  const forId = ctx.records.filter((r) => r.github_user_id === u.id);', replace: '  const forId = ctx.records.filter((r) => lc(r.github_login) === lc(u.login));' },
  { id: 'M08', family: 'E2 §I1', title: 'accept predecessor-head approval', file: D, find: "  if (review.commit_id !== ctx.head) return fail('REVIEW_STALE_HEAD', 8);", replace: "  if (false) return fail('REVIEW_STALE_HEAD', 8);" },
  {
    id: 'M09', family: 'E2 §I1', title: 'accept equivalent-tree/carrier head', file: D,
    find: "  if (review.commit_id !== ctx.head) return fail('REVIEW_STALE_HEAD', 8);",
    replace: "  const trees = ctx.state.commit_trees || {};\n  if (review.commit_id !== ctx.head && !(trees[review.commit_id] && trees[review.commit_id] === trees[ctx.head])) return fail('REVIEW_STALE_HEAD', 8);",
  },
  { id: 'M10', family: 'E2 §I1', title: 'let mutable label determine/downgrade Class A', file: D, find: '  const effective = maxClass(rank, [floor.floor_class].concat(trailers.classes));', replace: '  const effective = classLabels.length ? classLabels.slice().sort((a, b) => rank[a] - rank[b])[0] : maxClass(rank, [floor.floor_class].concat(trailers.classes));' },
  { id: 'M11', family: 'E2 §I1', title: 'ignore path-derived minimum', file: D, find: "  if (rank[declared.cls] < rank[floor.floor_class]) return { refusal: 'DECLARED_BELOW_PATH_MINIMUM' };", replace: "  if (false) return { refusal: 'DECLARED_BELOW_PATH_MINIMUM' };" },
  { id: 'M12', family: 'E2 §I1', title: 'let a divergent label REFUSE admission (E2-A)', file: D, find: "    if (label !== effective) diagnostics.add('CLASS_LABEL_DIVERGENCE');", replace: "    if (label !== effective) return { refusal: 'CLASS_DECLARATION_CONFLICT' };" },
  { id: 'M12a', family: 'E2 §I1', title: 'refuse only when the label ranks HIGHER', file: D, find: "    if (label !== effective) diagnostics.add('CLASS_LABEL_DIVERGENCE');", replace: "    if (label !== effective && rank[label] > rank[effective]) return { refusal: 'CLASS_DECLARATION_CONFLICT' };\n    if (label !== effective) diagnostics.add('CLASS_LABEL_DIVERGENCE');" },
  {
    id: 'M12b', family: 'E2 §I1', title: 'special-case frontier-dependent vs class-a', file: D,
    find: "  for (const label of classLabels) {\n    if (label !== effective) diagnostics.add('CLASS_LABEL_DIVERGENCE');\n  }",
    replace: "  for (const label of labels.filter((l) => contract.labels.class_labels.concat([contract.labels.frontier_label]).includes(l))) {\n    if (label !== effective && !(label === 'frontier-dependent' && effective === 'class-a')) return { refusal: 'CLASS_DECLARATION_CONFLICT' };\n  }",
  },
  { id: 'M12c', family: 'E2 §I1', title: 'frontier-dependent projection counted as class-label divergence', file: D, find: '  const classLabels = labels.filter((l) => contract.labels.class_labels.includes(l));', replace: '  const classLabels = labels.filter((l) => contract.labels.class_labels.concat([contract.labels.frontier_label]).includes(l));' },
  { id: 'M12d', family: 'E2 §I1', title: 'frontier-dependent mutually exclusive with effective class-a', file: D, find: '  const frontierRequired = floor.frontier_touched;', replace: "  const frontierRequired = floor.frontier_touched && effective !== 'class-a';" },
  { id: 'M13', family: 'E2 §I1', title: 'default missing classification to Class C', file: D, find: "  if (checked.size === 0 && !unrecognised) return { status: 'missing' };", replace: "  if (checked.size === 0 && !unrecognised) return { status: 'ok', cls: 'class-c' };" },
  { id: 'M14', family: 'E2 §I1', title: 'resolver failure defaults PASS', file: D, find: "  if (!contract) return ie('CLASSIFICATION_RESOLVER_UNAVAILABLE');", replace: "  if (!contract) return pass('NON_CLASS_A');" },
  { id: 'M15', family: 'E2 §I1', title: 'review API failure defaults PASS', file: D, find: "rv.complete !== true) return ie('REVIEW_API_UNAVAILABLE');", replace: `rv.complete !== true) return ${PASS_A};` },
  { id: 'M16', family: 'E2 §I1', title: 'record I/O failure defaults PASS', file: D, find: "  const reg = readCustodians(state.custodians);\n  if (reg.status === 'unreadable') return ie('CUSTODIAN_RECORD_UNREADABLE');", replace: `  const reg = readCustodians(state.custodians);\n  if (reg.status === 'unreadable') return ${PASS_A};` },
  {
    id: 'M17', family: 'E2 §I1', title: 'accept approval-shaped comment', file: D,
    find: '  const candidates = latestApprovals(rv.items);',
    replace: "  const candidates = latestApprovals(rv.items.concat((state.issue_comments || []).filter((c) => /approve/i.test(c.body)).map((c) => ({ id: c.id, user: c.user, state: 'APPROVED', commit_id: ctx.head, submitted_at: c.created_at }))));",
  },
  { id: 'M18', family: 'E2 §I1', title: 'accept Bot/App concurrence as human', file: D, find: "  if (u.type !== 'User') return fail('REVIEWER_NOT_HUMAN_ACTOR', 1);\n", replace: '' },
  { id: 'M19', family: 'E2 §I1', title: 'accept any second GitHub account as custodian', file: D, find: "    return fail('REVIEWER_UNGOVERNED', 2);", replace: "    record = { record_id: 'any-account', github_user_id: u.id, github_login: u.login, status: 'active', custody_mode: 'independent' };" },
  { id: 'M20', family: 'E2 §I1', title: 'require custody for all classes', file: D, find: "  if (cls.effective_class !== 'class-a') return pass('NON_CLASS_A', base);", replace: "  if (false) return pass('NON_CLASS_A', base);" },
  { id: 'M21', family: 'E2 §I1', title: 'reject a fully valid independent Class A approval', file: D, find: "  return pass('CLASS_A_CUSTODY_SATISFIED', { custody_mode: 'independent', reviewer, review_id: review.id });", replace: "  return fail('REVIEWER_UNGOVERNED', 9);" },
  { id: 'M22', family: 'E2 §I1', title: 'make label PRESENCE a precondition of admission', file: D, find: "  if (declared.cls === 'class-a' && effective !== 'class-a') return { refusal: 'DECLARATION_NOT_HEAD_BOUND' };", replace: "  if (effective === 'class-a' && !labels.includes('class-a')) return { refusal: 'CLASS_DECLARATION_MISSING' };\n  if (declared.cls === 'class-a' && effective !== 'class-a') return { refusal: 'DECLARATION_NOT_HEAD_BOUND' };" },

  // ── E3 §3/§4 ──
  { id: 'M30', family: 'E3', title: 'ignore the previous name of a rename', file: D, find: '  const paths = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));', replace: '  const paths = files.map((f) => f.filename);' },
  { id: 'M31', family: 'E3', title: 'accept a truncated changed-file list', file: D, find: "  if (files.complete !== true) return ie('CHANGED_PATHS_INCOMPLETE');\n", replace: '' },
  { id: 'M32', family: 'E3', title: 'read custodians from the PR head', file: D, find: '  const reg = readCustodians(state.custodians);', replace: '  const reg = readCustodians(state.custodians_head || state.custodians);' },
  { id: 'M32g', family: 'E3', title: 'adapter reads custodians at the PR head', file: G, find: '    state.custodians = await readFileAt(gh, repo, K.CUSTODIANS_PATH, state.pr.base_sha, { absentOk: true });', replace: '    state.custodians = await readFileAt(gh, repo, K.CUSTODIANS_PATH, pr.head.sha, { absentOk: true });' },

  // ── E3R1 / ruling 2 ──
  { id: 'MB1', family: 'E3R1', title: 'body Class A accepted without commit-bound class', file: D, find: "  if (declared.cls === 'class-a' && effective !== 'class-a') return { refusal: 'DECLARATION_NOT_HEAD_BOUND' };", replace: "  if (false) return { refusal: 'DECLARATION_NOT_HEAD_BOUND' };" },
  { id: 'MB2', family: 'E3R1', title: 'ignore Canonical-Class trailers', file: D, find: '  const effective = maxClass(rank, [floor.floor_class].concat(trailers.classes));', replace: '  const effective = floor.floor_class;' },
  { id: 'MB3', family: 'E3R1', title: 'let a trailer LOWER the class', file: D, find: '  const effective = maxClass(rank, [floor.floor_class].concat(trailers.classes));', replace: '  const effective = trailers.classes.length ? trailers.classes[trailers.classes.length - 1] : floor.floor_class;' },
  { id: 'MB4', family: 'E3R1', title: 'ignore an unrecognised trailer value', file: D, find: "      if (!Object.prototype.hasOwnProperty.call(values, m[2])) return { status: 'conflict' };", replace: '      if (!Object.prototype.hasOwnProperty.call(values, m[2])) continue;' },
  { id: 'MB5', family: 'E3R1', title: 'Class A green outside canonical-admit', file: D, find: "  if (merged.decision === 'PASS' && phase !== 'admit') {", replace: '  if (false) {' },
  { id: 'MC5', family: 'E3R1', title: 'ignore a shared head', file: D, find: "  if (sharing > 1) return ie('AMBIGUOUS_PR_FOR_HEAD');\n", replace: '' },
  { id: 'MC6', family: 'E3R1', title: 'evaluate PRs into any base', file: D, find: "  if (pr.base_ref !== contract.canonical_branch) return ie('NON_CANONICAL_BASE');\n", replace: '' },
  { id: 'MCR', family: 'E3R1', title: 'accept a truncated commit range', file: D, find: "  if (commits.complete !== true) return ie('COMMIT_RANGE_INCOMPLETE');\n", replace: '' },

  // ── supplementary decision operators ──
  { id: 'MS23', family: 'E2 §H', title: 'accept duplicate active records', file: D, find: "  if (ambiguous(v.records)) return { status: 'ambiguous' };\n", replace: '' },
  { id: 'MS27', family: 'E2 §F5', title: 'unresolved co-author treated as independent', file: D, find: "  if (part === 'unresolved-coauthor') return err('COAUTHOR_IDENTITY_UNRESOLVED', 7);\n", replace: '' },
  { id: 'MX1', family: 'E2 §F3', title: 'omit commit-actor exclusion', file: D, find: "  if (part === 'actor') return fail('REVIEWER_IS_COMMIT_ACTOR', 7);\n", replace: '' },
  { id: 'MX3', family: 'E2 §F5', title: 'ignore a resolved co-author', file: D, find: "        if (known.id === user.id || (known.id === undefined && lc(known.login) === lc(user.login))) return 'actor';", replace: "        if (false) return 'actor';" },
  { id: 'MX4', family: 'E2 §F5', title: 'unlinked commit actor treated as independent', file: D, find: "  if (part === 'unresolved-actor') return err('COMMIT_ACTOR_IDENTITY_UNRESOLVED', 7);\n", replace: '' },
  { id: 'MT3', family: 'E2 §C4', title: 'accept more than one checkbox', file: D, find: "  if (unrecognised || checked.size > 1) return { status: 'conflict' };", replace: "  if (unrecognised) return { status: 'conflict' };" },
  { id: 'MG1', family: 'E2 §E4', title: 'count reviews from deleted accounts', file: D, find: '    .filter((r) => r && r.user && RELEVANT.has(r.state))', replace: '    .filter((r) => r && RELEVANT.has(r.state))' },
  { id: 'ML1', family: 'E2 §E4', title: 'a COMMENTED review invalidates approval', file: D, find: "const RELEVANT = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);", replace: "const RELEVANT = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED', 'COMMENTED']);" },
  { id: 'MD1', family: 'E2 §E4', title: 'a dismissed approval still counts', file: D, find: "  return [...byUser.values()].filter((r) => r.state === 'APPROVED');", replace: "  return [...byUser.values()].filter((r) => r.state === 'APPROVED' || r.state === 'DISMISSED');" },
  { id: 'MEF', family: 'E2 §G', title: 'catch-all handler returns PASS', file: D, find: "    r = ie('EVALUATOR_FAULT', { detail: String((err && err.message) || err) });", replace: "    r = pass('NON_CLASS_A');" },
  { id: 'MFN', family: 'E2 §G', title: 'unenumerated outcome passes through', file: D, find: '  const out = known ? r : ie(', replace: '  const out = true ? r : ie(' },

  // ── founder interim custody ──
  { id: 'MF1', family: 'interim', title: 'founder_interim record may name an agent-reachable identity', file: D, find: '      if (reg.agent_reachable_identities.some((a) => a.github_user_id === r.github_user_id || lc(a.github_login) === lc(r.github_login))) return false;\n', replace: '' },
  { id: 'MF2', family: 'interim', title: 'interim admission presented as independent concurrence', file: D, find: "    return pass('FOUNDER_INTERIM_CUSTODY_SATISFIED',", replace: "    return pass('CLASS_A_CUSTODY_SATISFIED'," },
  { id: 'MF3', family: 'interim', title: 'founder exclusion applied to the interim record (ruling not implemented)', file: D, find: '  if (!interim && ctx.founderIds.has(u.id)) return fail', replace: '  if (ctx.founderIds.has(u.id)) return fail' },
  { id: 'MF4', family: 'interim', title: 'interim record need not be a governed founder identity', file: D, find: '      if (!reg.founder_identities.some((f) => f.github_user_id === r.github_user_id && lc(f.github_login) === lc(r.github_login))) return false;\n', replace: '' },
  { id: 'MF5', family: 'interim', title: 'interim and independent custody may coexist', file: D, find: '  if (interim.length > 1 || (interim.length === 1 && active.length > 1)) return true;\n', replace: '' },
  { id: 'MF6', family: 'interim', title: 'interim admission label optional', file: D, find: '    if (r.admission_label !== FOUNDER_INTERIM_LABEL || r.distinct_from_founder_assertion !== false) return false;\n', replace: '' },

  // ── canonical-admit / check orchestration ──
  { id: 'MO1', family: 'orchestration', title: 'skip the pre-merge fingerprint re-check', file: O, find: '    if (fp2 !== fp1) {', replace: '    if (false) {' },
  { id: 'MO2', family: 'orchestration', title: 'merge not pinned to the approved head', file: O, find: '      await ports.merge({ prNumber: n, sha: expectedHeadSha,', replace: '      await ports.merge({ prNumber: n, sha: undefined,' },
  { id: 'MO3', family: 'orchestration', title: 'no RED re-post after a failed merge', file: O, find: "      await red('ADMISSION_MERGE_FAILED', 'INSTRUMENT_ERROR', [", replace: "      await (async () => {})('ADMISSION_MERGE_FAILED', 'INSTRUMENT_ERROR', [" },
  { id: 'MO4', family: 'orchestration', title: 'conclude without entering in_progress', file: O, find: '  const run = await ports.startCheck({ head_sha: state.pr.head_sha, external_id: D.checkExternalId(state) });', replace: '  const run = { id: 0 };' },
  { id: 'MO5', family: 'orchestration', title: 'admit proceeds past a refused evaluation', file: O, find: "    if (r1.decision !== 'PASS') {", replace: '    if (false) {' },
  { id: 'MO6', family: 'orchestration', title: 'admit ignores a moved head', file: O, find: '    if (s1.pr.head_sha !== expectedHeadSha) {', replace: '    if (false) {' },
  { id: 'MO7', family: 'orchestration', title: 'admit treats non-Class-A as admissible', file: O, find: "    if (r1.reason === 'NON_CLASS_A') {", replace: '    if (false) {' },
  { id: 'MO8', family: 'orchestration', title: 'sweep leaves a Class A success standing', file: O, find: "    if (l && l.status === 'completed' && l.conclusion === 'success' && !NON_CLASS_A_TITLE.test(String(l.title || ''))) reset.push(e.number);", replace: "    if (false) reset.push(e.number);" },
  { id: 'MO9', family: 'orchestration', title: 'post canonical-custody for PRs into other bases', file: O, find: "  if (!state || !state.pr || state.pr.base_ref !== ports.canonicalBranch || typeof state.pr.head_sha !== 'string') return { posted: null };", replace: "  if (!state || !state.pr || typeof state.pr.head_sha !== 'string') return { posted: null };" },
  { id: 'MO10', family: 'orchestration', title: 'unreadable PR state posted green', file: O, find: "      await ports.postCompleted({ head_sha: headHint, conclusion: 'failure',", replace: "      await ports.postCompleted({ head_sha: headHint, conclusion: 'success'," },

  // ── post-admission verifier ──
  { id: 'MV1', family: 'verifier', title: 'any merger counts as canonical-admit', file: D, find: "    else if (!evidence.merged_by || evidence.merged_by.id !== app.bot_user_id) reasons.push('NOT_ADMITTED_BY_CANONICAL_ADMIT');\n", replace: '' },
  { id: 'MV2', family: 'verifier', title: 'chain at merge time not re-derived', file: D, find: "    if (r.decision !== 'PASS') reasons.push('CHAIN_NOT_SATISFIED_AT_MERGE');\n", replace: '' },
  { id: 'MV3', family: 'verifier', title: 'reviews after the merge counted', file: D, find: '    .filter((r) => r && Date.parse(r.submitted_at) <= t)', replace: '    .filter((r) => r)' },
  { id: 'MV4', family: 'verifier', title: 'post-merge dismissal rewrites history', file: D, find: "      if (d && Date.parse(d.dismissed_at) > t && typeof d.original_state === 'string')", replace: '      if (false)' },
  { id: 'MV5', family: 'verifier', title: 'interim record omits the not-independent label', file: O, find: '    `- **${v.custody_label}**`,', replace: "    '- custody recorded'," },
  { id: 'MV6', family: 'verifier', title: 'exception posted twice', file: O, find: '      const marker = `<!-- cae-verifier:${sha} -->`;\n      if (!(await ports.hasIssueMarker(marker)))', replace: '      const marker = `<!-- cae-verifier:${sha} -->`;\n      if (true)' },
  { id: 'MV7', family: 'verifier', title: 'unavailable evidence skipped silently', file: O, find: '      ev = { unavailable: true, error: String(e && e.message) };', replace: '      continue;' },
  { id: 'MV8', family: 'verifier', title: 'unconfigured custody App accepted', file: D, find: "    if (!Number.isInteger(app.bot_user_id)) reasons.push('CUSTODY_APP_UNCONFIGURED');", replace: "    if (false) reasons.push('CUSTODY_APP_UNCONFIGURED');" },
  { id: 'MV9', family: 'verifier', title: 'direct push to the floor ignored', file: D, find: "return K.floorOf(evidence.paths, contract).floor_class === 'class-a' ? exception(['CLASS_A_WITHOUT_PR'])", replace: "return K.floorOf(evidence.paths, contract).floor_class === 'never' ? exception(['CLASS_A_WITHOUT_PR'])" },

  // ── static lint falsifier ──
  { id: 'MLb', family: 'lint', title: 'checkout ref pin not required', file: L, find: "        if (!new RegExp(`\\\\n\\\\s+ref:\\\\s*${BASE}\\\\s*(\\\\n|$)`).test(s) && !(pushOnly && BEFORE_REF.test(s))) add('CHECKOUT_NOT_BASE'", replace: "        if (false) add('CHECKOUT_NOT_BASE'" },
  { id: 'MLc', family: 'lint', title: 'pull_request trigger allowed', file: L, find: "  if (trig.includes('pull_request') || trig.includes('pull_request_review')) add('PR_TRIGGER',", replace: "  if (false) add('PR_TRIGGER'," },
  { id: 'MLd', family: 'lint', title: 'App secret allowed outside the environment', file: L, find: "    if (/secrets\\.CANONICAL_CUSTODY_/.test(body) && !hasEnv) add(", replace: '    if (false) add(' },
  { id: 'MLe', family: 'lint', title: 'pull_request_target job not bound to the canonical base', file: L, find: "    if (trig.includes('pull_request_target') && /pull_request_target/.test(ifLine)", replace: '    if (false && /pull_request_target/.test(ifLine)' },
  { id: 'MLf', family: 'lint', title: 'package install allowed', file: L, find: "    if (/\\b(npm (ci|install|i|run|exec)|npx|yarn|pnpm|pip install)\\b/.test(line)) add('INSTALL',", replace: "    if (false) add('INSTALL'," },
  { id: 'MLg', family: 'lint', title: 'relay may check out or hold secrets', file: L, find: "    if (/actions\\/checkout|secrets\\.|environment:|uses:/.test(text)) add('RELAY_NOT_INERT'", replace: "    if (false) add('RELAY_NOT_INERT'" },
  { id: 'MLh', family: 'lint', title: 'expression interpolation in scripts allowed', file: L, find: "    if (line.includes('${{') && (!EXPR_KEY_LINE.test(line) || /^\\s*(-\\s+)?run:/.test(line))) add('RUN_INTERPOLATION'", replace: "    if (false) add('RUN_INTERPOLATION'" },

  // ── coverage falsifier ──
  { id: 'MK2', family: 'coverage', title: 'excluded map ignored', file: K, find: '    if (excludedBy(p, contract)) continue;\n', replace: '' },
  { id: 'MK3', family: 'coverage', title: 'sacred keywords ignored', file: K, find: '    if (kw.length || co.length) out.push(', replace: '    if (co.length) out.push(' },
  { id: 'MK4', family: 'coverage', title: 'CODEOWNERS Class A patterns ignored', file: K, find: '    if (kw.length || co.length) out.push(', replace: '    if (kw.length) out.push(' },
  { id: 'MK5', family: 'coverage', title: 'keyword match by substring', file: K, find: '  return contract.sacred_keywords.filter((k) => inflections(k).some((f) => t.has(f)));', replace: '  return contract.sacred_keywords.filter((k) => String(p).toLowerCase().includes(k.toLowerCase()));' },
  // ── #2574 security review (d8990f126) ──
  { id: 'MRR1', family: '#2574 security 2', title: 'read consistency not required', file: D, find: "  if (state.read_consistent !== true) return ie('PR_STATE_MOVED_DURING_READ');\n", replace: '' },
  { id: 'MRR2', family: '#2574 security 2', title: 'adapter skips the final PR re-read', file: G, find: '  state.read_consistent = !again.unavailable && again.head && again.head.sha === pr.head.sha && again.base && again.base.sha === pr.base.sha && again.base.ref === pr.base.ref;', replace: '  state.read_consistent = true;' },
  { id: 'MDU1', family: '#2574 security LOW', title: 'first-match record selection', file: D, find: "  let record = forId.find((r) => r.status === 'active') || forId[0];", replace: '  let record = forId[0];' },
  { id: 'MST1', family: '#2574 security LOW', title: 'keywords match exact tokens only (no plurals)', file: K, find: '  return contract.sacred_keywords.filter((k) => inflections(k).some((f) => t.has(f)));', replace: '  return contract.sacred_keywords.filter((k) => t.has(k.toLowerCase()));' },
  { id: 'MST2', family: '#2574 security LOW', title: 'no y→ies plural', file: K, find: "  if (w.endsWith('y')) out.push(`${w.slice(0, -1)}ies`);\n", replace: '' },
  { id: 'MST3', family: '#2574 security LOW', title: 'no is→es plural', file: K, find: "  if (w.endsWith('is')) out.push(`${w.slice(0, -2)}es`);\n", replace: '' },
  { id: 'MLj', family: 'lint', title: 'environment job without github.ref guard allowed', file: L, find: "    if (hasEnv && !ifLine.includes(`github.ref == 'refs/heads/${BASE}'`)) add('REF_GUARD'", replace: "    if (false) add('REF_GUARD'" },
  { id: 'MAD2', family: '#2574 security LOW', title: 'changed-file completeness ignores pr.changed_files', file: G, find: '      complete: complete && items.length === pr.changed_files && items.length < 3000,', replace: '      complete: complete && items.length < 3000,' },
  { id: 'MAD3', family: '#2574 security LOW', title: 'paginate claims completeness at its page cap', file: G, find: '    return { items, complete: false };\n  }\n  return { request, get, paginate };', replace: '    return { items, complete: true };\n  }\n  return { request, get, paginate };' },
  { id: 'MAD4', family: '#2574 security LOW', title: 'shared-head count includes closed PRs', file: G, find: ".items.filter((p) => p.state === 'open' && p.base.ref === canonicalBranch && p.head.sha === pr.head.sha).length);", replace: '.items.filter((p) => p.base.ref === canonicalBranch && p.head.sha === pr.head.sha).length);' },
  { id: 'MAD5', family: '#2574 security LOW', title: 'shared-head count ignores the head SHA', file: G, find: ".items.filter((p) => p.state === 'open' && p.base.ref === canonicalBranch && p.head.sha === pr.head.sha).length);", replace: ".items.filter((p) => p.state === 'open' && p.base.ref === canonicalBranch).length);" },
  { id: 'MAD6', family: '#2574 security LOW', title: 'runAdmit evaluates PRs into another base', file: O, find: "  if (!s1 || !s1.pr || s1.pr.base_ref !== ports.canonicalBranch) return { merged: false, reason: 'NON_CANONICAL_BASE' };", replace: "  if (!s1 || !s1.pr) return { merged: false, reason: 'NON_CANONICAL_BASE' };" },
  { id: 'MRV1', family: '#2574 security LOW', title: 'CHANGES_REQUESTED not a relevant review state', file: D, find: "const RELEVANT = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);", replace: "const RELEVANT = new Set(['APPROVED', 'DISMISSED']);" },
  { id: 'MRV2', family: '#2574 security LOW', title: 'earliest review wins instead of latest', file: D, find: '  for (const r of sorted) byUser.set(r.user.id, r);', replace: '  for (const r of sorted) if (!byUser.has(r.user.id)) byUser.set(r.user.id, r);' },
  { id: 'MCAP1', family: '#2574 security LOW', title: 'sweep evaluation cap removed', file: O, find: '  return { reset, evaluate: queue.slice(0, maxEvaluations).map((q) => q.number) };', replace: '  return { reset, evaluate: queue.map((q) => q.number) };' },
  { id: 'MCAP2', family: '#2574 security LOW', title: 'verifier walk cap too short', file: G, find: '      for (let i = 0; i < 100 && sha && sha !== before; i += 1) {', replace: '      for (let i = 0; i < 1 && sha && sha !== before; i += 1) {' },
  { id: 'MFP-pr', family: '#2574 security LOW', title: 'fingerprint omits pr', file: D, find: "    pr: ", replace: "    pr: 0, // " },
  { id: 'MFP-base_sha', family: '#2574 security LOW', title: 'fingerprint omits base_sha', file: D, find: "    base_sha: ", replace: "    base_sha: 0, // " },
  { id: 'MFP-head_sha', family: '#2574 security LOW', title: 'fingerprint omits head_sha', file: D, find: "    head_sha: ", replace: "    head_sha: 0, // " },
  { id: 'MFP-contract_blob', family: '#2574 security LOW', title: 'fingerprint omits contract_blob', file: D, find: "    contract_blob: ", replace: "    contract_blob: 0, // " },
  { id: 'MFP-custodians_blob', family: '#2574 security LOW', title: 'fingerprint omits custodians_blob', file: D, find: "    custodians_blob: ", replace: "    custodians_blob: 0, // " },
  { id: 'MFP-codeowners_blob', family: '#2574 security LOW', title: 'fingerprint omits codeowners_blob', file: D, find: "    codeowners_blob: ", replace: "    codeowners_blob: 0, // " },
  { id: 'MFP-custodians_head_blob', family: '#2574 security LOW', title: 'fingerprint omits custodians_head_blob', file: D, find: "    custodians_head_blob: ", replace: "    custodians_head_blob: 0, // " },
  { id: 'MFP-declaration', family: '#2574 security LOW', title: 'fingerprint omits declaration', file: D, find: "    declaration,\n    trailers", replace: "    declaration: 0,\n    trailers" },
  { id: 'MFP-trailers', family: '#2574 security LOW', title: 'fingerprint omits trailers', file: D, find: "    trailers,\n    paths", replace: "    trailers: 0,\n    paths" },
  { id: 'MFP-paths', family: '#2574 security LOW', title: 'fingerprint omits paths', file: D, find: "    paths,\n    reviews", replace: "    paths: 0,\n    reviews" },
  { id: 'MFP-reviews', family: '#2574 security LOW', title: 'fingerprint omits reviews', file: D, find: "    reviews,\n    commits", replace: "    reviews: 0,\n    commits" },
  { id: 'MFP-commits', family: '#2574 security LOW', title: 'fingerprint omits commits', file: D, find: "    commits: ", replace: "    commits: 0, // " },
  // ── review of #2574 ──
  // item 1: coverage as a decision input
  { id: 'MCV1', family: '#2574 review 1', title: 'coverage gap does not refuse', file: D, find: "  if (gaps.length) return refusal('PATH_COVERAGE_GAP'", replace: "  if (false) return refusal('PATH_COVERAGE_GAP'" },
  { id: 'MCV2', family: '#2574 review 1', title: 'coverage gap refuses only non-Class-A (advisory beside an admissible Class A)', file: D, find: "  if (gaps.length) return refusal('PATH_COVERAGE_GAP'", replace: "  if (gaps.length && cls.effective_class !== 'class-a') return refusal('PATH_COVERAGE_GAP'" },
  { id: 'MCV3', family: '#2574 review 1', title: 'missing file status treated as an existing path', file: D, find: '  return items.filter((f) => !NOT_ADDED.has(f.status)).map((f) => f.filename);', replace: '  return items.filter((f) => f.status && !NOT_ADDED.has(f.status)).map((f) => f.filename);' },
  { id: 'MCV4', family: '#2574 review 1', title: 'a rename into a new path is not an addition', file: D, find: "const NOT_ADDED = new Set(['modified', 'removed', 'changed', 'unchanged']);", replace: "const NOT_ADDED = new Set(['modified', 'removed', 'changed', 'unchanged', 'renamed']);" },
  { id: 'MCV5', family: '#2574 review 1', title: 'unreadable CODEOWNERS treated as empty', file: D, find: "  if (!src || src.unavailable || typeof src.text !== 'string') return null;\n  return src.text;", replace: "  if (!src || src.unavailable || typeof src.text !== 'string') return '';\n  return src.text;" },
  { id: 'MCV6', family: '#2574 review 1', title: 'adapter reads CODEOWNERS at the PR head', file: G, find: '    state.codeowners = await readFileAt(gh, repo, K.CODEOWNERS_PATH, state.pr.base_sha, { absentOk: true });', replace: '    state.codeowners = await readFileAt(gh, repo, K.CODEOWNERS_PATH, pr.head.sha, { absentOk: true });' },
  // item 3: sweep coverage
  { id: 'MSW1', family: '#2574 review 3', title: 'sweep ignores staleness (fixed order starves the tail)', file: O, find: '  queue.sort((a, b) => a.tier - b.tier || a.at - b.at || a.number - b.number);', replace: '  queue.sort((a, b) => a.tier - b.tier);' },
  { id: 'MSW2', family: '#2574 review 3', title: 'Class A resets subject to the cap', file: O, find: '  return { reset, evaluate: queue.slice(0, maxEvaluations).map((q) => q.number) };', replace: '  return { reset: reset.slice(0, maxEvaluations), evaluate: queue.slice(0, maxEvaluations).map((q) => q.number) };' },
  { id: 'MSW3', family: '#2574 review 3', title: 'unevaluated heads queued behind green re-checks', file: O, find: "    else if (l.conclusion === 'success') queue.push({ number: e.number, tier: 1, at: stamp(l) });", replace: "    else if (l.conclusion === 'success') queue.push({ number: e.number, tier: -1, at: stamp(l) });" },
  { id: 'MSW4', family: '#2574 review 3', title: 'an untitled success presumed NON_CLASS_A', file: O, find: "!NON_CLASS_A_TITLE.test(String(l.title || ''))", replace: "!NON_CLASS_A_TITLE.test(String(l.title || 'PASS · NON_CLASS_A'))" },
  { id: 'MSW5', family: '#2574 review 3', title: 'NON_CLASS_A greens never revisited', file: O, find: "    else if (l.conclusion === 'success') queue.push(", replace: "    else if (false) queue.push(" },
  { id: 'MSW6', family: '#2574 review 3', title: 'settled REDs re-queued (budget spent on fail-closed heads)', file: O, find: "    else if (!l || l.status !== 'completed') queue.push(", replace: "    else if (!l || l.status !== 'completed' || l.conclusion !== 'success') queue.push(" },
  // item 4: succession and bootstrap
  { id: 'MSG1', family: '#2574 review 4', title: 'custodian-file change not checked for succession', file: D, find: '    const gap = successionGap(state.custodians_head);\n    if (gap) return gap;', replace: '    const gap = null;\n    if (gap) return gap;' },
  { id: 'MSG2', family: '#2574 review 4', title: 'deleted or malformed head file accepted', file: D, find: "  if (reg.status !== 'ok' || !activeCustodians(reg.value).length) return refusal('CUSTODIAN_SUCCESSION_GAP');", replace: "  if (reg.status === 'ok' && !activeCustodians(reg.value).length) return refusal('CUSTODIAN_SUCCESSION_GAP');" },
  { id: 'MSG3', family: '#2574 review 4', title: 'unread head copy accepted', file: D, find: "  if (!head || head.unavailable) return ie('CUSTODIAN_RECORD_UNREADABLE');", replace: '  if (!head || head.unavailable) return null;' },
  { id: 'MSG4', family: '#2574 review 4', title: 'a candidate counts as an active custodian', file: D, find: "  return reg.records.filter((r) => r.status === 'active' && r.scope.includes('canonical_class_a'));", replace: "  return reg.records.filter((r) => r.scope.includes('canonical_class_a'));" },
  { id: 'MRD1', family: '#2574 review 4', title: 'readiness ignores the active-custodian requirement', file: D, find: "  else if (reg.status === 'absent' || activeCustodians(reg.value).length === 0) reasons.push('NO_ACTIVE_CUSTODIAN');", replace: "  else if (reg.status === 'absent') reasons.push('NO_ACTIVE_CUSTODIAN');" },
  { id: 'MRD2', family: '#2574 review 4', title: 'readiness ignores an invalid contract', file: D, find: "  if (!readContract(contract)) reasons.push('CONTRACT_INVALID');", replace: '' },
  { id: 'MSGg', family: '#2574 review 4', title: 'adapter takes the head custodian copy as authority', file: G, find: '    state.custodians_head = await readFileAt(gh, repo, K.CUSTODIANS_PATH, pr.head.sha, { absentOk: true });', replace: '    state.custodians_head = await readFileAt(gh, repo, K.CUSTODIANS_PATH, pr.head.sha, { absentOk: true });\n    state.custodians = state.custodians_head;' },
  // items 3, 5, 6, 7, 9: integration review
  { id: 'MI3', family: '#2574 review 3', title: 'closed PR re-posted (reset step paints a merged head)', file: O, find: "  if (state.pr.state !== undefined && state.pr.state !== 'open') return { posted: null };\n", replace: '' },
  { id: 'MI5', family: '#2574 review 5', title: 'marker from any author suppresses the record', file: G, find: "      return items.some((c) => c.user && c.user.login === 'github-actions[bot]' && c.user.type === 'Bot' && (c.body || '').includes(marker));", replace: "      return items.some((c) => (c.body || '').includes(marker));" },
  { id: 'MI6', family: '#2574 review 6', title: 'merger matched by login, not immutable id', file: D, find: '    else if (!evidence.merged_by || evidence.merged_by.id !== app.bot_user_id)', replace: '    else if (!evidence.merged_by || evidence.merged_by.login !== app.bot_login)' },
  { id: 'MI7a', family: '#2574 review 7', title: 'forced push not recorded', file: O, find: "  if (forced) pushReasons.push('HISTORY_REWRITTEN');\n", replace: '' },
  { id: 'MI7b', family: '#2574 review 7', title: 'incomplete walk not recorded', file: O, find: "  if (!Array.isArray(walk) && walk.incomplete) pushReasons.push('VERIFIER_WALK_INCOMPLETE');\n", replace: '' },
  { id: 'MI7c', family: '#2574 review 7', title: 'adapter walk truncates silently', file: G, find: '      return { shas, incomplete: sha !== before };', replace: '      return { shas, incomplete: false };' },
  { id: 'MI9', family: '#2574 review 9', title: 'check-mode token may write contents', file: G, find: "  if (['check', 'relay', 'sweep'].includes(mode)) return { checks: 'write', contents: 'read', pull_requests: 'read' };", replace: "  if (['check', 'relay', 'sweep'].includes(mode)) return { checks: 'write', contents: 'write', pull_requests: 'read' };" },
  { id: 'MLi', family: 'lint', title: 'before-ref checkout allowed outside push-only workflows', file: L, find: "  const pushOnly = trig.length === 1 && trig[0] === 'push';", replace: '  const pushOnly = true;' },
  { id: 'MK7', family: 'contract', title: 'floor lookup ignores Class A', file: K, find: "  if (hit('class-a')) floor = 'class-a';", replace: "  if (false) floor = 'class-a';" },
];
