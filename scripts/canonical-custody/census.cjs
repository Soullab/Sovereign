#!/usr/bin/env node
'use strict';
// CAE-01 · sacred-path census for founder adjudication (review of #2574, item 2).
//
//   node scripts/canonical-custody/census.cjs <git-ref> > census.md
//
// Lists every path at <git-ref> that looks sacred (a contract sacred keyword, or a
// revocation-family term the contract does not carry) and is NOT on the Class A floor, and
// sorts it into a risk category by ordered rules (first match wins). It PROPOSES; it changes
// no floor and no exclusion. Every category is a recommendation awaiting a founder ruling.
// Read-only: `git ls-tree` on the given ref; contract and CODEOWNERS from this checkout.

const { execFileSync } = require('child_process');
const K = require('./lib/contract.cjs');

// Census-only vocabulary (not contract keywords): the revocation / erasure / permission
// family named by the review as a priority sacred boundary.
const REVOCATION = ['revoke', 'revocation', 'revoked', 'erase', 'erasure', 'forget', 'forgetting', 'retention', 'purge', 'deletion'];
const PERMISSION = ['permission', 'permissions', 'access', 'scope', 'scoping', 'owner', 'gate', 'gating', 'consent', 'delete', 'contract', 'contracts', 'sovereignty'];
const PRIORITY = ['privacy', 'consent', 'sanctuary', 'manuscript', 'phi'];

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|sh|sql|swift)$/;
const INERT = /(^|\/)(dist|dist-minimal|build|out|node_modules|_archive|archive|archived|legacy|__legacy__|deprecated|old|backups?)(\/|$)|\.map$|\.min\.js$/;
const TEST = /(^|\/)(__tests__|tests?|__integration__|e2e)(\/|$)|\.(test|spec)\.[a-z]+$/;

const CATEGORIES = [
  {
    id: 'A', title: 'Recommend Class A floor — executable code on a priority sacred boundary',
    ruling: 'PROPOSED: add the directory (or file) to floors.class-a. Priority boundaries: privacy, consent, revocation/erasure, memory permission, manuscript sovereignty, Sanctuary, PHI.',
  },
  {
    id: 'D', title: 'Disputed — founder adjudication required',
    ruling: 'RULING_REQUIRED: each group below could reasonably go either way; the census does not decide it.',
  },
  {
    id: 'M', title: 'Migrations on a priority boundary — Class B floor, excluded from coverage',
    ruling: 'RULING_REQUIRED: database/migrations/ is Class B by ruling 3. A migration that adds or alters consent, privacy, PHI or memory-permission storage is a sacred-boundary change carried by a Class B path. Options: (a) leave Class B; (b) floor migrations whose name carries a priority term; (c) a new trailer obligation. Recommended: (a) plus the existing Co-Lab release gate, pending a ruling.',
  },
  {
    id: 'T', title: 'Guard tests and falsifiers of sacred boundaries',
    ruling: 'PROPOSED for tests/constitutional/ only (refusal registry: weakening a refusal test is a quiet way past a boundary). Other test files: leave Class C unless ruled otherwise.',
  },
  {
    id: 'X', title: 'Recommend unchanged — documentation (excluded: docs/**, **/*.md)',
    ruling: 'PROPOSED: unchanged. Documentation does not execute; canon documents that govern admission are already on the floor (docs/canon/CANONICAL_ADMISSION_).',
  },
  {
    id: 'I', title: 'Recommend unchanged — inert, legacy or build output',
    ruling: 'PROPOSED: unchanged, and consider removal from the tree. Build output and archives do not run in the current app.',
  },
  {
    id: 'C', title: 'Recommend unchanged — sacred word, routine surface',
    ruling: 'PROPOSED: unchanged (Class C). Display or naming only; listed so that the founder can overrule any line.',
  },
];

// Returns [category, why]. `why` is shown for disputed rows.
function categorize(p, contract) {
  const t = new Set(K.tokens(p));
  const has = (list) => list.some((w) => K.inflections(w).some((f) => t.has(f)));
  const priority = has(PRIORITY) || has(REVOCATION) || (has(['memory']) && has(PERMISSION));
  if (/^docs\//.test(p) || /\.md$/i.test(p) || /^Community-Commons\//.test(p) || /^data\//.test(p)) return ['X', ''];
  if (INERT.test(p)) return ['I', ''];
  if (/^(database\/migrations|db)\//.test(p)) return [priority ? 'M' : 'X', ''];
  if (TEST.test(p) || /^scripts\/(witness|repro|guards)\//.test(p) || /__proof__/.test(p)) return ['T', ''];
  if (!CODE.test(p)) return ['C', ''];
  if (K.classPrefixes(contract, 'class-b').some((e) => K.matchesEntry(p, e))) return ['D', 'on the Class B floor by ruling 3 (authorization stays Class B); a revocation route there is a sacred boundary only if the founder reopens that ruling'];
  const serverSide = /^(lib|app\/api|middleware|scripts|services)\b/.test(p) || /(^|\/)route\.(ts|js)$/.test(p);
  if (priority && serverSide) return ['A', ''];
  if (priority) return ['D', 'priority term on a client or page surface: enforcement may live elsewhere'];
  if (has(['memory'])) return ['D', 'memory without a permission term: may be storage policy or may be recall plumbing'];
  if (has(['portrait', 'crisis'])) return ['D', t.has('crisis') ? 'crisis handling: safety-critical, but lib/safety/ (already floored) may own the decision' : 'Soul Portrait surface outside the floored portrait directories'];
  return ['C', ''];
}

function groupKey(p) {
  const parts = p.split('/');
  return parts.length > 2 ? parts.slice(0, Math.min(parts.length - 1, 3)).join('/') + '/' : p;
}

function main() {
  const ref = process.argv[2] || 'HEAD';
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const sha = git('rev-parse', ref).trim();
  // The tree comes from <git-ref>; the contract and CODEOWNERS come from this checkout, so the
  // census can measure the canonical tree against the contract proposed in #2574 before it lands.
  const fs = require('fs');
  const path = require('path');
  const root = path.resolve(__dirname, '../..');
  const contract = K.parseContract(fs.readFileSync(path.join(root, K.CONTRACT_PATH), 'utf8'));
  let codeowners = '';
  try { codeowners = fs.readFileSync(path.join(root, K.CODEOWNERS_PATH), 'utf8'); } catch (e) { codeowners = ''; }
  const contractRef = git('rev-parse', '--short', 'HEAD').trim();
  const floorA = K.classPrefixes(contract, 'class-a');
  const paths = git('ls-tree', '-r', '--name-only', sha).split('\n').filter(Boolean);

  const rows = [];
  for (const p of paths) {
    if (floorA.some((e) => K.matchesEntry(p, e))) continue;
    const kw = K.keywordHits(p, contract);
    const extra = REVOCATION.filter((w) => new Set(K.tokens(p)).has(w));
    const co = K.coverageViolations({ addedPaths: [p], contract, codeownersText: codeowners }).flatMap((v) => v.codeowners);
    if (!kw.length && !extra.length && !co.length) continue;
    const [cat, why] = categorize(p, contract);
    rows.push({ path: p, hits: kw.concat(extra, co.length ? ['CODEOWNERS'] : []), excluded: K.excludedBy(p, contract), cat, why });
  }

  const out = [];
  out.push(`# CAE-01 · sacred-path census for founder adjudication`, '');
  out.push(`Generated by \`scripts/canonical-custody/census.cjs\` over the tree at \`${sha}\` (\`${ref}\`), measured against the contract and CODEOWNERS of \`${contractRef}\`. **Proposal only: no floor or exclusion changes.** State of every row: \`PROPOSED\` or \`RULING_REQUIRED\`.`, '');
  out.push(`Population: ${rows.length} paths that carry a contract sacred keyword (${contract.sacred_keywords.join(', ')}), a revocation-family term (${REVOCATION.join(', ')}), or a CODEOWNERS Class A pattern, and are not on the Class A floor. ${rows.filter((r) => r.excluded).length} of them sit under an excluded glob; ${rows.filter((r) => !r.excluded).length} are neither floored nor excluded (a new file beside them is a PATH_COVERAGE_GAP).`, '');
  out.push('Rules are applied in order, first match wins: documentation → inert/legacy → migrations → tests → non-code → priority term in server-side code (A) → priority or memory/portrait/crisis term elsewhere (D) → the rest (C). Priority terms: ' + PRIORITY.join(', ') + ', the revocation family, and `memory` together with a permission term (' + PERMISSION.join(', ') + ').', '');
  out.push('Known limits: matching is by path tokens only, so a keyword can be a false positive (for example `phi` in `phiRhythmController`, the golden ratio) and sacred code with a neutral name is invisible to it. The census is a lead for adjudication, not a classification.', '');
  out.push('| Category | Paths | Groups | Recommendation |', '|---|---|---|---|');
  for (const c of CATEGORIES) {
    const rs = rows.filter((r) => r.cat === c.id);
    out.push(`| ${c.id} · ${c.title} | ${rs.length} | ${new Set(rs.map((r) => groupKey(r.path))).size} | ${c.ruling.split(':')[0]} |`);
  }
  out.push('');
  for (const c of CATEGORIES) {
    const rs = rows.filter((r) => r.cat === c.id);
    out.push(`## ${c.id} · ${c.title} (${rs.length})`, '', c.ruling, '');
    const groups = new Map();
    for (const r of rs) {
      const g = groupKey(r.path);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(r);
    }
    const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const itemize = ['A', 'D', 'M', 'T'].includes(c.id);
    out.push('| Group | n | Terms | ' + (itemize ? 'Paths |' : 'Example |'), '|---|---|---|---|');
    for (const [g, list] of sorted) {
      const whys = [...new Set(list.map((r) => r.why).filter(Boolean))];
      const terms = [...new Set(list.flatMap((r) => r.hits))].sort().join(', ') + (whys.length ? ` — *${whys.join('; ')}*` : '');
      const shown = itemize ? list.map((r) => `\`${r.path}\``).join('<br>') : `\`${list[0].path}\``;
      out.push(`| \`${g}\` | ${list.length} | ${terms} | ${shown} |`);
    }
    out.push('');
  }
  process.stdout.write(out.join('\n'));
}

if (require.main === module) main();
module.exports = { categorize, REVOCATION, PRIORITY };
