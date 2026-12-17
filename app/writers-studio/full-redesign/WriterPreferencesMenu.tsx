'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_WORKING_STYLE, PACE_COPY, PACE_VALUES, EXPLANATION_COPY,
  EXPLANATION_VALUES, readWorkingStyle, writeWorkingStyle,
  type WriterWorkingStyle,
} from '@/lib/writersStudio/workingStyle';
import {
  isStudioDepth, readStudioPresentation, writeStudioPresentation,
  STUDIO_DEPTHS, STUDIO_DEPTH_LABEL, STUDIO_DEPTH_HINT,
  subscribeStudioPresentation, proposePresentationRequest,
  type StudioDepth, type SafePresentationProposal,
} from '@/lib/writersStudio/presentationRequests';
import { readStudioReadingSize, setStudioReadingSize, subscribeStudioReadingSize, type StudioReadingSize } from '@/lib/writersStudio/readingSizePreference';

/* Founder walk 2026-12-17: closing Preferences returns the writer to the same selection in their manuscript.
   Opening keeps focus where it is; the selection is remembered on open and put back on close, unless the writer
   closed it by touching the manuscript (their touch then sets the new place). */
function editableHost(node: Node | null): HTMLElement | null {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  return (el?.closest('[contenteditable]:not([contenteditable="false"])') as HTMLElement | null) ?? null;
}
export type RememberedSelection = { range: Range; text: string };
export function rememberManuscriptSelection(): RememberedSelection | null {
  const s = typeof window === 'undefined' ? null : window.getSelection();
  if (!s || !s.rangeCount || s.isCollapsed) return null;
  const r = s.getRangeAt(0);
  return editableHost(r.commonAncestorContainer) ? { range: r.cloneRange(), text: r.toString() } : null;
}
export function restoreManuscriptSelection(saved: RememberedSelection | null): boolean {
  if (!saved) return false;
  const { range, text } = saved;
  const host = editableHost(range.commonAncestorContainer);
  // The page may have redrawn the manuscript while Preferences was open: restore only the very same words.
  if (!host || !text || range.toString() !== text) return false;
  const s = window.getSelection();
  if (!s) return false;
  if (s.rangeCount && !s.isCollapsed && editableHost(s.getRangeAt(0).commonAncestorContainer)) return false;
  host.focus({ preventScroll: true });
  s.removeAllRanges();
  s.addRange(range);
  return true;
}
export default function WriterPreferencesMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [style, setStyle] = useState<WriterWorkingStyle>(DEFAULT_WORKING_STYLE);
  const [depth, setDepth] = useState<StudioDepth>('focused');
  const [size, setSize] = useState<StudioReadingSize>('large');
  const [request, setRequest] = useState('');
  const [proposal, setProposal] = useState<SafePresentationProposal | null>(null);
  const [message, setMessage] = useState('');
  const savedSelection = useRef<RememberedSelection | null>(null);
  const closedByManuscriptTouch = useRef(false);
  useEffect(() => {
    setStyle(readWorkingStyle());
    setDepth(readStudioPresentation().depth);
    setSize(readStudioReadingSize());
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<WriterWorkingStyle>).detail;
      if (detail?.pace && detail.explanation) setStyle(detail);
    };
    window.addEventListener('writers-studio-working-style-changed', changed);
    const unsubDepth = subscribeStudioPresentation(next => setDepth(next.depth));
    const unsubSize = subscribeStudioReadingSize(setSize);
    const outside = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) {
        closedByManuscriptTouch.current = Boolean(editableHost(event.target as Node));
        ref.current.open = false;
      }
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('writers-studio-working-style-changed', changed);
      unsubDepth();
      unsubSize();
      document.removeEventListener('pointerdown', outside);
    };
  }, []);
  function propose(event: FormEvent) {
    event.preventDefault();
    const next = proposePresentationRequest(request, style);
    setProposal(next);
    setMessage(next ? '' : 'I could not safely infer a display preference. Try “show me fewer choices” or adjust the controls below. Nothing changed.');
  }
  function apply() {
    if (!proposal) return;
    if (proposal.style.pace !== style.pace || proposal.style.explanation !== style.explanation) writeWorkingStyle(proposal.style);
    if (proposal.depth) writeStudioPresentation({ depth: proposal.depth });
    if (proposal.readingSize) {
      setStudioReadingSize(proposal.readingSize);
      setSize(proposal.readingSize);
    }
    setStyle(proposal.style);
    if (proposal.depth) setDepth(proposal.depth);
    setMessage('Presentation adjusted on this device. Your manuscript, permissions, and MAIA consent have not changed.');
    setRequest(''); setProposal(null);
  }
  function toggled() {
    const open = ref.current?.open;
    if (open) { closedByManuscriptTouch.current = false; return; }
    const saved = savedSelection.current;
    savedSelection.current = null;
    if (!closedByManuscriptTouch.current) restoreManuscriptSelection(saved);
    closedByManuscriptTouch.current = false;
  }
  return <details ref={ref} className="fr-writer-preferences" data-writer-preferences onToggle={toggled}>
    <summary aria-label="Writing preferences"
      onPointerDown={() => { if (!ref.current?.open) savedSelection.current = rememberManuscriptSelection(); }}
      onMouseDown={event => event.preventDefault()}>Preferences</summary>
    <section className="fr-writer-preference-panel" aria-label="How Writer's Studio meets you">
      {/* Founder 2026-12-17: the first view stays simple. Reading size and how much of the Studio to show; the rest under More settings.
          Every choice applies as soon as it is made. */}
      <div className="fr-writer-pref-grid" data-writer-pref-first>
        <label>Reading size
          <select aria-label="Reading size preference" value={size}
            onChange={event=>{const next=event.target.value as StudioReadingSize;if(!['large','larger','largest'].includes(next))return;setSize(next);setStudioReadingSize(next);}}>
            <option value="large">Large</option>
            <option value="larger">Larger</option>
            <option value="largest">Largest</option>
          </select>
        </label>
        <label>How much of the Studio to show
          <select aria-label="Studio display depth" value={depth}
            onChange={event => { const v=event.target.value; if(isStudioDepth(v)){setDepth(v);writeStudioPresentation({depth:v});}}}>
            {STUDIO_DEPTHS.map(d => <option key={d} value={d}>{STUDIO_DEPTH_LABEL[d]}</option>)}
          </select>
          <small className="fr-writer-pref-hint">{STUDIO_DEPTH_HINT[depth]}</small>
        </label>
      </div>
      {message ? <p className="fr-writer-pref-status" role="status">{message}</p> : null}
      <details className="fr-writer-fine-tune" data-writer-pref-more>
        <summary>More settings</summary>
        <div className="fr-writer-pref-grid">
          <label>Working pace
            <select aria-label="Studio working pace" value={style.pace}
              onChange={event => { const pace=event.target.value as WriterWorkingStyle['pace']; if(!PACE_VALUES.includes(pace))return; const next={...style,pace};setStyle(next);writeWorkingStyle(next); }}>
              {PACE_VALUES.map(pace=><option value={pace} key={pace}>{PACE_COPY[pace].label}</option>)}
            </select>
          </label>
          {/* Honest label: this setting shapes how MAIA explains her readings of the whole Work in Develop. The MAIA panel in
              Write has its own, separate "How she explains edits". */}
          <label>How MAIA explains in Develop
            <select aria-label="Studio explanation depth" value={style.explanation}
              onChange={event => {const explanation=event.target.value as WriterWorkingStyle['explanation'];if(!EXPLANATION_VALUES.includes(explanation))return;const next={...style,explanation};setStyle(next);writeWorkingStyle(next);}}>
              {EXPLANATION_VALUES.map(explanation=><option value={explanation} key={explanation}>{EXPLANATION_COPY[explanation].label}</option>)}
            </select>
          </label>
        </div>
        <form onSubmit={propose}>
          <label htmlFor="writer-presentation-request">Tell the Studio in your own words</label>
          <div className="fr-writer-request-entry">
            <input id="writer-presentation-request" type="text" value={request} maxLength={150}
              onChange={event => { setRequest(event.target.value); setProposal(null); setMessage(''); }}
              placeholder="Show me fewer choices" />
            <button type="submit" disabled={!request.trim()}>Review suggested settings</button>
          </div>
        </form>
        {proposal ? <div role="status" className="fr-writer-proposal" data-writer-presentation-proposal>
          <strong>{proposal.label}</strong>
          <p>{proposal.explanation}</p>
          <div className="fr-writer-pref-actions">
            <button type="button" onClick={apply}>Apply to my Studio</button>
            <button type="button" onClick={() => setProposal(null)}>Not now</button>
          </div>
        </div> : null}
        <p className="fr-writer-pref-foot">These settings stay on this device. What MAIA may read, your consent, and which words may change stay exactly as you set them.</p>
        <details className="fr-writer-about-access">
          <summary>About Studio access</summary>
          <p>Free and Pro belong to the same Studio. Pro offers extended capabilities, not a different atmosphere or lesser care for Free writers.</p>
          <a href="/writers-studio/plans">Free and Pro</a>
        </details>
      </details>
    </section>
  </details>;
}
