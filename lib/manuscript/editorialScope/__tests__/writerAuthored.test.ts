/**
 * Founder ruling 2026-12-17: a replacement made only of the writer's OWN verbatim words is not MAIA rewriting them,
 * so the Light SIZE refusal does not apply. Everything else in the scope law is unchanged.
 */
import fs from 'fs';
import path from 'path';
import { replacementIsWritersOwnWords } from '../writerAuthored';
import { DEFAULT_SCOPE_DECLARATION, judgeProposalScope } from '../contract';

const LOCUS = `These pages are offered for your reflection and are not a substitute for care. Always seek advice from wise elders and trusted professionals who match your sensibilities. Should these pages widen your sense of what is possible, consider that an intended effect and not a side effect of any kind.`;
const THEIRS = 'Side effects may include an expansion of your sense of what is possible in your life and a deepening connection with nature.';
const MESSAGE = `they aren't. what would you suggest? I would say, "${THEIRS}"`;
const WITH_THEIRS = LOCUS.replace('Should these pages widen your sense of what is possible, consider that an intended effect and not a side effect of any kind.', THEIRS);

describe('replacementIsWritersOwnWords', () => {
  it('is true when the changed span is the writer\'s own sentence, verbatim, in this message', () => {
    expect(replacementIsWritersOwnWords(LOCUS, WITH_THEIRS, MESSAGE)).toBe(true);
  });
  it('ignores case, curly quotes and edge punctuation', () => {
    expect(replacementIsWritersOwnWords(LOCUS, WITH_THEIRS, MESSAGE.toLowerCase().replace(/"/g, '“'))).toBe(true);
  });
  it('is false when MAIA\'s own wording is mixed in, even if part of it is the writer\'s', () => {
    const mixed = WITH_THEIRS.replace('connection with nature', 'communion with the living world');
    expect(replacementIsWritersOwnWords(LOCUS, mixed, MESSAGE)).toBe(false);
  });
  it('is false when the writer did not offer those words', () => {
    expect(replacementIsWritersOwnWords(LOCUS, WITH_THEIRS, 'reword the last sentence to be less apologetic')).toBe(false);
  });
  it('is false for a pure deletion, and for a change shorter than three words', () => {
    expect(replacementIsWritersOwnWords(LOCUS, LOCUS.replace(/ Should these.*$/, ''), MESSAGE)).toBe(false);
    expect(replacementIsWritersOwnWords('A fine day.', 'A good day.', 'make it a good day')).toBe(false);
  });
  it('is false when the words are split across the message rather than contiguous', () => {
    expect(replacementIsWritersOwnWords(LOCUS, WITH_THEIRS, 'Side effects may include an expansion, honestly, of your sense of what is possible in your life and a deepening connection with nature.')).toBe(false);
  });
});

describe('the law it sits beside is unchanged', () => {
  it('judgeProposalScope still refuses this very replacement at Light: the exemption lives in the turn, not in the law', () => {
    const v = judgeProposalScope(LOCUS, WITH_THEIRS, DEFAULT_SCOPE_DECLARATION);
    expect(v.ok).toBe(false);
  });
  const turn = fs.readFileSync(path.join(process.cwd(), 'lib/manuscript/editorialRuntime/turn.ts'), 'utf8');
  it('lifts ONLY the two size refusals, never the paragraph-removal permission', () => {
    expect(turn).toMatch(/judged\.reason === 'scope_removes_too_much' \|\| judged\.reason === 'scope_removes_contiguous_passage'/);
    expect(turn).not.toMatch(/scope_removes_paragraphs'\s*\)\s*\?\s*\{ ok: true/);
  });
  it('measures the writer\'s own words against THEIR message only (the durable utterance), and keeps taking the voice measurement', () => {
    expect(turn).toMatch(/replacementIsWritersOwnWords\(\s*invocation\.locusText, admission\.outcome\.proposal\.replacementText, utterance\)/);
    expect(turn).toMatch(/const measure = measureVoiceIntrusion\(/);
    expect(turn).toMatch(/UNFAMILIAR_BOUND\[scope\.latitude\] && !writersOwn/);
  });
});
