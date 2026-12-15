/** @jest-environment jsdom */
/* Home's Arrange opens the House with Arrange my House already open; the flag is read once and removed. */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const css = () => new Proxy({}, { get: (_t, k) => String(k) });
jest.mock('../house.module.css', () => css());
jest.mock('../house-preferences.module.css', () => css());
jest.mock('../PassingThrough', () => ({ PassingThrough: () => null }));
jest.mock('../DecisionAccessNotice', () => ({ DecisionAccessNotice: () => null }));
jest.mock('next/link', () => ({ __esModule: true, default: () => null }));
import { HousePreferencesProvider, HouseArrangeButton } from '../HousePreferences';
import { defaultHousePreferences, type HousePreferenceSnapshot } from '@/lib/house/preferences';
import { resolveEmergenceSlot } from '@/app/home/EmergenceFieldShell';

const snapshot: HousePreferenceSnapshot = {
  preferences: defaultHousePreferences([]), revision: 1, eligibleIds: [], tag: `"hp1-${'a'.repeat(32)}-1"`,
};
let root: Root; let host: HTMLDivElement;
const showModal = jest.fn(function (this: HTMLDialogElement) { this.setAttribute('open', ''); });

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = showModal as never;
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  (global as any).fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => snapshot }));
});
beforeEach(() => { showModal.mockClear(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); window.history.replaceState(null, '', '/'); });

async function render(path: string) {
  window.history.replaceState(null, '', path);
  await act(async () => {
    root.render(React.createElement(HousePreferencesProvider, { initial: snapshot }, React.createElement(HouseArrangeButton)));
  });
}

describe('arriving from Home to arrange', () => {
  it("Home's Arrange names the House with the arrange flag", () => {
    expect(resolveEmergenceSlot('arrange', { here: [], studios: [], work: null, skyOpens: false })).toBe('/house?arrange=1');
    expect(resolveEmergenceSlot('explore', { here: [], studios: [], work: null, skyOpens: false })).toBe('/house');
  });
  it('opens Arrange my House on arrival and removes the flag, so reload or Back shows the House', async () => {
    await render('/house?arrange=1');
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
  });
  it('a plain visit to the House opens nothing', async () => {
    await render('/house');
    expect(showModal).not.toHaveBeenCalled();
  });
});
