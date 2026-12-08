/** @jest-environment jsdom */
/**
 * #1819 — /signout ends the server session (POST /api/members/signout, the same
 * revoke the /maia and account-menu sign-outs use) and removes this account's
 * cached conversations (`maia_conversation_*`) from the device. clearAuthState
 * removes those caches too, so every sign-out path agrees.
 *
 * The real page is mounted; only the network call and the router are replaced.
 */
const replace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
jest.mock('@/lib/http/apiBase', () => {
  const actual = jest.requireActual('@/lib/http/apiBase');
  return { ...actual, apiFetch: jest.fn(async () => new Response('{"success":true}', { status: 200 })) };
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { apiFetch, clearAuthState } from '@/lib/http/apiBase';
import SignOutPage from '../page';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = apiFetch as jest.Mock;
let container: HTMLDivElement;
let root: Root;

function seed() {
  localStorage.clear();
  localStorage.setItem('beta_user', '{"id":"m"}');
  localStorage.setItem('memberId', 'm');
  localStorage.setItem('maia_session_token', 't');
  localStorage.setItem('maia_conversation_s-1', '[{"role":"user","text":"x"}]');
  localStorage.setItem('maia_conversation_s-2', '[]');
  localStorage.setItem('selected_voice', 'aria'); // a device preference, not account data
}

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
beforeEach(() => {
  seed();
  replace.mockClear();
  fetchMock.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mountAndSettle() {
  await act(async () => {
    root.render(React.createElement(SignOutPage));
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe('/signout (#1819)', () => {
  it('revokes the server session through POST /api/members/signout', async () => {
    await mountAndSettle();
    expect(fetchMock).toHaveBeenCalledWith('/api/members/signout', expect.objectContaining({ method: 'POST' }));
  });

  it('removes the cached conversations and the sign-in record, keeps device preferences', async () => {
    await mountAndSettle();
    expect(localStorage.getItem('maia_conversation_s-1')).toBeNull();
    expect(localStorage.getItem('maia_conversation_s-2')).toBeNull();
    expect(localStorage.getItem('beta_user')).toBeNull();
    expect(localStorage.getItem('memberId')).toBeNull();
    expect(localStorage.getItem('maia_session_token')).toBeNull();
    expect(localStorage.getItem('selected_voice')).toBe('aria');
  });

  it('redirects to sign-in after the revoke call', async () => {
    await mountAndSettle();
    expect(replace).toHaveBeenCalledWith('/signin');
    expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
  });

  it('still clears local state and redirects when the server is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await mountAndSettle();
    expect(localStorage.getItem('maia_conversation_s-1')).toBeNull();
    expect(replace).toHaveBeenCalledWith('/signin');
  });
});

describe('clearAuthState (#1819)', () => {
  it('also removes the cached conversations', () => {
    seed();
    clearAuthState();
    expect(localStorage.getItem('maia_conversation_s-1')).toBeNull();
    expect(localStorage.getItem('maia_conversation_s-2')).toBeNull();
    expect(localStorage.getItem('selected_voice')).toBe('aria');
  });
});
