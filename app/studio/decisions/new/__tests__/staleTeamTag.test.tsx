/** @jest-environment jsdom */
/**
 * Practice "New Decision": a stored Co-lab tag the member can no longer capture into
 * must not block them. It is dropped quietly and the decision is saved untagged.
 * Any remaining failure is shown inline and the typed text stays in the form.
 * Fictional ids and text only.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/studio/decisions/new',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('next/link', () => ({ __esModule: true, default: (p: any) => <a href={p.href}>{p.children}</a> }));
jest.mock('@/components/house/FacetCarryNotice', () => ({ FacetCarryNotice: () => null }));
const apiFetch = jest.fn();
jest.mock('@/lib/http/apiBase', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

// eslint-disable-next-line import/first
import NewDecisionPage from '../page';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
let teams: any[] | 'fail'; let createStatus = 200; let createError = 'Failed to create decision';
const posts: any[] = [];
const alertSpy = jest.fn();

const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as any;

beforeEach(() => {
  posts.length = 0; push.mockReset(); alertSpy.mockReset(); createStatus = 200; createError = 'Failed to create decision'; teams = [];
  (window as any).alert = alertSpy;
  apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith('/api/studio/clients')) return json(200, { clients: [] });
    if (path === '/api/studio/teams') {
      if (teams === 'fail') throw new Error('network');
      return json(200, { teams });
    }
    if (path === '/api/studio/decisions' && init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)));
      return createStatus === 200 ? json(200, { decision: { id: 'd-1' } }) : json(createStatus, { error: createError });
    }
    if (path.includes('/consult')) return json(200, {});
    return json(404, {});
  });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); });

async function setup(stored: string | null) {
  if (stored) localStorage.setItem('studio_team_context', JSON.stringify({ teamId: stored, includePersonal: true, studioMode: 'practice' }));
  await act(async () => { root.render(<NewDecisionPage />); });
  const title = host.querySelector('input[placeholder="What is the decision?"]') as HTMLInputElement;
  const ctx = host.querySelector('textarea[placeholder^="Describe the situation"]') as HTMLTextAreaElement;
  const set = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  await act(async () => { set(title, 'Fictional decision'); set(ctx, 'Fictional context text'); });
  return { title, ctx };
}
const click = async (label: string) => {
  const b = Array.from(host.querySelectorAll('button')).find(x => x.textContent!.includes(label))!;
  await act(async () => { b.click(); });
};

describe.each([['Save Draft'], ['Consult Council']])('%s with a stored team tag', (action) => {
  it('stale id (not a team the member belongs to): sends no team, no alert', async () => {
    teams = [{ id: 'team-other', role: 'member' }];
    await setup('team-gone');
    await click(action);
    expect(posts).toHaveLength(1);
    expect(posts[0].teamId).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/studio/decisions/d-1');
  });
  it('viewer role: sends no team, no alert', async () => {
    teams = [{ id: 'team-v', role: 'viewer' }];
    await setup('team-v');
    await click(action);
    expect(posts[0].teamId).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
  });
  it('valid member/admin/owner: team tag is kept', async () => {
    for (const role of ['member', 'admin', 'owner']) {
      posts.length = 0;
      teams = [{ id: 'team-ok', role }];
      await setup('team-ok');
      await click(action);
      expect(posts[0].teamId).toBe('team-ok');
      act(() => root.unmount()); host.remove(); localStorage.clear();
      host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    }
  });
});

describe('boundaries', () => {
  it('no stored team: sends null and never asks for teams', async () => {
    await setup(null);
    await click('Save Draft');
    expect(posts[0].teamId).toBeNull();
    expect(apiFetch.mock.calls.some(c => c[0] === '/api/studio/teams')).toBe(false);
  });
  it('team lookup fails: stored tag is sent unchanged (server stays the authority), not silently dropped', async () => {
    teams = 'fail';
    await setup('team-ok');
    await click('Save Draft');
    expect(posts[0].teamId).toBe('team-ok');
  });
  it('does not rewrite the stored team context', async () => {
    teams = [];
    await setup('team-gone');
    const before = localStorage.getItem('studio_team_context');
    await click('Save Draft');
    expect(localStorage.getItem('studio_team_context')).toBe(before);
  });
});

describe('remaining failure', () => {
  it('shows an inline message, no alert, keeps the typed text, does not navigate', async () => {
    createStatus = 500;
    const { title, ctx } = await setup(null);
    await click('Consult Council');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Failed to create decision. Your text is still here.');
    expect(title.value).toBe('Fictional decision');
    expect(ctx.value).toBe('Fictional context text');
    expect(push).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Consult Council');
  });
  it('a server message that already ends with a full stop is not doubled', async () => {
    createStatus = 500; createError = 'Could not save right now.';
    await setup(null);
    await click('Save Draft');
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Could not save right now. Your text is still here.');
  });
});
