/**
 * @jest-environment jsdom
 *
 * Founder 2026-12-14: the quiet writing room is everyone's starting place; what MAIA explains and what is on the screen are
 * separate; only a deliberate act saves a preference; old automatic saves are never read as a choice. Fictional ids only.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_WORKING_STYLE, LEGACY_WORKING_STYLE_STORAGE_KEY, __setWorkingStyleMemberResolver, readWorkingStyle, workingStyleKeyFor, writeWorkingStyle,
} from '../workingStyle';
import {
  LEGACY_PRESENTATION_STORAGE_KEY, __setPresentationMemberResolver, proposePresentationRequest, readStudioPresentation,
} from '../presentationRequests';

const INES = '11111111-1111-4111-8111-111111111111';
const TOMAS = '22222222-2222-4222-8222-222222222222';
let member: string | null = INES;
beforeEach(() => {
  window.localStorage.clear(); member = INES;
  __setWorkingStyleMemberResolver(() => member); __setPresentationMemberResolver(() => member);
});
afterAll(() => { __setWorkingStyleMemberResolver(null); __setPresentationMemberResolver(null); });

it('a returning writer with old Balanced + Guided + Guided values starts in the quiet Studio, and the old values are left alone', () => {
  const style = JSON.stringify({ pace: 'guided', explanation: 'guided' }); const view = JSON.stringify({ depth: 'guided' });
  window.localStorage.setItem(LEGACY_WORKING_STYLE_STORAGE_KEY, style);
  window.localStorage.setItem(`${LEGACY_PRESENTATION_STORAGE_KEY}:${INES}`, view);
  expect(readWorkingStyle()).toEqual(DEFAULT_WORKING_STYLE);
  expect(readStudioPresentation().depth).toBe('focused');
  expect(window.localStorage.getItem(LEGACY_WORKING_STYLE_STORAGE_KEY)).toBe(style);
  expect(window.localStorage.getItem(`${LEGACY_PRESENTATION_STORAGE_KEY}:${INES}`)).toBe(view);
});
it('a deliberate choice is kept for that writer only', () => {
  writeWorkingStyle({ pace: 'intimate', explanation: 'expert' });
  expect(readWorkingStyle().explanation).toBe('expert');
  member = TOMAS; expect(readWorkingStyle()).toEqual(DEFAULT_WORKING_STYLE);
});
it('NEGATIVE: a value without the deliberate mark is not applied, and nobody signed in saves nothing', () => {
  window.localStorage.setItem(workingStyleKeyFor(INES), JSON.stringify({ pace: 'mapped', explanation: 'expert' }));
  expect(readWorkingStyle()).toEqual(DEFAULT_WORKING_STYLE);
  window.localStorage.clear(); member = null;
  writeWorkingStyle({ pace: 'mapped', explanation: 'expert' });
  expect(window.localStorage.length).toBe(0);
});
it('asking for more explanation never changes the screen; asking for tools never changes how MAIA speaks', () => {
  for (const words of ['guide me step by step', 'go deeper', 'use plain language', 'use expert language']) {
    expect(proposePresentationRequest(words)!.depth).toBeNull();
    expect(proposePresentationRequest(words)!.style.pace).toBe(DEFAULT_WORKING_STYLE.pace);
  }
  for (const words of ['show me all the tools', 'show me fewer choices']) {
    const p = proposePresentationRequest(words, { pace: 'guided', explanation: 'deep' })!;
    expect(p.depth).not.toBeNull(); expect(p.style).toEqual({ pace: 'guided', explanation: 'deep' });
  }
});
it('moving through Develop or opening the passage room saves no preference', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), 'app/dev/writers-studio-pc3-live', p), 'utf8');
  const develop = read('P4R1DevelopView.tsx');
  expect(develop.match(/writeStudioPresentation\(/g)).toHaveLength(1);
  expect(develop).not.toMatch(/onClick=\{[^}]*chooseDevelopView/);
  expect(develop).not.toMatch(/onMoreWays=\{[^}]*chooseDevelopView/);
  expect(read('IsolatedEditorialRoom.tsx')).not.toMatch(/useEffect\(\(\) => \{[^]{0,120}writeWorkingStyle\(/);
});
