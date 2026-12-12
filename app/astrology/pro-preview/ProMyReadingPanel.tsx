'use client';

/**
 * READING-DESK-01 — "My reading": the astrologer's own reading of the open chart.
 *
 * Their words, chart facts they insert from the wheel, and passages they chose
 * to add from a MAIA answer (always marked "from MAIA", never editable). It is
 * kept only when the astrologer presses Save, and then only for them: stored
 * encrypted, never read by MAIA, deleted with the chart. "My notes" is a
 * separate, unsaved scratch area and is unchanged.
 *
 * The panel opens the saved reading when it is shown and never creates one by
 * opening. Evidence is the chart fact as it was when inserted; it is checked
 * against the chart's current calculation and, when the fact is no longer
 * there, says so rather than being rewritten.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Copy, Plus, Printer, Trash2 } from 'lucide-react';
import {
  READING_MAX_TEXT, appendBlocks, evidenceOffers, newBlockId, recheckEvidence,
  type ChartFacts, type EvidenceCheck, type ReadingBlock, type ReadingDoc,
} from '@/lib/astrology/proReading';
import { useMaiaDock } from './maiaDock';
import { useReadingDraft } from './readingDraft';
import styles from './pro-my-reading.module.css';

const READING_BASE = 'Your reading, in your words. Kept for you only; MAIA does not read it.';
/** What is true of when it goes: your own chart is never deleted as a chart, so say what does delete it. */
export const READING_LINE = `${READING_BASE} Deleted with this chart, or when you delete it here.`;
export const OWN_READING_LINE = `${READING_BASE} Deleted when you delete it here or close your account.`;

const SAVE_MESSAGES = {
  failed: 'The reading could not be saved just now. Your changes are still here; try Save again.',
  too_large: 'This reading is too long to keep. Shorten or remove a section, then save again.',
  gone: 'This chart has been deleted, so this reading has nowhere to be saved. Your words stay here until you close the chart; copy or print them to keep them.',
  delete_failed: 'The reading could not be deleted just now. It is still here; try again in a moment.',
} as const;

/**
 * The reading as plain text, in order, for the astrologer to copy: their words,
 * evidence as it was inserted, MAIA passages marked as MAIA's. Nothing else.
 */
export function readingAsText(chartLabel: string, doc: ReadingDoc): string {
  const parts = [`Reading · ${chartLabel}`];
  for (const block of doc.blocks) {
    if (block.kind === 'text') { if (block.text.trim()) parts.push(block.text.trim()); }
    else if (block.kind === 'evidence') parts.push(`[${block.label}]`);
    else parts.push(`From MAIA: ${block.text}`);
  }
  return parts.join('\n\n');
}

function move(doc: ReadingDoc, index: number, by: -1 | 1): ReadingDoc {
  const to = index + by;
  if (to < 0 || to >= doc.blocks.length) return doc;
  const blocks = [...doc.blocks];
  [blocks[index], blocks[to]] = [blocks[to], blocks[index]];
  return { ...doc, blocks };
}

/** How one block reads in print and on the page, in the astrologer's order. */
function PrintBlock({ block, check }: { block: ReadingBlock; check: EvidenceCheck | undefined }) {
  if (block.kind === 'text') return block.text.trim() ? <p className={styles.printText}>{block.text}</p> : null;
  if (block.kind === 'evidence') {
    return (
      <p className={styles.printEvidence}>
        {block.label}
        {check?.status === 'absent' && <em> (not in this chart’s current calculation)</em>}
      </p>
    );
  }
  return (
    <blockquote className={styles.printMaia}>
      <strong>from MAIA</strong>
      <span>{block.text}</span>
    </blockquote>
  );
}

export default function ProMyReadingPanel({ chartLabel, facts }: {
  /** The open chart's name as the astrologer knows it: printed at the top. */
  chartLabel: string;
  /** The chart's calculated facts as the cockpit holds them; evidence is checked against these. */
  facts: ChartFacts | null;
}) {
  const reading = useReadingDraft();
  const dock = useMaiaDock();
  const open = reading?.open;
  useEffect(() => { if (open) void open(); }, [open]);
  const [printRoot, setPrintRoot] = useState<HTMLElement | null>(null);
  useEffect(() => { setPrintRoot(document.body); }, []);

  const checks = useMemo(() => {
    const map = new Map<string, EvidenceCheck>();
    if (reading && facts) for (const c of recheckEvidence(reading.doc, facts)) map.set(c.blockId, c);
    return map;
  }, [reading, facts]);
  const offers = useMemo(() => (facts ? evidenceOffers(dock?.selection ?? null, facts) : []), [dock?.selection, facts]);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const docKey = reading ? JSON.stringify(reading.doc) : '';
  useEffect(() => { setCopied('idle'); }, [docKey]);

  if (!reading) return <p className={styles.note}>Open a chart to write a reading.</p>;

  const { doc, load, save, dirty } = reading;
  const ready = load === 'ready';
  const busy = save === 'saving' || save === 'deleting';

  function addSection() {
    reading?.edit((d) => appendBlocks(d, [{ id: newBlockId(d), kind: 'text', text: '' }]) ?? d);
  }
  function insert(index: number) {
    const offer = offers[index];
    if (!offer) return;
    reading?.edit((d) => appendBlocks(d, [{ id: newBlockId(d), kind: 'evidence', ref: offer.ref, label: offer.label }]) ?? d);
  }
  function deleteReading() {
    if (busy) return;
    if (!window.confirm('Delete your reading of this chart? This cannot be undone.')) return;
    void reading?.remove();
  }
  async function copyReading() {
    if (!reading) return;
    try {
      await navigator.clipboard.writeText(readingAsText(chartLabel, reading.doc));
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  }
  const copyButton = (
    <button type="button" onClick={() => void copyReading()} disabled={doc.blocks.length === 0}>
      <Copy size={14} aria-hidden="true" /> Copy my reading
    </button>
  );
  function print() {
    // The page is dark; the printed reading is on white paper. Restored after printing.
    const root = document.documentElement;
    const before = { html: root.style.background, body: document.body.style.background };
    root.style.background = '#fff';
    document.body.style.background = '#fff';
    document.body.setAttribute('data-print-reading', 'true');
    const done = () => {
      document.body.removeAttribute('data-print-reading');
      root.style.background = before.html;
      document.body.style.background = before.body;
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  }

  return (
    <section className={styles.panel} aria-label="My reading">
      <p className={styles.line}>{reading.own ? OWN_READING_LINE : READING_LINE}</p>

      {load === 'loading' && <p className={styles.note} role="status">Opening your reading…</p>}
      {load === 'unavailable' && (
        <p className={styles.alert} role="alert">
          Your reading could not be opened just now.{' '}
          <button type="button" onClick={() => void reading.reload()}>Try again</button>
        </p>
      )}

      {load === 'unreadable' && (
        <>
          <p className={styles.alert} role="alert">
            A reading is kept for this chart, but it cannot be opened just now, so it is not shown and cannot be edited.
            If it stays this way you can delete it and start again.
          </p>
          <div className={styles.bar}>
            <button type="button" disabled={busy} onClick={deleteReading}><Trash2 size={14} aria-hidden="true" /> Delete this unreadable reading</button>
            <button type="button" disabled={busy} onClick={() => void reading.reload()}>Try again</button>
          </div>
          {save === 'delete_failed' && <p className={styles.alert} role="alert">{SAVE_MESSAGES.delete_failed}</p>}
        </>
      )}

      {ready && (
        <>
          <div className={styles.bar}>
            <span className={dirty ? styles.unsaved : styles.saved} role="status">
              {save === 'saving' ? 'Saving…' : save === 'deleting' ? 'Deleting…' : dirty ? 'Unsaved changes' : 'Saved'}
            </span>
            <button type="button" className={styles.primary} disabled={!dirty || busy || save === 'conflict'}
              onClick={() => void reading.saveNow()}>Save</button>
            <button type="button" onClick={addSection}><Plus size={14} aria-hidden="true" /> Add a section</button>
            <button type="button" onClick={print} disabled={doc.blocks.length === 0}><Printer size={14} aria-hidden="true" /> Print</button>
            {reading.saved && <button type="button" disabled={busy} onClick={deleteReading}><Trash2 size={14} aria-hidden="true" /> Delete this reading</button>}
          </div>

          {save === 'conflict' && (
            <div className={styles.alert} role="alert">
              <p>
                {reading.conflictDeleted
                  ? 'This reading was deleted somewhere else since you opened it. What you have here is still on screen, unsaved.'
                  : 'This reading changed somewhere else since you opened it. Yours is still here, unsaved, and nothing was merged.'}
                {' '}Choose which to keep.
              </p>
              <div className={styles.bar}>
                <button type="button" disabled={busy} onClick={() => void reading.saveOver()}>
                  {reading.conflictDeleted ? 'Save mine as this chart’s reading' : 'Save mine over it'}
                </button>
                {!reading.conflictDeleted && (
                  <button type="button" disabled={busy} onClick={() => void reading.reload()}>Reload the saved reading (replaces mine)</button>
                )}
                {copyButton}
              </div>
            </div>
          )}
          {save !== 'idle' && save !== 'saving' && save !== 'deleting' && save !== 'conflict' && (
            <div className={styles.alert} role="alert">
              <p>{SAVE_MESSAGES[save]}</p>
              {(save === 'gone' || save === 'failed') && <div className={styles.bar}>{copyButton}</div>}
            </div>
          )}
          {copied !== 'idle' && (
            <p className={styles.note} role="status">
              {copied === 'copied' ? 'Your reading is copied. Paste it wherever you keep your work.' : 'Copying is blocked in this browser. Use Print to keep a copy.'}
            </p>
          )}

          <div className={styles.insert}>
            {offers.length > 0 ? (
              <>
                <span className={styles.insertHead}>Insert from the wheel</span>
                <ul>
                  {offers.map((offer, i) => (
                    <li key={JSON.stringify(offer.ref)}>
                      <button type="button" onClick={() => insert(i)}>{offer.label}</button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className={styles.note}>Select a point, aspect or house on the wheel to insert it into your reading.</p>
            )}
          </div>

          {doc.blocks.length === 0 && <p className={styles.note}>Nothing here yet. Add a section, insert from the wheel, or add a MAIA answer from the conversation.</p>}

          <ol className={styles.blocks}>
            {doc.blocks.map((block, index) => {
              const check = checks.get(block.id);
              return (
                <li key={block.id} className={block.kind === 'maia' ? styles.maiaBlock : undefined}>
                  {block.kind === 'text' && (
                    <textarea value={block.text} rows={4} maxLength={READING_MAX_TEXT}
                      aria-label={`Section ${index + 1}, your words`}
                      placeholder="Write in your own words."
                      onChange={(e) => reading.edit((d) => ({
                        ...d, blocks: d.blocks.map((b) => (b.id === block.id && b.kind === 'text' ? { ...b, text: e.target.value } : b)),
                      }))} />
                  )}
                  {block.kind === 'evidence' && (
                    <div>
                      <p className={styles.evidence}>{block.label}</p>
                      {check?.status === 'absent' && <p className={styles.absent}>Not in this chart’s current calculation.</p>}
                      {check?.status === 'ok' && check.changed && (
                        <p className={styles.absent}>This chart’s current calculation reads: {check.label}</p>
                      )}
                    </div>
                  )}
                  {block.kind === 'maia' && (
                    <blockquote>
                      <strong className={styles.fromMaia}>from MAIA</strong>
                      <span className={styles.maiaText}>{block.text}</span>
                    </blockquote>
                  )}
                  <span className={styles.blockActions}>
                    <button type="button" aria-label={`Move section ${index + 1} up`} disabled={index === 0}
                      onClick={() => reading.edit((d) => move(d, index, -1))}><ArrowUp size={14} aria-hidden="true" /></button>
                    <button type="button" aria-label={`Move section ${index + 1} down`} disabled={index === doc.blocks.length - 1}
                      onClick={() => reading.edit((d) => move(d, index, 1))}><ArrowDown size={14} aria-hidden="true" /></button>
                    <button type="button" aria-label={`Remove section ${index + 1}`}
                      onClick={() => reading.edit((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== block.id) }))}><Trash2 size={14} aria-hidden="true" /></button>
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {/* Printed instead of the studio: a copy placed directly under <body>, shown only while printing. */}
      {ready && printRoot && createPortal(
        <div className={styles.printRoot} aria-hidden="true">
          <h1 className={styles.printTitle}>Reading · {chartLabel.charAt(0).toUpperCase() + chartLabel.slice(1)}</h1>
          {doc.blocks.map((block) => <PrintBlock key={block.id} block={block} check={checks.get(block.id)} />)}
        </div>,
        printRoot,
      )}
    </section>
  );
}
