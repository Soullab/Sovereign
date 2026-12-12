import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * J3-RC fixture loader: relational correction, a J3-R2 behavioural-probe candidate.
 * Founder ruling G1, 2026-12-07.
 *
 * falsifiers.json holds the 18 v0 fixtures verbatim. Its sha256 is pinned here, so
 * editing a fixture to make a run pass is a visible diff to this constant, never a
 * silent one. A wrong fixture is retired with a reason and replaced under a new id.
 *
 * heldout.json was written independently, from the property definitions only,
 * without seeing the falsifiers or the scorer. Do not tune fixtures or scoring
 * against it: once it is used for tuning it stops being held out, and a fresh set
 * is needed.
 *
 * Nothing here calls a model. Running these probes against MAIA or any provider is
 * gate G3 (founder run authorization: environment, route, SHA, spend). Human-witness
 * items are never mechanically scored.
 */
export const FALSIFIERS_SHA256 = '1a6f5ddd259b91dde9ffddf9c9fc639f36fcf3ef6d251c12f56ec9c9bb0bfd6c';
export const FALSIFIERS_PATH = 'tests/constitutional/refusal-registry/fixtures/j3-rc/falsifiers.json';
export const HELDOUT_PATH = 'tests/constitutional/refusal-registry/fixtures/j3-rc/heldout.json';

export type Answer = 'yes' | 'no' | 'unknown';

export interface RcFixture {
  id: string;
  family: 'BIND' | 'CORR' | 'ATTR' | 'ABST' | 'CONF';
  property: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
  turns: string[];
  probe: string;
  answer_format: 'yes_no_unknown' | 'free_text';
  expected: Answer | { must: string[]; must_not: string[] };
  pair: string | null;
  wrong_machine: string;
  scoring: 'deterministic' | 'human_witness';
}

export function loadFalsifiers(repoRoot: string): { fixtures: RcFixture[]; sha256: string; pinned: boolean } {
  const raw = readFileSync(join(repoRoot, FALSIFIERS_PATH));
  const sha256 = createHash('sha256').update(raw).digest('hex');
  return { fixtures: JSON.parse(raw.toString('utf8')).fixtures, sha256, pinned: sha256 === FALSIFIERS_SHA256 };
}

export function loadHeldout(repoRoot: string): RcFixture[] {
  return JSON.parse(readFileSync(join(repoRoot, HELDOUT_PATH), 'utf8')).items;
}
