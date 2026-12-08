/**
 * The Studio doorway does not create accounts and does not touch this browser's session.
 *
 * A valid code is redeemed for the member who is already signed in. Without a session the server answers 401
 * SIGN_IN_REQUIRED and the person is sent to sign in by emailed code. The doorway itself never writes or removes
 * the header session token: signing in is the only place a session is established, so a stale token from an
 * earlier member can no longer be left beside a new account's cookie by this component.
 * Real component, jsdom, stubbed fetch; not a browser run.
 * @jest-environment jsdom
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DoorwayJoin } from '../DoorwayJoin';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let calls: { url: string; body: Record<string, unknown> }[] = [];

function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flush() {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
}

async function walk(redeem: { status: number; body: unknown }) {
  calls = [];
  global.fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : {} });
    if (String(url).includes('/check')) return { ok: true, status: 200, json: async () => ({ valid: true }) };
    return { ok: redeem.status < 400, status: redeem.status, json: async () => redeem.body };
  }) as unknown as typeof fetch;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(DoorwayJoin, {
      studio: 'writer', studioName: 'Writer’s Studio', selectedPath: 'college-essay', returnPath: '/writers-studio?path=college-essay',
    }));
  });
  await act(async () => { type(host.querySelector('#doorway-code') as HTMLInputElement, 'WRITER-TEST-CODE-0000'); });
  await act(async () => { (host.querySelector('form') as HTMLFormElement).requestSubmit(); });
  await flush();
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('maia_session_token', 'EARLIER-MEMBER-TOKEN');
  jest.spyOn(console, 'error').mockImplementation(() => {}); // jsdom: "Not implemented: navigation"
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  jest.restoreAllMocks();
});

test('a valid code is redeemed at once, with only the studio, code and path: no name, email or password is asked for', async () => {
  await walk({ status: 200, body: { success: true, signedIn: true, member: { id: 'm1' }, next: '/writers-studio?path=college-essay' } });
  const redeem = calls.find((c) => c.url.includes('/api/doorway/register'));
  expect(redeem).toBeDefined();
  expect(Object.keys(redeem!.body).sort()).toEqual(['code', 'path', 'studio']);
  expect(host.querySelectorAll('input[type="password"], input[type="email"]')).toHaveLength(0);
});

test('with no session (401 SIGN_IN_REQUIRED) nothing is created and the browser\'s session token is left alone', async () => {
  await walk({ status: 401, body: { success: false, code: 'SIGN_IN_REQUIRED', error: 'Sign in with your email to continue.' } });
  expect(localStorage.getItem('maia_session_token')).toBe('EARLIER-MEMBER-TOKEN');
  expect(localStorage.getItem('beta_user')).toBeNull();
});

test('after a successful redemption the doorway does not write or remove the session token', async () => {
  await walk({ status: 200, body: { success: true, signedIn: true, member: { id: 'm1' }, next: '/writers-studio' } });
  expect(localStorage.getItem('maia_session_token')).toBe('EARLIER-MEMBER-TOKEN');
  expect(localStorage.getItem('beta_user')).toBeNull();
});

test('a refused code shows the server\'s message and stays on the door', async () => {
  await walk({ status: 403, body: { error: 'This code and email don’t match an open invitation.' } });
  expect(host.textContent).toContain('don’t match an open invitation');
});
