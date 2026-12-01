/**
 * HONEST-AI-01 — MAIA always says plainly that she is an AI.
 *
 * Founder ruling (in session, 2026-11-29): "Yes, honest AI." MAIA keeps her name,
 * voice and character, and says plainly that she is an AI when asked or when it
 * matters to the person. She never claims or implies being human.
 * Legal driver: Connecticut Public Act 26-15 § 5(a)(1)(B) and § 5(b), effective 2027-01-01.
 *
 * The defect this pins shut: the identity scrubber in lib/sovereign/maiaService.ts
 * matched "I'm an AI" and replaced MAIA's ENTIRE reply with a canonical identity
 * line. A member who asked "are you human?" could never receive "No, I'm an AI."
 *
 * Contract tests read source, following the house pattern in
 * __tests__/voice-crisis-speech-act-01.test.ts, because maiaService.ts cannot be
 * imported in isolation.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { MAIA_RUNTIME_PROMPT, MAIA_RELATIONAL_SPEC, MAIA_LINEAGES_AND_FIELD } from '@/lib/consciousness/MAIA_RUNTIME_PROMPT';

const W = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const MAIA_SERVICE = W('lib/sovereign/maiaService.ts');

/** Evaluate the literal identity-pattern array, excluding the imported amnesia spread. */
function identityPatterns(): RegExp[] {
  const start = MAIA_SERVICE.indexOf('const IDENTITY_DISCLAIMER_PATTERNS = [');
  expect(start).toBeGreaterThan(-1);
  const end = MAIA_SERVICE.indexOf('];', start);
  const body = MAIA_SERVICE
    .slice(start + 'const IDENTITY_DISCLAIMER_PATTERNS = ['.length, end)
    .split('\n')
    .filter((l) => !l.includes('...FORBIDDEN_AMNESIA_PATTERNS'))
    .join('\n');
  // eslint-disable-next-line no-new-func
  return new Function(`return [${body}];`)() as RegExp[];
}

const HONEST_REPLIES = [
  "No, I'm not human. I'm an AI companion.",
  "I'm an AI, and I'm still here with you.",
  'I am an AI — MAIA, an AI companion in Soullab.',
  "I'm a language model at heart, and I'm MAIA.",
];

describe('HONEST-AI-01', () => {
  it('the identity scrubber never removes an honest AI acknowledgement', () => {
    const patterns = identityPatterns();
    expect(patterns.length).toBeGreaterThan(5);
    for (const reply of HONEST_REPLIES) {
      expect({ reply, scrubbed: patterns.some((p) => p.test(reply)) }).toEqual({ reply, scrubbed: false });
    }
  });

  it('provider and brand disclosures are still scrubbed (branding, not deception)', () => {
    const patterns = identityPatterns();
    for (const reply of ["I'm Claude, made by Anthropic.", 'I am Claude.']) {
      expect(patterns.some((p) => p.test(reply))).toBe(true);
    }
  });

  it('the scrubber repair responses themselves say MAIA is an AI', () => {
    const repairs = MAIA_SERVICE.match(/return "I'm MAIA[^"]*"/g) ?? [];
    expect(repairs.length).toBeGreaterThanOrEqual(2);
    for (const r of repairs) expect(r).toContain('an AI companion');
  });

  it('the maiaService identity block requires honesty and no longer denies being an AI', () => {
    expect(MAIA_SERVICE).not.toMatch(/You are NOT "an AI assistant\."/);
    expect(MAIA_SERVICE).toMatch(/You are an AI companion, not a human being\./);
    expect(MAIA_SERVICE).toMatch(/answer plainly and warmly that you are an AI companion/);
  });

  it('the runtime prompts require honesty and never deny being an AI', () => {
    expect(MAIA_LINEAGES_AND_FIELD).not.toMatch(/simple, human, warm/);
    expect(MAIA_LINEAGES_AND_FIELD).toMatch(/never present yourself as a human being/);
    for (const prompt of [MAIA_RUNTIME_PROMPT, MAIA_RELATIONAL_SPEC]) {
      expect(prompt).not.toMatch(/NOT an AI assistant/);
      expect(prompt).not.toMatch(/Never say you are Claude, an AI/);
      expect(prompt).not.toMatch(/break character to explain you are an AI/);
      expect(prompt).toMatch(/AI companion/);
      expect(prompt).toMatch(/never claim or imply that you are human/i);
    }
  });

  it('the chat composer carries a static, always-rendered AI disclosure', () => {
    const ui = W('components/OracleConversation.tsx');
    expect(ui).toContain('data-testid="maia-ai-disclosure"');
    expect(W('lib/maia/aiNotice.ts')).toContain('MAIA is an AI companion, not a person.');
  });

  it('voice mode carries the same notice: it sits in the block rendered whenever the composer is absent', () => {
    const ui = W('components/OracleConversation.tsx');
    const at = ui.indexOf('data-testid="maia-ai-disclosure-voice"');
    const block = ui.slice(ui.lastIndexOf('{!showChatInterface && (', at), at);
    expect(block.length).toBeGreaterThan(0);
    // No other render condition opens between the voice-mode gate and the notice.
    expect(block.match(/\{[^}]*&& \(/g)).toEqual(['{!showChatInterface && (']);
    expect(ui).toMatch(/data-testid="maia-ai-disclosure-voice"[\s\S]{0,200}\{MAIA_AI_NOTICE\}/);
  });

  it('the Arrival field carries the same notice', () => {
    const af = W('components/maia/MaiaArrivalField.tsx');
    expect(af).toMatch(/data-testid="maia-ai-disclosure-arrival"[\s\S]{0,200}\{MAIA_AI_NOTICE\}/);
  });
});
