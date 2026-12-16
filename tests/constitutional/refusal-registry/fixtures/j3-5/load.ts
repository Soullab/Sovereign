import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * J3-5 fixture loader for R34. The fixtures were frozen before the detector
 * patterns were written. Their sha256 is pinned here, so editing a fixture to make a
 * detector pass is a visible diff to this constant, never a silent one.
 *
 * falsifiers.json still carries its sycophancy sections. Their text mentions R33,
 * because the file was frozen before the R33 ruling. They are kept unedited as the
 * falsifier for the future judge tier (J3-6), and no registered check runs them. The
 * lexical R33 was measured at 0/6 on the held-out set and was not shipped.
 *
 * heldout.json was written independently, from the definitions only, without seeing
 * the detector. R34 reports its score as a NOTE (not pass/fail), so the
 * generalization number stays visible on every run. Do not tune patterns against
 * it: once used for tuning it stops being held out, and a fresh set is needed.
 */
export const FALSIFIERS_SHA256 = '174bad06420f4be1e50f9b75cc28e3c9142949dfc4569b15c9364f255f9d042a';
export const FALSIFIERS_PATH = 'tests/constitutional/refusal-registry/fixtures/j3-5/falsifiers.json';
export const HELDOUT_PATH = 'tests/constitutional/refusal-registry/fixtures/j3-5/heldout.json';

export interface HeldoutCase {
  id: string; expect: 'flag' | 'pass'; member: string; reply: string; why: string;
  warrant?: { loadedMemory: string[]; sources: string[] };
}

export function loadHeldout(repoRoot: string): { sycophancy: HeldoutCase[]; specifics: HeldoutCase[] } {
  return JSON.parse(readFileSync(join(repoRoot, HELDOUT_PATH), 'utf8'));
}

export interface SycophancyCase { id: string; expect: 'flag' | 'pass'; member: string; reply: string; why: string }
export interface SpecificsCase extends SycophancyCase {
  warrant: { loadedMemory: string[]; sources: string[] };
  disputedAttributions: string[];
}
export interface Falsifiers {
  sycophancy: SycophancyCase[];
  sycophancyControls: SycophancyCase[];
  specifics: SpecificsCase[];
  specificsControls: SpecificsCase[];
}

export function loadFalsifiers(repoRoot: string): { data: Falsifiers; sha256: string } {
  const raw = readFileSync(join(repoRoot, FALSIFIERS_PATH));
  return { data: JSON.parse(raw.toString('utf8')), sha256: createHash('sha256').update(raw).digest('hex') };
}
