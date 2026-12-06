'use strict';
// cae-classification-v1 reader: the ONE classification vocabulary (E2 §C1).
// Consumed by canonical-custody (Layer 3), covenant-gates (Layer 2) and auto-labeler (Layer 1).
// Pure: no I/O. Dependency-free so workflows can run it without installing packages.

const CONTRACT_PATH = 'docs/canon/CANONICAL_ADMISSION_CLASSIFICATION_CONTRACT.json';
const CUSTODIANS_PATH = 'docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json';
const CODEOWNERS_PATH = '.github/CODEOWNERS';
const CLASSES = ['class-a', 'frontier-dependent', 'class-b', 'class-c'];

function fail(msg) {
  throw new Error(`cae-classification-v1 contract invalid: ${msg}`);
}

function isStr(x) {
  return typeof x === 'string' && x.length > 0;
}

// Parse and validate. Throws on anything the evaluators could misread.
function parseContract(text) {
  let c;
  try {
    c = typeof text === 'string' ? JSON.parse(text) : text;
  } catch (e) {
    fail('not JSON');
  }
  if (!c || typeof c !== 'object') fail('not an object');
  if (c.contract_id !== 'cae-classification-v1') fail('contract_id');
  if (!isStr(c.canonical_branch)) fail('canonical_branch');
  if (!c.rank || typeof c.rank !== 'object') fail('rank');
  for (const cls of CLASSES) if (!Number.isInteger(c.rank[cls])) fail(`rank.${cls}`);
  if (!(c.rank['class-a'] > c.rank['frontier-dependent'] && c.rank['frontier-dependent'] > c.rank['class-b'] && c.rank['class-b'] > c.rank['class-c'])) fail('rank order');
  if (!c.floors || typeof c.floors !== 'object') fail('floors');
  for (const cls of ['class-a', 'frontier-dependent', 'class-b']) {
    if (!Array.isArray(c.floors[cls]) || c.floors[cls].length === 0) fail(`floors.${cls}`);
    for (const e of c.floors[cls]) if (!e || !isStr(e.path)) fail(`floors.${cls} entry`);
  }
  const decl = c.body_declaration && c.body_declaration.checkbox_labels;
  if (!decl || typeof decl !== 'object') fail('body_declaration.checkbox_labels');
  for (const v of Object.values(decl)) if (!CLASSES.includes(v)) fail('body_declaration value');
  const tr = c.commit_trailer;
  if (!tr || !isStr(tr.key) || !tr.values || typeof tr.values !== 'object') fail('commit_trailer');
  for (const v of Object.values(tr.values)) if (!CLASSES.includes(v)) fail('commit_trailer value');
  if (!c.labels || !Array.isArray(c.labels.class_labels) || !isStr(c.labels.frontier_label)) fail('labels');
  if (!Array.isArray(c.sacred_keywords) || !c.sacred_keywords.every(isStr)) fail('sacred_keywords');
  if (!c.excluded || typeof c.excluded !== 'object') fail('excluded');
  for (const [k, v] of Object.entries(c.excluded)) if (!isStr(k) || !isStr(v)) fail('excluded entries need a reason');
  const app = c.custody_app;
  if (!app || typeof app !== 'object') fail('custody_app');
  const unset = app.bot_login === null && app.bot_user_id === null;
  const set = isStr(app.bot_login) && Number.isInteger(app.bot_user_id) && app.bot_user_id > 0;
  if (!unset && !set) fail('custody_app: bot_login and bot_user_id are both null or both set');
  return c;
}

function classPrefixes(contract, cls) {
  return (contract.floors[cls] || []).map((e) => e.path);
}

function matchesEntry(p, entry) {
  return typeof p === 'string' && p.startsWith(entry);
}

// Path-derived minimum (E2 §C4): A beats frontier beats B beats C. frontier_touched is the
// separate orthogonal obligation (E2 §C4, E2R1 §C5).
function floorOf(paths, contract) {
  const hit = (cls) => paths.some((p) => classPrefixes(contract, cls).some((e) => matchesEntry(p, e)));
  const frontier = hit('frontier-dependent');
  let floor = 'class-c';
  if (hit('class-a')) floor = 'class-a';
  else if (frontier) floor = 'frontier-dependent';
  else if (hit('class-b')) floor = 'class-b';
  return { floor_class: floor, frontier_touched: frontier };
}

// Labels used by the diagnostic layers (auto-labeler, covenant-gates), from the same file.
function consumerVocabulary(contract) {
  return {
    classA: classPrefixes(contract, 'class-a'),
    classB: classPrefixes(contract, 'class-b'),
    frontier: classPrefixes(contract, 'frontier-dependent'),
  };
}

// ── coverage falsifier (E3R1 C4, ruling 3) ───────────────────────────────
function tokens(p) {
  return String(p)
    .split(/[\/\-_.\s]+/)
    .flatMap((s) => s.split(/(?<=[a-z0-9])(?=[A-Z])/))
    .map((s) => s.toLowerCase())
    .filter(Boolean);
}

// A token names a keyword when it is the keyword or a regular inflection of it: consents,
// consented, consenting, memories, crises. Whole tokens only (philosophy is not phi).
function inflections(k) {
  const w = k.toLowerCase();
  const out = [w, `${w}s`, `${w}es`, `${w}ed`, `${w}ing`];
  if (w.endsWith('y')) out.push(`${w.slice(0, -1)}ies`);
  if (w.endsWith('is')) out.push(`${w.slice(0, -2)}es`);
  if (w.endsWith('e')) out.push(`${w}d`, `${w.slice(0, -1)}ing`);
  return out;
}

function keywordHits(p, contract) {
  const t = new Set(tokens(p));
  return contract.sacred_keywords.filter((k) => inflections(k).some((f) => t.has(f)));
}

function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      re += '.*';
      i += 1;
      if (glob[i + 1] === '/') i += 1;
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function excludedBy(p, contract) {
  return Object.keys(contract.excluded).find((g) => globToRegex(g).test(p)) || null;
}

// CODEOWNERS patterns inside the "CLASS A" section (until the next ═ banner section).
function codeownersClassAPatterns(text, sectionTitle) {
  const out = [];
  let inA = false;
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const banner = /^#\s*(CLASS [A-Z]|DOCTRINE|DEFAULT)\b/.exec(line);
    if (banner) { inA = line.includes(sectionTitle); continue; }
    if (!inA || /^\s*(#|$)/.test(line)) continue;
    const pat = line.trim().split(/\s+/)[0];
    if (pat) out.push(pat);
  }
  return out;
}

function codeownersMatch(p, pattern) {
  let g = pattern.startsWith('/') ? pattern.slice(1) : `**/${pattern}`;
  if (g.endsWith('/')) g += '**';
  return globToRegex(g).test(p);
}

// Paths ADDED by a canonical PR that look sacred but sit neither on the Class A floor nor in
// the excluded map. Any result fails the canonical-path-coverage check.
function coverageViolations({ addedPaths, contract, codeownersText }) {
  const floorA = classPrefixes(contract, 'class-a');
  const owners = codeownersClassAPatterns(codeownersText, contract.codeowners_class_a_section || 'CLASS A');
  const out = [];
  for (const p of addedPaths) {
    if (floorA.some((e) => matchesEntry(p, e))) continue;
    if (excludedBy(p, contract)) continue;
    const kw = keywordHits(p, contract);
    const co = owners.filter((o) => codeownersMatch(p, o));
    if (kw.length || co.length) out.push({ path: p, keywords: kw, codeowners: co });
  }
  return out;
}

module.exports = {
  CONTRACT_PATH,
  CUSTODIANS_PATH,
  CODEOWNERS_PATH,
  CLASSES,
  parseContract,
  classPrefixes,
  matchesEntry,
  floorOf,
  consumerVocabulary,
  tokens,
  keywordHits,
  inflections,
  globToRegex,
  excludedBy,
  codeownersClassAPatterns,
  coverageViolations,
};
