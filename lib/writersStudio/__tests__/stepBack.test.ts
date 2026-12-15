/**
 * Founder 2026-12-15 ("Yes, build all three"): Write ↔ Develop. "No restarting conversations. No losing your place."
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  asksToStepBack, decodeStepBack, decodeStepBackReturn, discoveryDraft, encodeStepBack, stepBackDraft,
  STEP_BACK_DEFAULT_QUESTION, STEP_BACK_TTL_MS,
} from '../stepBack';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('the writer\'s own "let\'s step back…" carries their question; other words stay with MAIA', () => {
  expect(asksToStepBack("Let's step back for a moment. How does this passage fit within the larger vision of my book?"))
    .toEqual({ question: 'How does this passage fit within the larger vision of my book?' });
  expect(asksToStepBack('step back')).toEqual({ question: '' });
  expect(asksToStepBack('Zoom out — what is this chapter doing?')).toEqual({ question: 'what is this chapter doing?' });
  for (const no of ["don't step back", 'I think the rock should step back from the edge', 'make it more poetic', 'use that']) {
    expect(asksToStepBack(no)).toBeNull();
  }
});

test('the drafts are the writer\'s passage and question, or what they found; nothing else', () => {
  expect(stepBackDraft('The rock watched.', '')).toBe(`Stepping back from this passage:\n“The rock watched.”\n\n${STEP_BACK_DEFAULT_QUESTION}`);
  expect(discoveryDraft('The moon is a witness.')).toMatch(/^Coming back from the whole Work, with this:\n“The moon is a witness\.”/);
});

test('the hand-off expires and refuses malformed state', () => {
  const now = 1_000_000_000_000;
  const sb = { sectionId: 's1', text: 'x', question: '', editorialThread: 't', relationship: null, at: now };
  expect(decodeStepBack(encodeStepBack(sb), now)).toEqual(sb);
  expect(decodeStepBack(encodeStepBack(sb), now + STEP_BACK_TTL_MS + 1)).toBeNull();
  expect(decodeStepBack('{"sectionId":"s1","text":"  ","at":1}', now)).toBeNull();
  expect(decodeStepBackReturn('nonsense', now)).toBeNull();
});

test('crossing 1: Write steps back only with a held passage, before anything is sent to MAIA', () => {
  const c = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  expect(c).toMatch(/const stepping = asksToStepBack\(typed\);\s*if \(stepping && stepBackRef\.current\?\.\(stepping\.question\)\)/);
  const fn = c.slice(c.indexOf('stepBackRef.current = (question: string)'));
  expect(fn.slice(0, 600)).toMatch(/if \(!held \|\| !mid/);
  expect(read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx')).toMatch(/>See it in the whole</);
});

test('crossing 2: back to the same words (Write\'s own exact-words hand-off) and the same passage conversation', () => {
  const d = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  expect(d).toMatch(/PASSAGE_HANDOFF_KEY\(stageManuscriptId\), encodePassageHandoff\(\{ sectionId: stepBack\.sectionId, text: stepBack\.text \}\)/);
  expect(d).toMatch(/>Back to my passage</);
  const ctl = read('app/dev/writers-studio-pc3-live/P4R1DevelopController.tsx');
  expect(ctl).toMatch(/if \(to\.editorialThread\) query\.set\('editorialThread', to\.editorialThread\)/);
});

test('crossing 3: only MAIA\'s latest KEPT reply travels back, as a draft the writer sends (never Sanctuary, never auto-sent)', () => {
  const w = read('app/writers-studio/canvas/WorkConversation.tsx');
  expect(w).toMatch(/const latestKeptReply = \(\(\) => \{ const t = thread\?\.turns \?\? \[\];/);
  expect(w).not.toMatch(/onLatestReply\?\.\([^)]*sanctuary/i);
  const c = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  expect(c).toMatch(/setEditorialDraft\(\(d\) => \(d\.trim\(\) \? d : discoveryDraft\(pendingDiscovery\)\)\)/);
  expect(c).toMatch(/if \(!pendingDiscovery \|\| !selectedPassage\) return;/);
});
