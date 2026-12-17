/**
 * Founder 2026-12-15 (walk): "I want options… a reframe, rewrite, writing option and much more… dive into the nature of
 * the topic… ask me questions." And: "Explicit creative requests should not be constrained by default editing preferences."
 */
import fs from 'node:fs';
import path from 'node:path';
import { passageRangeInstruction, sequenceInstruction } from '../sequence';
import { latitudeInstruction } from '../contract';
import { DEFAULT_SCOPE_DECLARATION } from '../contract';

test('when invited into a passage MAIA brings range: reframe, the subject, versions marked as examples, questions', () => {
  const r = passageRangeInstruction();
  expect(r).toMatch(/a reframe/);
  expect(r).toMatch(/the nature of its subject/);
  expect(r).toMatch(/alternative versions when they ask for alternatives[\s\S]*"An example, not your words:"/);
  // Founder 2026-12-15: no formula; her judgment shapes each reply.
  expect(r).toMatch(/not a formula, shape your reply/);
  expect(r).not.toMatch(/two or three|one or two/);
  expect(r).toMatch(/a real question, only when one arises/);
  expect(r).toMatch(/Nothing you write reaches their page by your hand/);
});

test('proactive when entrusted: one inspired possibility unasked, only when true, never forced', () => {
  const r = passageRangeInstruction();
  expect(r).toMatch(/do not wait for them to direct every movement/);
  expect(r).toMatch(/a phrase, an image, a connection, a poetic turn\), offer it, one, beside whatever you say/);
  expect(r).toMatch(/if nothing true arrives, do not force one/);
});

test('the first-exchange gate holds the page, not ideas in the reply', () => {
  const g = sequenceInstruction(true)!;
  expect(g).toMatch(/`reply_with_proposal` is not available/);
  expect(g).toMatch(/You may still show a possibility inside your reply/);
  expect(g).not.toMatch(/they will ask for it if they want it/);
});

test('an asked-for rewrite is never shrunk to the editing setting, and no detour to settings', () => {
  const l = latitudeInstruction(DEFAULT_SCOPE_DECLARATION);
  expect(l).toMatch(/never shrink it to fit this setting/);
  expect(l).toMatch(/the Studio asks them first whether to see it/);
  expect(l).not.toMatch(/Preferences/);
  expect(l).not.toMatch(/instead of proposing it/);
});

test('the range is wired into the passage turn, and never on a Work that keeps every sentence the writer\'s', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'lib/manuscript/editorialRuntime/turn.ts'), 'utf8');
  expect(src).toMatch(/!workPaused && !workPath && !workProgramUncertain && !input\.teachingAnchor \? passageRangeInstruction\(\) : ''/);

});

test('a writer asking for judgment, or saying yes, is offered an option rather than another question (founder walk 2026-12-15)', () => {
    const text = passageRangeInstruction();
    expect(text).toContain('contribute rather than ask another question');
    expect(text).toContain('Not every observation needs a rewrite.');
    expect(text).toContain('If you had offered two directions and they say "yes", take both');
    expect(text).toContain('Do not ask them to choose again before they have seen something.');
  });
