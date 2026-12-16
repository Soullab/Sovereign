/**
 * A standing Sanctuary default must be written where the system reads it.
 *
 * THE DEFECT, and it is why this file exists.
 * Account Settings offered "Sanctuary Mode Default", promising "Ephemeral
 * sessions — no conversations, journals, transcripts, or audio saved". The
 * switch wrote `localStorage.maia_sanctuary_default`, which was read back ONLY
 * by `getConsentSummary()` in the same module. Nothing in the system was told.
 *
 * Meanwhile the account default that IS enforced sat beside it:
 * `member_settings.default_memory_mode`, read by
 * `lib/sanctuary/studioPosture.ts`, `lib/writersStudio/studio/passRun.ts` and
 * `lib/writersStudio/maiaMeter.ts`. So the control wrote the wrong store while a
 * correctly-enforcing one existed — worse than inert.
 *
 * Sanctuary carries a canon absolute-boundary clause, which is what makes a
 * control that promises non-retention and delivers none the gravest defect on
 * this surface rather than a cosmetic one.
 *
 * WHAT THIS PROVES: the switch writes `defaultMemoryMode` through the governed
 * settings route, reads its state from the server, and does not claim to govern
 * surfaces that never read it.
 * WHAT IT DOES NOT PROVE: that Sanctuary is complete, or that conversations,
 * journals or recordings honour any standing default. They do not — that is why
 * the copy no longer says so.
 */
import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

const root = (rel: string) => path.resolve(__dirname, '../../..', rel);
const stripped = (rel: string) =>
  readFileSync(root(rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

const SETTINGS = stripped('components/account/AccountSettings.tsx');

describe('the switch writes the store that is actually enforced', () => {
  it('sends defaultMemoryMode to the governed settings route', () => {
    expect(SETTINGS).toMatch(/defaultMemoryMode:\s*enabled\s*\?\s*'sanctuary'\s*:\s*'continuity'/);
  });

  it('no longer writes the flag nothing reads', () => {
    expect(SETTINGS).not.toMatch(/setSanctuaryDefault\(/);
    expect(SETTINGS).not.toMatch(/maia_sanctuary_default/);
  });

  it('reads its state from the server, not from local consent', () => {
    expect(SETTINGS).toMatch(/settingsData\.defaultMemoryMode === 'sanctuary'/);
    expect(SETTINGS).not.toMatch(/consentSummary\?\.sanctuaryDefault/);
  });

  it('does not leave the switch showing a setting the server refused', () => {
    // On a failed PUT the optimistic state is rolled back.
    expect(SETTINGS).toMatch(/setSanctuaryDefaultState\(previous\)/);
  });
});

describe('the copy claims only what the setting governs', () => {
  const raw = readFileSync(root('components/account/AccountSettings.tsx'), 'utf8');

  it('no longer promises that conversations, journals and audio are not saved', () => {
    expect(raw).not.toMatch(/no conversations, journals, transcripts, or audio saved/);
  });

  it('names Writer&apos;s Studio, the surface that reads the setting', () => {
    expect(raw).toMatch(/Sanctuary by default in Writer/);
  });

  it('says plainly that it does not govern conversations or recordings', () => {
    expect(raw).toMatch(/does not\s*\n?\s*change conversations, journals or recordings/);
  });
});

describe('the wrong-store setter cannot be used again', () => {
  it('throws, and names the store that is enforced', async () => {
    const mod = await import('@/lib/storage/sovereign');
    expect(() => mod.setSanctuaryDefault(true)).toThrow(/defaultMemoryMode/);
  });
});

describe('the enforced readers still read the enforced column', () => {
  // If a refactor moves the account default elsewhere, the switch above would go
  // back to writing a store nobody reads. These pin the other end.
  for (const rel of [
    'lib/sanctuary/studioPosture.ts',
    'lib/writersStudio/studio/passRun.ts',
    'lib/writersStudio/maiaMeter.ts',
  ]) {
    it(`${rel} reads default_memory_mode`, () => {
      expect(readFileSync(root(rel), 'utf8')).toMatch(/default_memory_mode/);
    });
  }
});
