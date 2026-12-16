/**
 * ⭐ STANDING FOUNDER RULE (Develop): every capability on the stage is reachable by asking MAIA, as an offer the writer clicks.
 * This test is the acceptance check: an unlisted control fails it; open defects are counted and named, never hidden.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DEVELOP_CAPABILITIES, DEVELOP_ASKABLE_DEFECTS } from '../developAskable';
import { STUDIO_ACTIONS } from '../studioActions';

const ROOT = join(__dirname, '..', '..', '..');
const SOURCES = ['app/dev/writers-studio-pc3-live/DevelopStage.tsx', 'app/writers-studio/canvas/WorkConversation.tsx'];
/* Containers, statuses and read-only displays: not controls. Adding a CONTROL here to dodge the rule defeats it. */
const NOT_CONTROLS = new Set([
  'data-develop-stage', 'data-develop-chapter', 'data-develop-companion', 'data-develop-conversation', 'data-develop-excerpts',
  'data-develop-more-panel', 'data-develop-picked', 'data-develop-plan', 'data-develop-plan-coverage', 'data-develop-plan-decisions-changed',
  'data-develop-plan-event', 'data-develop-plan-note', 'data-develop-she-read',
  'data-chapter-reading', 'data-correction-status', 'data-maia-focus', 'data-maia-refusal', 'data-maia-work-conversation',
  'data-pending-question', 'data-resume', 'data-sanctuary-turn', 'data-sanctuary-turns', 'data-send-mode', 'data-studio-act-status',
  'data-studio-action', 'data-turn', 'data-work-thread', 'data-studio-conversation', 'data-maia-presentation-notice',
  'data-develop-place', 'data-develop-panel-open',
  /* EA walk 2026-11-11: each section of the whole chapter, on the stage and in the lens pane (read-only display) */
  'data-develop-section', 'data-lens-section',
  /* Classified 2026-12-01. Groups that only hold the controls listed in developAskable.ts: */
  'data-start-intent', 'data-composer-starter', 'data-example-level', 'data-keep-words', 'data-correction-offer',
  'data-develop-pass-confirm', 'data-develop-maia-reading-invitation',
  /* Read-only lines and labels (what she read for an answer, a delivery note, a kept or set-aside notice, a conversation's title): */
  'data-answer-read', 'data-answer-receipt', 'data-maia-delivery-note', 'data-keep-words-done', 'data-keep-words-note',
  /* Write's companion column (2026-12-14): a hint line, MAIA's resting line, and the group holding data-resume. */
  'data-composer-hint', 'data-maia-at-rest', 'data-other-conversations',
  'data-example-set-aside', 'data-resume-title', 'data-resume-context', 'data-situated-label',
  /* Complete Develop Experience (2026-12-15): containers and read-only displays of the manuscript-centred stage. */
  'data-develop-scale-bar', 'data-develop-whole', 'data-develop-passage-scale', 'data-develop-held-in-place', 'data-here',
  'data-lens-chapter', 'data-maia-thinking', 'data-opening-kept-line', 'data-example-written-for', 'data-offer-not-placed',
]);

it('every control on the Develop stage and in its conversation is classified against the rule', () => {
  const listed = new Set(DEVELOP_CAPABILITIES.flatMap((c) => c.controls));
  const found = new Set<string>();
  for (const f of SOURCES) for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(/\b(data-[a-z][a-z-]*)[=\s>]/g)) found.add(m[1]!);
  const unclassified = [...found].filter((a) => !listed.has(a) && !NOT_CONTROLS.has(a)).sort();
  expect(unclassified).toEqual([]);
});

it('every offer named is a real Work-conversation action', () => {
  for (const c of DEVELOP_CAPABILITIES) {
    if (c.reach.kind !== 'offer') continue;
    const a = STUDIO_ACTIONS.find((x) => x.id === (c.reach as { action: string }).action);
    expect(a?.surfaces).toContain('work-conversation');
  }
});

it('no open defects: every capability is reachable by asking MAIA (14 recorded 2026-11-09, all closed the same day)', () => {
  expect(DEVELOP_ASKABLE_DEFECTS.map((d) => d.key)).toEqual([]);
});

it('an exemption is a named founder ruling, never a convenience: exactly the acts of authorship ruled exempt', () => {
  const exempt = DEVELOP_CAPABILITIES.filter((c) => c.reach.kind === 'authorship');
  expect(exempt.map((c) => c.key)).toEqual(['delete-kept-conversation', 'keep-my-words']); // adding one here without a ruling fails this line (2026-12-15: delete-kept-conversation ruled exempt)
  for (const c of exempt) expect((c.reach as { ruling: string }).ruling).toMatch(/Founder ruling \d{4}-\d{2}-\d{2}/);
});

it('a doorway (More) is lawful only while nothing behind it is a defect', () => {
  const doors = DEVELOP_CAPABILITIES.filter((c) => c.reach.kind === 'doorway');
  expect(doors.length === 0 || DEVELOP_ASKABLE_DEFECTS.length === 0).toBe(true);
});
