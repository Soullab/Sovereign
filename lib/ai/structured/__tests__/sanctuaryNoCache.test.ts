/* Founder ruling 2026-12-15 ("Yes, skip caching"): a Sanctuary request carries no cache marker of any kind. */
import fs from 'fs';
import path from 'path';
import { toAnthropicParams } from '../anthropicStructuredAdapter';

const base = {
  model: 'm', maxTokens: 10, system: 'AAAA stable BBBB work CCCC rest',
  cacheBreaks: [5, 16],
  messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }],
};

describe('Sanctuary requests are never cached at the provider', () => {
  it('with noCache, no cache_control appears anywhere — not on the system, not on any message', () => {
    const p = toAnthropicParams({ ...base, noCache: true } as never);
    expect(JSON.stringify(p)).not.toContain('cache_control');
    expect(p.system).toBe(base.system);
    expect(p.messages).toEqual(base.messages);
  });
  it('caching is opt-in (founder ruling "Yes, make it default"): absent, nothing is marked', () => {
    expect(JSON.stringify(toAnthropicParams(base as never))).not.toContain('cache_control');
    expect(JSON.stringify(toAnthropicParams({ ...base, providerCache: false } as never))).not.toContain('cache_control');
  });
  it('an opted-in ordinary request carries the system breaks and the history marker', () => {
    const p = toAnthropicParams({ ...base, providerCache: true } as never);
    expect(JSON.stringify(p).match(/cache_control/g)).toHaveLength(3);
    expect(JSON.stringify(toAnthropicParams({ ...base, providerCache: true, noCache: false } as never))).toBe(JSON.stringify(p));
  });
  it('noCache wins over an opt-in', () => {
    expect(JSON.stringify(toAnthropicParams({ ...base, providerCache: true, noCache: true } as never))).not.toContain('cache_control');
  });
  it('every Studio caller that knows its posture sends noCache in Sanctuary, and the metered path fails safe', () => {
    const root = process.cwd();
    const ask = fs.readFileSync(path.join(root, 'lib/manuscript/ask/askReader.ts'), 'utf8');
    expect(ask).toMatch(/const cacheOk = opts\.providerCache === true && \(ctx as \{ sanctuary\?: boolean \}\)\.sanctuary !== true;/);
    expect(ask).toMatch(/\.\.\.\(cacheOk && ctx\.kind === 'work' \? \{ cacheBreaks:/);
    expect(ask).toMatch(/\.\.\.\(cacheOk \? \{ providerCache: true \} : \{ noCache: true \}\)/);
    /* Every route that calls askMaia says whether the turn is DECLARED ordinary; nothing else may turn caching on. */
    const routes: Array<[string, RegExp]> = [
      ['app/api/sovereign/manuscripts/[id]/ask/route.ts', /\{ providerCache: postureDeclared && !turnPosture\.sanctuary \}/],
      ['app/api/sovereign/manuscripts/[id]/ask/route.ts', /askMaia\(workCtx, workHistory, question, \{ providerCache: storing \}\)/],
      ['app/api/sovereign/writers-studio/arrival/route.ts', /\{ providerCache: posture\.declared && posture\.sanctuary === false \}/],
      ['app/api/sovereign/living-works/[id]/ask/route.ts', /\{ providerCache: storing \}/],
    ];
    for (const [f, re] of routes) expect(fs.readFileSync(path.join(root, f), 'utf8')).toMatch(re);
    const turn = fs.readFileSync(path.join(root, 'lib/manuscript/editorialRuntime/turn.ts'), 'utf8');
    expect(turn).toMatch(/\.\.\.\(input\.sanctuary \? \{ noCache: true \} : \{\}\)/);
    const metered = fs.readFileSync(path.join(root, 'lib/writersStudio/meteredStructured.ts'), 'utf8');
    expect(metered).toMatch(/request\.noCache === true \|\| maiaMeterSanctuaryNotRuledOut\(\) \? \{ \.\.\.request, noCache: true \}/);
    expect(metered).toMatch(/await seamRunStructured\(req\)/);
  });
});
