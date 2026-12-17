/**
 * Walk A 2026-12-17: the writer offered their own sentence in quotes, refined it in talk, said "Use that", and nothing
 * was placed because no version existed. "Use that" now places the writer's own quoted wording ("Save automatically").
 */
import fs from 'fs';
import path from 'path';
import { latestOwnOfferedWording, offeredWordingFor } from '@/lib/writersStudio/ownOfferedWording';

const HELD = 'The harbour woke slowly, and the salt on the rails caught the first light before anyone spoke.';
const OWN = 'The harbour stirred, and the salt on the rails caught the first light before anyone spoke.';

describe('the writer\'s own offered wording', () => {
  it('finds a quoted rewrite of the held passage, exactly as written (straight or curly quotes)', () => {
    expect(offeredWordingFor(`What if it read like this: "${OWN}"`, HELD)).toBe(OWN);
    expect(offeredWordingFor(`I would say “${OWN}”`, HELD)).toBe(OWN);
  });

  it('⛔ a quote of someone else\'s line, a short quote, or the passage unchanged is not offered wording', () => {
    expect(offeredWordingFor('Like Woolf said, "the mind is a strange thing indeed"', HELD)).toBeNull();
    expect(offeredWordingFor('Maybe just "stirred" there?', HELD)).toBeNull();
    expect(offeredWordingFor(`Keep it as "${HELD}"`, HELD)).toBeNull();
    expect(offeredWordingFor('Could it be a touch quieter?', HELD)).toBeNull();
  });

  it('walk A: own wording, then talk without a version → "Use that" means the writer\'s wording', () => {
    const turns = [
      { speaker: 'author' as const, body: `What if it read like this: "${OWN}"` },
      { speaker: 'maia' as const, body: 'What you gain is pace…', adjunct: null },
      { speaker: 'author' as const, body: 'I like that, but could it be a touch quieter?' },
      { speaker: 'maia' as const, body: 'Fewer words, or less of your hand showing?', adjunct: null },
    ];
    expect(latestOwnOfferedWording(turns, HELD)).toBe(OWN);
  });

  it('⛔ once MAIA has offered a version since, that version is "that", not the writer\'s earlier quote', () => {
    const turns = [
      { speaker: 'author' as const, body: `What if it read like this: "${OWN}"` },
      { speaker: 'maia' as const, body: 'One small option.', adjunct: { kind: 'version', id: 'v1' } },
    ];
    expect(latestOwnOfferedWording(turns, HELD)).toBeNull();
  });

  it('the Talk line tries the writer\'s newer own wording first, then the room\'s version, through the "Use my version" act', () => {
    const c = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx'), 'utf8');
    const room = c.indexOf('if (plainSpoken && useByWordsRef.current?.(typed))');
    const own = c.indexOf('if (plainSpoken && useOwnWordingRef.current?.(typed))');
    expect(room).toBeGreaterThan(-1);
    expect(own).toBeGreaterThan(-1);
    expect(own).toBeLessThan(room);
    const handler = c.slice(c.indexOf('useOwnWordingRef.current = (typed: string): boolean => {'), c.indexOf('const openWorkspace = useCallback('));
    expect(handler).toContain('if (!asksToUseExample(typed)');
    expect(handler).toContain('void useVersionNow({');
    expect(handler).toContain('text: own');
  });
});
