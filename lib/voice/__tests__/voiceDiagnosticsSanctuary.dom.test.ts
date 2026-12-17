/**
 * @jest-environment jsdom
 */
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { logVoiceEvent, setVoiceDiagnosticsSanctuary } from '@/lib/voice/voiceDiagnostics';
import { useVoiceDiagnosticsSanctuary } from '@/lib/voice/useVoiceDiagnosticsSanctuary';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const sent = jest.fn(() => Promise.resolve({ ok: true }));
const save = (sanctuary: boolean) => localStorage.setItem('maia_settings', JSON.stringify({ sanctuary }));
const log = () => logVoiceEvent('voice_turn_committed' as any, {});

// A voice child that logs from its own effect: it runs before any parent effect.
function VoiceChild({ tick }: { tick: unknown }) {
  useEffect(() => { log(); }, [tick]);
  return null;
}
function Conversation({ sanctuary }: { sanctuary: boolean }) {
  useVoiceDiagnosticsSanctuary(sanctuary);
  return createElement(VoiceChild, { tick: sanctuary });
}

describe('no voice diagnostic leaves the device in Sanctuary (DreamTeam re-audit 2026-12-14)', () => {
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    localStorage.clear();
    setVoiceDiagnosticsSanctuary(null);
    sent.mockClear();
    (globalThis as any).fetch = sent;
    jest.spyOn(console, 'log').mockImplementation(() => {});
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => { act(() => root.unmount()); jest.restoreAllMocks(); });
  const render = (sanctuary: boolean) => act(() => root.render(createElement(Conversation, { sanctuary })));

  it('stays silent on first mount, though the child effect runs before the parent effect', () => {
    render(true);
    expect(sent).not.toHaveBeenCalled();
  });

  it('stays silent on the render that turns Sanctuary on, and speaks again when it is off', () => {
    render(false);
    expect(sent).toHaveBeenCalledTimes(1);
    render(true);
    expect(sent).toHaveBeenCalledTimes(1);
    render(false);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('obeys a saved Sanctuary setting before any conversation has mounted, and after it unmounts', () => {
    save(true);
    log();
    expect(sent).not.toHaveBeenCalled();
    render(false); // the live conversation's own state wins while it is mounted
    expect(sent).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    log();
    expect(sent).toHaveBeenCalledTimes(1);
    root = createRoot(document.createElement('div'));
  });

  it('is not left closed after a Sanctuary conversation unmounts', () => {
    save(false);
    render(true);
    act(() => root.unmount());
    log();
    expect(sent).toHaveBeenCalledTimes(1);
    root = createRoot(document.createElement('div'));
  });

  it('fails closed when the saved setting cannot be read', () => {
    localStorage.setItem('maia_settings', '{not json');
    log();
    expect(sent).not.toHaveBeenCalled();
  });
});
