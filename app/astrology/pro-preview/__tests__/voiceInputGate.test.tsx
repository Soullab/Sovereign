/** @jest-environment jsdom */
/**
 * Astrology Studio hides "Speak your question" while the server's voice switch is off.
 * Read aloud (browser speech synthesis) is unaffected. Unknown availability means hidden.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { proVoiceInputAvailable } from '@/lib/astrology/proVoice';

jest.mock('@/lib/http/apiBase', () => ({ apiFetch: jest.fn() }));
jest.mock('../pro-ask-maia.module.css', () => ({}), { virtual: true });

// eslint-disable-next-line import/first
import { ProVoiceBar, ProVoiceInputContext } from '../ProVoiceControls';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const speech = { supported: true, speaking: false, speak: () => {}, stop: () => {} };
let host: HTMLDivElement; let root: Root;

beforeEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: jest.fn() } });
  (globalThis as any).MediaRecorder = function () {};
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

function render(value?: boolean) {
  const bar = <ProVoiceBar disabled={false} onTranscript={() => {}} readAloud={false} setReadAloud={() => {}} speech={speech} />;
  act(() => { root.render(value === undefined ? bar : <ProVoiceInputContext.Provider value={value}>{bar}</ProVoiceInputContext.Provider>); });
}
const hasMic = () => host.textContent!.includes('Speak your question');
const hasReadAloud = () => host.textContent!.includes('Read answers aloud');

describe('voice input gate', () => {
  it('voice off: no mic button, read aloud still offered', () => {
    render(false);
    expect(hasMic()).toBe(false);
    expect(hasReadAloud()).toBe(true);
  });
  it('voice on: mic button shown as before', () => {
    render(true);
    expect(hasMic()).toBe(true);
    expect(hasReadAloud()).toBe(true);
  });
  it('unknown availability (no provider): hidden', () => {
    render();
    expect(hasMic()).toBe(false);
    expect(hasReadAloud()).toBe(true);
  });
  it('voice off and no speech support: renders nothing', () => {
    act(() => { root.render(<ProVoiceInputContext.Provider value={false}>
      <ProVoiceBar disabled={false} onTranscript={() => {}} readAloud={false} setReadAloud={() => {}} speech={{ ...speech, supported: false }} />
    </ProVoiceInputContext.Provider>); });
    expect(host.innerHTML).toBe('');
  });
});

describe('proVoiceInputAvailable mirrors the route gate', () => {
  it('only exact "true" of either switch', () => {
    expect(proVoiceInputAvailable({})).toBe(false);
    expect(proVoiceInputAvailable({ ALLOW_AUDIO_UPLOADS: '1' })).toBe(false);
    expect(proVoiceInputAvailable({ ALLOW_AUDIO_TRANSCRIPTION: 'true' })).toBe(true);
    expect(proVoiceInputAvailable({ ALLOW_AUDIO_UPLOADS: 'true' })).toBe(true);
  });
});
