'use client';

/**
 * The notebook's one line to MAIA (founder 2026-12-14: "a beautiful notebook with an exceptionally intelligent creative companion
 * nearby"). It is the same mounted field everywhere: at the foot of the page while the writer writes, and at the foot of the
 * conversation once there is one. With words selected, it is about those words. There is no second input and no menu.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export type TalkAbout = 'page' | 'selected' | 'passage';

export const TALK_PLACEHOLDER: Record<TalkAbout, string> = {
  page: 'Talk with MAIA…',
  selected: 'Talk with MAIA about these words…',
  passage: 'Talk with MAIA…',
};

/** Words that did not reach MAIA come back to an empty line; they never replace what the writer has typed since. */
export function wordsAfterReturn(current: string, returned: string): string {
  return current.trim() ? current : returned;
}

export default function NotebookTalkLine({ about, docked, busy, status, returned, onSend, onWholeWork, style }: {
  about: TalkAbout;
  docked: 'page' | 'side';
  busy: boolean;
  status?: ReactNode;
  returned?: { n: number; words: string } | null;
  /** False when the words could not be taken; they then stay in the line. */
  onSend: (words: string) => boolean;
  /** Leave the passage and talk about the whole Work instead. */
  onWholeWork?: () => void;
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
      {status ? <div className="nb-talk-status" role="status">{status}</div> : null}
      {about === 'passage' && onWholeWork ? (
        <div className="nb-talk-about">
          <span>About the words marked on your page</span>
          <button type="button" onClick={onWholeWork}>Talk about the whole Work</button>
        </div>
      ) : null}
      <div className="nb-talk-field">
        <textarea
          ref={field}
          rows={1}
          value={words}
          aria-label={TALK_PLACEHOLDER[about].replace('…', '')}
          placeholder={TALK_PLACEHOLDER[about]}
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
      </div>
    </form>
  );
}
