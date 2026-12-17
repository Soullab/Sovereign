/**
 * The old global "Ask Jeeves" library routes are closed (founder, 2026-12-17).
 * On live e7530da69 these answered 200 without sign-in and ask-jeeves could send text to Kimi.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

// A closed route must not even load the service that talks to the database or to Kimi.
jest.mock('@/lib/library/LibraryService', () => { throw new Error('LibraryService must not be loaded by a closed route'); });
jest.mock('@/lib/ai/kimiClient', () => { throw new Error('kimiClient must not be loaded by a closed route'); });

import { GET as askGet, POST as askPost } from '@/app/api/library/ask-jeeves/route';
import { GET as statsGet, POST as statsPost } from '@/app/api/library/stats/route';
import { GET as searchGet, POST as searchPost } from '@/app/api/library/search/route';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

describe('old global library routes are closed', () => {
  it.each([
    ['ask-jeeves GET', askGet], ['ask-jeeves POST', askPost],
    ['stats GET', statsGet], ['stats POST', statsPost],
    ['search GET', searchGet], ['search POST', searchPost],
  ])('%s answers 410 and holds nothing', async (_name, handler) => {
    const res = await (handler as () => Promise<Response>)();
    expect(res.status).toBe(410);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['error']);
  });

  it('the page is closed and nothing links to it', () => {
    expect(read('app/maia/library/page.tsx')).toContain('notFound()');
    for (const f of ['components/SacredLabDrawer.tsx', 'components/ui/SacredLabDrawer.tsx', 'components/maia/panels/WisdomPanel.tsx']) {
      expect(read(f)).not.toMatch(/['"`]\/maia\/library['"`]/);
    }
  });

  it('the closed routes never reach Kimi or the library service', () => {
    for (const r of ['ask-jeeves', 'stats', 'search']) {
      const src = read(`app/api/library/${r}/route.ts`);
      expect(src).not.toMatch(/kimi|LibraryService/i);
    }
  });
});
