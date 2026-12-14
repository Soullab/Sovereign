'use client';

/**
 * The notebook's one line to MAIA (founder 2026-12-14: "a beautiful notebook with an exceptionally intelligent creative companion
 * nearby"). It is the same mounted field everywhere: at the foot of the page while the writer writes, and at the foot of the
 * conversation once there is one. With words selected, it is about those words. There is no second input and no menu.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSpokenWords } from './useSpokenWords';

export type TalkAbout = 'page' | 'selected' | 'passage';

export const TALK_PLACEHOLDER: Record<TalkAbout, string> = {
  page: 'Talk with MAIA…',
  selected: 'Talk with MAIA about these words…',
  passage: 'Talk with MAIA…',
};

/** Words that did not reach MAIA come back to the line, above anything the writer has typed since. Neither is lost. */
export function wordsAfterReturn(current: string, returned: string): string {
  return current.trim() && current.trim() !== returned.trim() ? `${returned.trimEnd()}\n${current}` : returned;
}

export default function NotebookTalkLine({ about, docked, busy, status, returned, focusRequest, quiet, onSend, style }: {
  about: TalkAbout;
  docked: 'page' | 'side';
  busy: boolean;
  status?: ReactNode;
  returned?: { n: number; words: string } | null;
  /** False when the words could not be taken; they then stay in the line. */
  onSend: (words: string) => boolean;
  /** A new number brings the caret to the line (the writer tapped "Ask MAIA"). */
  focusRequest?: number;
  /** The session is private: no microphone, and a recording under way is thrown away unheard. */
  quiet?: boolean;
  style?: CSSProperties;
}) {
  const [words, setWords] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const taken = useRef(returned?.n ?? 0);

  useEffect(() => {
    if (!returned || returned.n === taken.current) return;
    taken.current = returned.n;
    setWords((current) => wordsAfterReturn(current, returned.words));
  }, [returned]);

  const voice = useSpokenWords((spoken) => {
    setWords((current) => current.trim() ? `${current.trimEnd()} ${spoken}` : spoken);
    field.current?.focus({ preventScroll: true });
  }, Boolean(quiet));
  useEffect(() => { if (focusRequest) field.current?.focus({ preventScroll: true }); }, [focusRequest]);

  /* How much of the window a phone's keyboard is covering, so the line and the words above it stay in sight. */
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const root = document.documentElement;
    const measure = () => {
      const covered = seen.scale > 1.01 ? 0 : Math.round(window.innerHeight - seen.height - seen.offsetTop);
      if (covered > 80) root.style.setProperty('--nb-keys', `${covered}px`); else root.style.removeProperty('--nb-keys');
    };
    seen.addEventListener('resize', measure);
    seen.addEventListener('scroll', measure);
    measure();
    return () => {
      seen.removeEventListener('resize', measure);
      seen.removeEventListener('scroll', measure);
      root.style.removeProperty('--nb-keys');
    };
  }, []);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [words, docked]);

  useEffect(() => {
    if (!words.trim()) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [words]);

  const send = () => {
    const said = words.trim();
    if (!said || busy) return;
    if (onSend(said)) setWords('');
  };

  return (
    <form className="nb-talk" data-notebook-talk data-p4r1-selection-affordance data-docked={docked} data-about={about} style={style}
      onSubmit={(event) => { event.preventDefault(); send(); }}>
      {status || voice.problem ? <div className="nb-talk-status" role="status">{status || <span>{voice.problem}</span>}</div> : null}
      <div className="nb-talk-field">
        <textarea
          ref={field}
          rows={1}
          value={words}
          aria-label={TALK_PLACEHOLDER[about].replace('…', '')}
          placeholder={voice.state === 'listening' ? 'Listening…' : voice.state === 'writing' ? 'Writing down what you said…' : TALK_PLACEHOLDER[about]}
          onChange={(event) => setWords(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        {words.trim() ? (
          <button type="submit" aria-label="Send to MAIA" disabled={busy}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 14.5v-11M4.5 8L9 3.5 13.5 8" />
            </svg>
          </button>
        ) : null}
        {!quiet && (!words.trim() || voice.state !== 'idle') ? (
          <button type="button" className="nb-talk-mic" data-state={voice.state} disabled={voice.state === 'writing'}
            aria-label={voice.state === 'listening' ? 'Stop and write down what I said' : 'Speak to MAIA'} onClick={voice.toggle}>
            {voice.state === 'listening' ? <i aria-hidden="true" /> : (
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <rect x="6.5" y="2" width="5" height="8.5" rx="2.5" /><path d="M3.8 8.5a5.2 5.2 0 0 0 10.4 0M9 13.7V16" />
              </svg>
            )}
          </button>
        ) : null}
      </div>
    </form>
  );
}
