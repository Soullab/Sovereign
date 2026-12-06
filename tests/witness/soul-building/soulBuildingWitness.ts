/**
 * WS-SOUL-BUILDING-01 · soul-building witness (2026-12-06).
 * Founder authorization: "Authorize witness" (2026-12-06). Owner record #1800.
 *
 *   npx tsx tests/witness/soul-building/soulBuildingWitness.ts <full|editorial> <out.json> [--only=<case-id-prefix>]
 *
 * ⛔ EVIDENCE CLASS: INSTRUCTION-LEVEL, not a runtime witness. Same seam and limits as
 * tests/witness/craft-conventions/conventionWitness.ts: MAIA's real composed editorial rules +
 * a FICTIONAL passage → the editorial model → the reply is recorded. It does not go through the
 * Studio route, the canonical turn, the structured tool, the quote gate or a member's Work.
 * A Studio walk remains owed. One sample per case and depth: not a rate.
 *
 * Arms:
 *   full      — WRITER_ROLE_BOUNDARY (the canonical-turn floor puts it first on every Writer's
 *               Studio turn) + editorialDirective(depth) + responsive length + free-Ask shape.
 *               The closest available approximation of the shipped free-Ask composition.
 *   editorial — the same without WRITER_ROLE_BOUNDARY: the composition the convention witness
 *               uses. Comparing the arms shows what the "offer it plainly" boundary does to the
 *               receive-first cases.
 * Nothing in either arm is changed from canonical text. This file changes no MAIA behaviour.
 */
import fs from 'node:fs';
import { runStructured } from '@/lib/ai/structured/router';
import { editorialDirective, responsiveLengthDirective, type EditorialDepth } from '@/lib/writersStudio/editorialDepth';
import { conversationTurnInstruction } from '@/lib/writersStudio/conversationTurn';
import { WRITER_ROLE_BOUNDARY } from '@/lib/writers-studio/writerRoleBoundary';
import { PASSAGES, CASES, DEPTHS } from './soulBuildingCases';

const MODEL = process.env.MAIA_EDITORIAL_MODEL || 'claude-opus-5';
type Arm = 'full' | 'editorial';

export function system(depth: EditorialDepth, arm: Arm): string {
  return [
    arm === 'full' ? WRITER_ROLE_BOUNDARY.trim() : '',
    'You are MAIA, an editorial companion in a writer\'s studio. Reply to the writer in plain prose.',
    editorialDirective(depth),
    responsiveLengthDirective(depth),
    conversationTurnInstruction(),
  ].filter(Boolean).join('\n\n');
}

async function main() {
  const arm = process.argv[2] as Arm;
  const out = process.argv[3];
  if (!['full', 'editorial'].includes(arm) || !out) throw new Error('usage: <full|editorial> <out.json> [--only=<case-id-prefix>]');
  const only = process.argv.slice(4).find((f) => f.startsWith('--only='))?.slice('--only='.length);
  const cases = only ? CASES.filter((c) => c.id.startsWith(only)) : CASES;
  const results: Record<string, unknown>[] = [];
  for (const c of cases) {
    for (const depth of DEPTHS) {
      const sys = system(depth, arm);
      if ((arm === 'full') !== sys.includes(WRITER_ROLE_BOUNDARY.trim())) throw new Error(`${arm} arm has the wrong role-boundary state`);
      const content = `The passage in view:\n"""\n${PASSAGES[c.passage].text}\n"""\n\n${c.ask}`;
      const r = await runStructured({ model: MODEL, system: sys, messages: [{ role: 'user', content }], maxTokens: 4096 });
      if (!r.ok) throw new Error(`${c.id}/${depth}: ${r.refusal} ${r.detail ?? ''}`);
      const reply = r.result.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
      results.push({ id: c.id, family: c.family, depth, passage: c.passage, ask: c.ask, watch: c.watch,
        stopReason: r.result.stopReason, provider: r.result.provenance.provider, reply });
      process.stdout.write(`${c.id}/${depth[0]} `);
    }
  }
  fs.writeFileSync(out, JSON.stringify({ arm, model: MODEL, canonical: '477081792', ranAt: new Date().toISOString(), results }, null, 2));
  console.log(`\nwrote ${out}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
