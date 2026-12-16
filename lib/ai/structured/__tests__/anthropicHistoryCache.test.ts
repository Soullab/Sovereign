/* Founder ruling 2026-12-15 ("Yes, allow it"): the seam marks the last message cacheable only when a request carries earlier
   turns. A single-message request goes up the wire exactly as before. */
import { anthropicMessages, toAnthropicParams } from '../anthropicStructuredAdapter';

describe('conversation history is cached; single-message calls are unchanged', () => {
  it('a single-message request is byte-for-byte what it was', () => {
    expect(anthropicMessages([{ role: 'user', content: 'Read this chapter.' }])).toEqual([{ role: 'user', content: 'Read this chapter.' }]);
    const p = toAnthropicParams({ model: 'm', maxTokens: 10, system: 's', messages: [{ role: 'user', content: 'Read this chapter.' }] } as never);
    expect(JSON.stringify(p.messages)).toBe(JSON.stringify([{ role: 'user', content: 'Read this chapter.' }]));
    expect(JSON.stringify(p)).not.toContain('cache_control');
  });

  it('with earlier turns, only the last message is marked, and every word is kept', () => {
    const out = anthropicMessages([
      { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' },
    ]);
    expect(out[0]).toEqual({ role: 'user', content: 'a' });
    expect(out[1]).toEqual({ role: 'assistant', content: 'b' });
    expect(out[2]).toEqual({ role: 'user', content: [{ type: 'text', text: 'c', cache_control: { type: 'ephemeral' } }] });
    expect(JSON.stringify(out).match(/cache_control/g)).toHaveLength(1);
  });

  it('block content keeps its blocks; the marker goes on the last one without mutating the caller', () => {
    const blocks = [{ type: 'tool_result', tool_use_id: 't', content: 'x' }, { type: 'text', text: 'y' }];
    const input = [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'r' }, { role: 'user', content: blocks }];
    const out = anthropicMessages(input as never);
    expect(out[2].content).toEqual([blocks[0], { ...blocks[1], cache_control: { type: 'ephemeral' } }]);
    expect(blocks[1]).toEqual({ type: 'text', text: 'y' });
  });
});
