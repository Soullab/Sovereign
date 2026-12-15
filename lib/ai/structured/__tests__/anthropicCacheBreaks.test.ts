import { anthropicSystem, toAnthropicParams } from '../anthropicStructuredAdapter';

describe('prompt caching at the structured seam (founder 2026-12-15, "caching first")', () => {
  const system = 'STANDING RULES. --- THE WORK --- the book text. CONTINUITY now.';
  test('no breaks: the system prompt goes up exactly as before, a plain string', () => {
    expect(toAnthropicParams({ model: 'm', maxTokens: 10, system, messages: [] }).system).toBe(system);
  });
  test('valid breaks: blocks join back to exactly the same text, each block before a break is cacheable', () => {
    const a = system.indexOf('--- THE WORK');
    const b = system.indexOf(' CONTINUITY');
    const blocks = anthropicSystem(system, [a, b]) as Array<{ text: string; cache_control?: unknown }>;
    expect(blocks.map((x) => x.text).join('')).toBe(system);
    expect(blocks).toHaveLength(3);
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(blocks[1].cache_control).toEqual({ type: 'ephemeral' });
    expect(blocks[2].cache_control).toBeUndefined();
  });
  test('out-of-range, unordered or too many breaks change nothing', () => {
    expect(anthropicSystem(system, [0])).toBe(system);
    expect(anthropicSystem(system, [system.length])).toBe(system);
    expect(anthropicSystem(system, [20, 10])).toBe(system);
    expect(anthropicSystem(system, [5, 10, 15])).toBe(system);
  });
});
