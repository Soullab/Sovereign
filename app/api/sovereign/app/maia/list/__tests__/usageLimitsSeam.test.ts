import fs from 'node:fs';
import path from 'node:path';

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');
const LIST = read('app/api/sovereign/app/maia/list/route.ts');
const VOICE = read('app/api/sovereign/app/maia/voice/route.ts');

const usage = '// USAGE-LIMITS-01 — per-member usage limits: post-F1 and crisis assessment,';
const f1 = '// 🧱 TURN ACCEPTANCE BOUNDARY (F1 — durable turn acceptance)';
const crisis = 'const crisisAssessment = assessCrisisWithCheckIn(';
const referral = 'if (crisisAssessment.tier === \'clear\') safetyReferral = referralFor(crisisAssessment);';
const tii = '// TII-03 — PURE COMMAND ACCEPTANCE: post-F1, pre-O8/F2/cognition.';
const o8 = '// O8R4 — EXPLICIT CAPABILITY INQUIRY: text-only, post-F1 / pre-F2.';

function slice(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`INVALID_SLICE:${start}→${end}`);
  return source.slice(a, b);
}

describe('USAGE-LIMITS-01 on the MAIA conversation route', () => {
  it('runs once, after F1 durability, the crisis referral and command-only exit, before O8', () => {
    expect(LIST.split(usage).length - 1).toBe(1);
    const at = LIST.indexOf(usage);
    expect(at).toBeGreaterThan(LIST.indexOf(f1));
    expect(at).toBeGreaterThan(LIST.indexOf(referral));
    expect(at).toBeGreaterThan(LIST.indexOf(crisis));
    expect(at).toBeGreaterThan(LIST.indexOf(tii));
    expect(LIST.indexOf(o8)).toBeGreaterThan(at);
  });

  it('decides before every model call', () => {
    const at = LIST.indexOf(usage);
    const handler = LIST.indexOf('export async function POST(');
    const calls = [...LIST.matchAll(/getMaiaResponse\(\{/g)].map((m) => m.index!);
    expect(calls.length).toBeGreaterThan(0);
    for (const i of calls) {
      expect(i).toBeGreaterThan(handler);
      expect(i).toBeGreaterThan(at);
    }
  });

  it('pauses calmly (200 with MAIA words), keeps the crisis referral, writes no assistant turn', () => {
    const block = slice(LIST, usage, o8);
    expect(block).toContain('checkMaiaTurnAllowance({');
    expect(block).toContain("surface: 'text'");
    expect(block).toContain('currentTurnCounted: memberTurnDurable');
    expect(block).toContain('maiaMessageWithinLimit(message, usageMode)');
    expect(block).toContain('...(safetyReferral ? { safetyReferral } : {})');
    expect(block).toMatch(/allowance\.retryAfterSeconds \},\s*200,/);
    expect(block).toMatch(/MAIA_LIMIT_MESSAGES\.length, \{ kind: 'length' \}, 200\)/);
    expect(block).not.toMatch(/,\s*4\d\d\)/);
    expect(block).toContain("clearCrisis: crisisAssessment.tier === 'clear'");
    expect(block).toContain('(meta as any)?.voiceSettings?.mode');
    for (const forbidden of ["role: 'assistant'", 'TurnsStore', 'getMaiaResponse(', 'getMemberTier', 'tier:']) {
      expect(block).not.toContain(forbidden);
    }
  });

  it('logs only the kind of pause, never content', () => {
    const block = slice(LIST, usage, o8);
    const logs = block.match(/console\.\w+\([^;]*;/g) ?? [];
    expect(logs.length).toBe(1);
    expect(logs[0]).not.toMatch(/message|memberId|userId/);
  });
});

describe('USAGE-LIMITS-01 on the MAIA voice route', () => {
  it('resolves a verified member and checks the shared allowance before synthesis', () => {
    const synth = VOICE.indexOf('await synthesizeMaiaVoice(');
    for (const step of ['getMemberIdFromRequest(req)', 'maiaVoiceTextWithinLimit(body.text)', 'checkMaiaTurnAllowance({ memberId, surface: "voice" })']) {
      const at = VOICE.indexOf(step);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(synth);
    }
  });

  it('never logs or stores the reply text in the limit path', () => {
    const block = slice(VOICE, '// USAGE-LIMITS-01', 'const format = body.format');
    expect(block).not.toMatch(/console\./);
    expect(block).not.toContain('query(');
  });
});
