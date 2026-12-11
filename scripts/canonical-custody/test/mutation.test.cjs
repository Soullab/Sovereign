'use strict';
// CAE-01 · E3 B3 mutation / lethality run (E2 §I).
//
// Each mutant is a single source patch applied to a copy of lib/. The patch site must occur
// exactly once, so a mutant can never silently become a no-op. The whole suite is re-run
// against the mutant; the mutant is KILLED when at least one check changes outcome or reason
// (reason-sensitive, E2 §I2: RED for the wrong reason is not a kill).
//
// Set MUTATION_REPORT=<file> to also write the report as markdown.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runSuite } = require('./suite.cjs');
const MUTANTS = require('./mutants.cjs');

const LIB = path.resolve(__dirname, '..', 'lib');

function count(hay, needle) {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) { n += 1; i = hay.indexOf(needle, i + needle.length); }
  return n;
}

async function runMutant(m) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `cae-mutant-${m.id}-`));
  for (const f of fs.readdirSync(LIB)) fs.copyFileSync(path.join(LIB, f), path.join(dir, f));
  const target = path.join(dir, m.file);
  const src = fs.readFileSync(target, 'utf8');
  const sites = count(src, m.find);
  if (sites !== 1) return { id: m.id, invalid: `patch site occurs ${sites} times` };
  fs.writeFileSync(target, src.replace(m.find, m.replace));
  const results = await runSuite(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return { id: m.id, killers: results.filter((r) => !r.ok).map((r) => r.id) };
}

test('E2 §I mutation family: every mutant killed, 0 survivors', async () => {
  const baseline = await runSuite(LIB);
  assert.deepStrictEqual(baseline.filter((r) => !r.ok).map((r) => r.id), [], 'the reference must be green before mutants mean anything');

  const rows = [];
  for (const m of MUTANTS) rows.push(Object.assign({ family: m.family, title: m.title }, await runMutant(m)));

  const invalid = rows.filter((r) => r.invalid);
  const survivors = rows.filter((r) => !r.invalid && r.killers.length === 0);
  const lines = [
    `| Mutant | Family | Operator | Killed by |`,
    `|---|---|---|---|`,
    ...rows.map((r) => `| ${r.id} | ${r.family} | ${r.title} | ${r.invalid ? `INVALID: ${r.invalid}` : r.killers.length ? r.killers.slice(0, 8).join(' · ') + (r.killers.length > 8 ? ` (+${r.killers.length - 8})` : '') : '**SURVIVED**'} |`),
    '',
    `mutants ${rows.length} · killed ${rows.length - survivors.length - invalid.length} · survivors ${survivors.length} · invalid ${invalid.length} · reference ${baseline.length}/${baseline.length}`,
  ];
  console.log(lines.join('\n'));
  if (process.env.MUTATION_REPORT) fs.writeFileSync(process.env.MUTATION_REPORT, lines.join('\n') + '\n');

  assert.deepStrictEqual(invalid.map((r) => `${r.id}: ${r.invalid}`), []);
  assert.deepStrictEqual(survivors.map((r) => r.id), []);
  const killersOf = (id) => rows.find((r) => r.id === id).killers;
  assert.ok(killersOf('M12a').includes('P24'), 'E2 §I3: P24 kills M12a');
  assert.ok(killersOf('M12d').includes('P23'), 'E2 §I3: P23 kills M12d');
  for (const id of ['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M12a', 'M12b', 'M12c', 'M12d', 'M13', 'M14', 'M15', 'M16', 'M17', 'M18', 'M19', 'M20', 'M21', 'M22']) {
    assert.ok(rows.some((r) => r.id === id), `E2 §I1 operator ${id} is carried`);
  }
});
