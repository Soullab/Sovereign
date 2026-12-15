'use client';

/**
 * THE PASSAGE LIGHT — where MAIA's attention meets the writer's page (founder "build it", 2026-12-15; mock-up accepted:
 * "this is working", "i like the fade in color").
 *
 * The passage the two of them are on is softly lit where it stands; when MAIA has offered wording, it waits directly beneath,
 * quiet, with "Use that". After it is used, a quiet Undo stays beside it. Nothing here writes: both gestures go to the
 * controller, which uses the one exact-placement path. ⛔ Not colour alone: the light carries a fine amber rule, and every
 * change of state is announced to assistive technology.
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import type { EditorialAct } from '@/lib/writersStudio/editorialActs';

type Phase = 'offered' | 'applying' | 'applied' | 'refused';
type Box = { left: number; top: number; width: number; height: number };

function findParagraph(words: string): HTMLElement | null {
  const probe = words.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (probe.length < 8) return null;
  return [...document.querySelectorAll<HTMLElement>('[data-write-editor] p')]
    .find((p) => p.innerText.replace(/\s+/g, ' ').includes(probe)) ?? null;
}

export function PassageLight({ maiaAct, canUndo, onUse, onUndo, onBeginRelationship, relationshipBusy, onConfirmQuotation }: {
  /** Founder ruling 2026-12-15: the writer's own yes to changing words set as a quotation. */
  onConfirmQuotation?: () => void;
  /** The writer's own act of beginning a relationship with MAIA, offered here only when placing her wording needs one. */
  onBeginRelationship?: () => void;
  relationshipBusy?: boolean;
  maiaAct: { act: EditorialAct; phase: Phase; note?: string; needsRelationship?: boolean; quotation?: boolean; seq: number };
  canUndo: boolean;
  onUse: () => void;
  onUndo: () => void;
}) {
  const { act, phase, note } = maiaAct;
  const offer = act.kind === 'offer' ? act : null;
  /* After it is used, the words on the page are hers-as-agreed; look for those. */
  const lookFor = phase === 'applied' && offer ? offer.replacement : act.exact;
  const [box, setBox] = useState<Box | null>(null);

  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const p = findParagraph(lookFor);
        if (!p) { setBox(null); return; }
        const r = p.getBoundingClientRect();
        setBox((was) => (was && was.left === r.left && was.top === r.top && was.width === r.width && was.height === r.height)
          ? was : { left: r.left, top: r.top, width: r.width, height: r.height });
      });
    };
    measure();
    const again = window.setTimeout(measure, 500);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    const observer = new MutationObserver(measure);
    const editor = document.querySelector('[data-write-editor]');
    if (editor) observer.observe(editor, { subtree: true, characterData: true, childList: true });
    return () => {
      cancelAnimationFrame(frame); window.clearTimeout(again); observer.disconnect();
      window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure);
    };
  }, [lookFor, maiaAct.seq]);

  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    setAnnounce(phase === 'refused' ? (note ?? '')
      : phase === 'applied' ? 'MAIA’s wording is in your chapter. Undo is beside it.'
      : phase === 'applying' ? 'Placing the wording.'
      : offer ? 'MAIA offers wording beside the passage. Say “Use that” to place it.'
      : 'MAIA has brought a passage into view.');
  }, [phase, note, offer, maiaAct.seq]);

  const showCard = phase === 'refused' || Boolean(offer);
  const cardStyle: React.CSSProperties = box
    ? { position: 'fixed', left: box.left - 12, top: box.top + box.height + 12, width: Math.max(280, box.width + 24) }
    : { position: 'fixed', left: '50%', bottom: '7rem', transform: 'translateX(-50%)', width: 'min(36rem, 86vw)' };

  return (
    <>
      <div className="ws-light-sr" role="status" aria-live="polite">{announce}</div>
      {box && phase !== 'refused' ? (
        <div className="ws-light" data-passage-light aria-hidden="true"
          style={{ left: box.left - 12, top: box.top - 8, width: box.width + 24, height: box.height + 16 }} />
      ) : null}
      {showCard ? (
        <div className="ws-offer" data-passage-offer data-phase={phase} style={cardStyle}>
          {phase === 'refused' && !maiaAct.quotation ? <p className="ws-offer-note">{note}</p> : null}
          {phase === 'refused' && maiaAct.needsRelationship && onBeginRelationship ? (
            <div className="ws-offer-acts">
              <button type="button" className="ws-offer-use" data-offer-begin onClick={onBeginRelationship} disabled={relationshipBusy}>
                {relationshipBusy ? 'Beginning…' : 'Begin with MAIA'}
              </button>
            </div>
          ) : null}
          {offer && phase !== 'applied' ? (
            <>
              <span className="ws-offer-label">MAIA offers</span>
              <p className="ws-offer-words">{offer.replacement}</p>
              {phase === 'refused' && maiaAct.quotation ? null : <div className="ws-offer-acts">
                <button type="button" className="ws-offer-use" data-offer-use onClick={onUse} disabled={phase === 'applying'}>
                  {phase === 'applying' ? 'Placing…' : 'Use that'}
                </button>
              </div>}
            </>
          ) : null}
          {phase === 'refused' && maiaAct.quotation && onConfirmQuotation ? (
            <>
            <p className="ws-offer-note">{note}</p>
            <div className="ws-offer-acts">
              <button type="button" className="ws-offer-use" data-offer-quote-yes onClick={onConfirmQuotation}>Yes, change the quotation</button>
            </div>
            </>
          ) : null}
          {offer && phase === 'applied' ? (
            <div className="ws-offer-acts">
              <span className="ws-offer-label">In your chapter</span>
              {canUndo ? <button type="button" className="ws-offer-undo" data-offer-undo onClick={onUndo}>Undo</button> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
