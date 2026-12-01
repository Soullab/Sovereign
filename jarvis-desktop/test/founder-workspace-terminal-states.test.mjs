// The founder workspace must label every lifecycle-v2 state in plain words, and
// must treat every terminal state as finished (never "In motion").
// Regression: on 2026-12-01, units lawfully retired as STOPPED/SUPERSEDED were
// shown under "In motion" as "State not recognised by this workspace".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const imp = (p) => import(pathToFileURL(path.join(repo, p)).href);

const TERMINAL = ['CLOSED', 'STOPPED', 'RETURNED', 'SUPERSEDED'];

test('every lifecycle-v2 state has a plain-language label', async () => {
  const { LIFECYCLE_STATES } = await imp('scripts/builder/work-unit-lifecycle-v2.mjs');
  const { adaptUnits } = await imp('scripts/builder/founder-workspace/adapters.mjs');
  for (const t of TERMINAL) assert.ok(LIFECYCLE_STATES.includes(t), `lifecycle no longer has ${t}`);
  const listing = {
    units: LIFECYCLE_STATES.map((state) => ({
      id: 'v2-test-' + state.toLowerCase(),
      file: '/dev/null',
      file_mtime: null,
      status: { work_unit_id: 'v2-test-' + state.toLowerCase(), lifecycle: { state, transitions: [] }, next_actions: [] },
    })),
    unreadable: [],
  };
  for (const u of adaptUnits(listing)) {
    assert.notEqual(u.state_plain, 'State not recognised by this workspace', `no label for ${u.state}`);
  }
});

test('the Today and Work views treat every terminal state as finished', () => {
  const src = fs.readFileSync(path.join(repo, 'jarvis-desktop/src/founder-workspace-renderer.js'), 'utf8');
  const m = src.match(/const FINISHED_WORK_STATES=\[([^\]]*)\]/);
  assert.ok(m, 'FINISHED_WORK_STATES not found in renderer');
  const finished = m[1].split(',').map((s) => s.trim().replace(/['"]/g, ''));
  for (const t of TERMINAL) assert.ok(finished.includes(t), `${t} would still show as In motion`);
  assert.equal((src.match(/\['CLOSED','ADJUDICATED'\]/g) || []).length, 0, 'a hard-coded CLOSED/ADJUDICATED-only check remains');
});
