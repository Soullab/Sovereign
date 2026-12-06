/**
 * Deliberate failures (#2417 slice 2B). Each mutant is a copy of the module with one
 * realistic mistake written into it: the kind the design table names ("an upload path that
 * skips sealing", "backup written but never read back", "a fallback to internal storage"…).
 * The matching scenario must FAIL against the mutant. A scenario that still passes would be a
 * test that cannot fail, and proves nothing.
 *
 * Mutants are written to a temporary folder (transpiled to plain JS), never into the repo.
 * Set CC_2B_MUTANTS=<file.json> to record results for the test report.
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import ts from 'typescript';

import { scenarios, type Mods } from './scenarios';

jest.setTimeout(180_000);

const SRC = path.join(__dirname, '..');
const FILES = ['sha256', 'seal', 'resourceGate', 'plaintextScan', 'reviewCopy', 'worker'];

interface Mutant {
  name: string;
  scenario: keyof typeof scenarios;
  file: string;
  find: string;
  replace: string;
  /** mutate the source text only (for the import-graph check), keep the runnable JS real */
  textOnly?: boolean;
}

export const MUTANTS: Mutant[] = [
  { name: 'an upload path that skips sealing', scenario: 'noPlaintext', file: 'seal',
    find: 'await onPiece(i, await sealPiece(ctx, i, plain));', replace: 'await onPiece(i, plain);' },
  { name: 'the original filename written to the event log', scenario: 'noPlaintext', file: 'worker',
    find: "event: 'vault_written', id, bytes: m.bytes,", replace: "event: 'vault_written', id, bytes: m.bytes, orig: m.name," },
  { name: 'vault fingerprint check bypassed', scenario: 'integrityVault', file: 'worker',
    find: 'const vaultCheck = await verifyCopy(vaultPath, m);', replace: 'const vaultCheck = { ok: true, sha256: m.sha256 };' },
  { name: 'backup written but never read back', scenario: 'backupReadBack', file: 'worker',
    find: 'const backupCheck = await verifyCopy(backupPath, m);', replace: 'const backupCheck = { ok: true, sha256: m.sha256 };' },
  { name: 'backup fingerprint check bypassed', scenario: 'integrityBackup', file: 'worker',
    find: 'const backupCheck = await verifyCopy(backupPath, m);', replace: 'const backupCheck = { ok: true, sha256: m.sha256 };' },
  { name: 'a partly opened original left in the vault', scenario: 'integrityStaging', file: 'worker',
    find: "await fh.close();\n      await fs.rm(part, { force: true });\n      if (e instanceof SealIntegrityError)",
    replace: "await fh.close();\n      if (e instanceof SealIntegrityError)" },
  { name: 'opening before every piece has arrived', scenario: 'interruptedResume', file: 'worker',
    find: 'if (missing.length) {', replace: 'if (false) {' },
  { name: 'abandoned-upload purge disabled', scenario: 'abandonedPurge', file: 'worker',
    find: 'if (complete) continue;', replace: 'continue;' },
  { name: 'a fallback to internal storage', scenario: 'failSafe', file: 'worker',
    find: "if (!v.ok) return refuse(deps, id, [`vault: ${v.reason ?? 'unavailable'}`]);",
    replace: "if (!v.ok) { deps = { ...deps, vaultDir: path.join(path.dirname(deps.vaultDir), 'internal-fallback'), checkVolume: async () => ({ ok: true }) }; await fs.mkdir(deps.vaultDir, { recursive: true }); }" },
  { name: 'restore without checking the backup first', scenario: 'recovery', file: 'worker',
    find: 'if (!src.ok) {', replace: 'if (false) {' },
  { name: 'resource gate always open', scenario: 'resourceGate', file: 'resourceGate',
    find: 'return { ok: reasons.length === 0, reasons };', replace: 'return { ok: true, reasons };' },
  { name: 'review copy never expires', scenario: 'reviewCopies', file: 'reviewCopy',
    find: "if (!Number.isFinite(expires) || ctx.now.getTime() >= expires) throw new ReviewRefused('expired');", replace: '' },
  { name: 'video review copy keeps its sound', scenario: 'reviewCopies', file: 'reviewCopy',
    find: "'-i', opts.vaultPath, '-an',", replace: "'-i', opts.vaultPath," },
  { name: 'image review copy keeps its metadata', scenario: 'reviewCopies', file: 'reviewCopy',
    find: "['-v', 'error', '-y', '-i', opts.vaultPath, '-map_metadata', '-1', '-vf', scale, '-frames:v', '1', '-q:v', '3', out]",
    replace: "['-v', 'error', '-y', '-i', opts.vaultPath, '-c', 'copy', out]" },
  { name: 'piece count and final flag not bound into the tag', scenario: 'sealFormat', file: 'seal',
    find: '`${LABEL}|${h.id}|${index}|${h.pieceCount}|${final}`', replace: '`${LABEL}|${h.id}|${index}|${final * 0}`' },
  { name: 'vault copy left writable', scenario: 'journey', file: 'worker',
    find: 'await fs.chmod(vaultPath, 0o444);', replace: '' },
  { name: 'one SHA-256 round constant wrong', scenario: 'sha256Matches', file: 'sha256',
    find: '0x428a2f98', replace: '0x428a2f99' },
  { name: 'a member-media import', scenario: 'separation', file: 'worker', textOnly: true,
    find: "import { safeGate, type GateResult } from './resourceGate';", replace: "import { safeGate, type GateResult } from './resourceGate';\nimport { listMedia } from '@/lib/media/store';" },
];

async function buildMutant(mu: Mutant): Promise<{ dir: string; mods: Mods }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-mutant-'));
  for (const f of FILES) {
    const original = await fs.readFile(path.join(SRC, `${f}.ts`), 'utf8');
    let text = original;
    if (f === mu.file) {
      const n = text.split(mu.find).length - 1;
      if (n !== 1) throw new Error(`mutant "${mu.name}": expected the target text once in ${f}.ts, found ${n}`);
      text = text.replace(mu.find, mu.replace);
    }
    await fs.writeFile(path.join(dir, `${f}.ts`), text);
    const js = ts.transpileModule(mu.textOnly ? original : text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    await fs.writeFile(path.join(dir, `${f}.js`), js);
  }
  const req = (f: string) => require(path.join(dir, `${f}.js`));
  return {
    dir,
    mods: { sha: req('sha256'), seal: req('seal'), gate: req('resourceGate'), scan: req('plaintextScan'), review: req('reviewCopy'), worker: req('worker') },
  };
}

const results: Array<{ mutant: string; scenario: string; caught: boolean; detail: string }> = [];

afterAll(async () => {
  if (process.env.CC_2B_MUTANTS) await fs.writeFile(process.env.CC_2B_MUTANTS, JSON.stringify(results, null, 2));
});

describe('Creative Collections slice 2B: every deliberate failure is caught', () => {
  it('the unmutated copy passes (the harness itself is sound)', async () => {
    const { dir, mods } = await buildMutant({ name: 'none', scenario: 'journey', file: '', find: '', replace: '' });
    try {
      await scenarios.journey(mods);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  for (const mu of MUTANTS) {
    it(`${mu.scenario} catches: ${mu.name}`, async () => {
      const { dir, mods } = await buildMutant(mu);
      (globalThis as { __CC_SRC_DIR__?: string }).__CC_SRC_DIR__ = dir;
      let caught = false;
      let detail = 'scenario passed against the mutant';
      try {
        await scenarios[mu.scenario](mods);
      } catch (e) {
        caught = true;
        detail = (e as Error).message;
      } finally {
        delete (globalThis as { __CC_SRC_DIR__?: string }).__CC_SRC_DIR__;
        await fs.rm(dir, { recursive: true, force: true });
      }
      results.push({ mutant: mu.name, scenario: mu.scenario, caught, detail: detail.slice(0, 200) });
      expect(caught).toBe(true);
    });
  }
});
