'use client';

/**
 * The cockpit's conversation with MAIA (founder direction 2026-11-09: "part of
 * an interactive conversation rather than pushed into a side bar").
 *
 * After the pattern of Writer's Studio's conversation stage: when the
 * astrologer talks with MAIA, the conversation takes the working area beside
 * the wheel — what it is about pinned at the top with the way back to the
 * tools, the thread beneath it, the ways in and the box to ask at the foot.
 * Unlike the Studio, MAIA does not speak first here: nothing of a chart goes
 * to MAIA until the astrologer asks.
 *
 * It follows the astrologer: by default it is on the open chart and knows the
 * view and point in hand; an instrument's "Talk with MAIA about…" button
 * brings its own subject. Ask reads the chart with the astrologer; Mentor
 * teaches the technique and uses the chart only as an example.
 *
 * "How do I…?" (ASTRO-PRO-MAIA-GUIDE-R2, founder ruling D-03 A) reads no chart:
 * it is the stage's content before a chart is open, and the third mode beside
 * Ask and Mentor when one is. It sends only the question (ProMaiaHelp.tsx).
 */
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProAskMode, ProAskSection } from '@/lib/astrology/proAskMaiaSections';
import { usePanelState } from './panelMemory';
import { useMaiaDock, type MaiaSubject } from './maiaDock';
import { describeInHand, describeShowItem, usesNatalSelection } from './inHand';
import { ProAskMaiaConversation } from './ProAskMaiaPanel';
import { ProHelpConversation, type HelpExchange } from './ProMaiaHelp';
import styles from './pro-cockpit.module.css';

/** The subject the conversation is on: the one pointed at, else the open view's, else the chart. */
export function maiaSubjectInHand(
  subjects: ReadonlyMap<string, MaiaSubject>, focusKey: string | null, preferSections: readonly ProAskSection[],
): MaiaSubject | undefined {
  const all = [...subjects.values()];
  return (focusKey ? subjects.get(focusKey) : undefined)
    ?? all.find((s) => preferSections.includes(s.request.section))
    ?? all.find((s) => s.request.section === 'natal')
    ?? all[0];
}

export default function ProMaiaStage({ chartOpen, whereLabel, preferSections, helpEnabled = false }: {
  /** "How do I…?" is offered only when the server turns it on (proHelpEnabled). */
  helpEnabled?: boolean;
  /** False until a chart is open and verified: MAIA has nothing to read. */
  chartOpen: boolean;
  /** The view the astrologer has open, in their words: "Chart · Aspects". */
  whereLabel: string | null;
  /** Sections the open view would rather MAIA were on, when an instrument offers one. */
  preferSections: readonly ProAskSection[];
}) {
  const dock = useMaiaDock();
  const [storedMode, setMode] = usePanelState<ProAskMode | 'help'>('dock.mode', 'ask');
  const mode = !helpEnabled && storedMode === 'help' ? 'ask' : storedMode;
  const [helpQuestion, setHelpQuestion] = useState('');
  const [helpExchanges, setHelpExchanges] = useState<HelpExchange[]>([]);
  const subjectNow = dock ? maiaSubjectInHand(dock.subjects, dock.focusKey, preferSections) : undefined;
  const awayFromNatal = !!dock && !!subjectNow && !usesNatalSelection(subjectNow.request.section);
  const setHighlights = dock?.setHighlights;
  // MAIA's highlights belong to the natal wheel: they end when the dock turns to a reading not read against it.
  useEffect(() => { if (awayFromNatal) setHighlights?.([]); }, [awayFromNatal, setHighlights]);
  if (!dock || !dock.open) return null;

  const all = [...dock.subjects.values()];
  const subject = subjectNow;
  const onNatal = subject?.request.section === 'natal';
  // Transits and progressions are read against the natal chart, so what is in hand goes with the question.
  const natalGrounded = !!subject && usesNatalSelection(subject.request.section);
  const hand = natalGrounded ? dock.selection : null;
  // Something is selected that this reading cannot use: say so rather than leave "this" to mean nothing.
  const leftOut = !natalGrounded ? dock.selection : null;
  const showing = natalGrounded ? dock.highlights : [];
  const clearAll = () => { dock.setSelection(null); dock.setHighlights([]); };

  return (
    <section className={styles.maia} aria-label="Conversation with MAIA">
      <header className={styles.maiaHead}>
        <button type="button" className={styles.back} onClick={() => dock.setOpen(false)} title="Back to the tools (M)">
          <ArrowLeft size={16} aria-hidden="true" /> Back to the tools
        </button>
        <span className={styles.maiaTitle}><Sparkles size={18} aria-hidden="true" /> MAIA</span>
        {chartOpen && subject && <div className={styles.segment} role="group" aria-label="How MAIA answers">
          <button type="button" aria-pressed={mode === 'ask'} onClick={() => setMode('ask')}
            title="Ask reads the chart with you">Ask</button>
          <button type="button" aria-pressed={mode === 'mentor'} onClick={() => setMode('mentor')}
            title="Mentor teaches the technique and uses this chart only as an example">Mentor</button>
          {helpEnabled && <button type="button" aria-pressed={mode === 'help'} onClick={() => setMode('help')}
            title="How do I…? answers questions about the workstation and reads no chart">How do I…?</button>}
        </div>}
      </header>

      {!chartOpen || !subject ? (
        <div className={styles.maiaColumn}>
          <p className={styles.maiaEmpty}>
            Open a chart and MAIA can read it with you. Until then there is nothing for MAIA to see.
            Use “Open my chart” beside the wheel, or Saved charts on the rail.
          </p>
          {helpEnabled && <div className={styles.maiaBody}>
            <ProHelpConversation question={helpQuestion} setQuestion={setHelpQuestion} exchanges={helpExchanges} setExchanges={setHelpExchanges} />
          </div>}
        </div>
      ) : mode === 'help' ? (
        <div className={styles.maiaColumn}>
          <p className={styles.maiaMode}>
            How do I…? answers questions about the workstation. MAIA is not reading {subject.subjectLabel} or any chart in this mode.
          </p>
          <div className={styles.maiaBody}>
            <ProHelpConversation question={helpQuestion} setQuestion={setHelpQuestion} exchanges={helpExchanges} setExchanges={setHelpExchanges} />
          </div>
        </div>
      ) : (
        <div className={styles.maiaColumn}>
          <div className={styles.maiaAbout}>
            <span>We are talking about</span>
            {all.length > 1 ? (
              <select aria-label="What MAIA is reading" value={subject.key}
                onChange={(event) => dock.focus(event.target.value)}>
                {all.map((s) => <option key={s.key} value={s.key}>{s.subjectLabel}</option>)}
              </select>
            ) : <strong>{subject.subjectLabel}</strong>}
            {onNatal && (whereLabel || hand) && (
              <span className={styles.maiaWhere}>
                · you have {whereLabel ?? 'the chart'} open{hand ? `, ${describeInHand(hand)} selected` : ''}, so you can say “this”
              </span>
            )}
            {!onNatal && hand && (
              <span className={styles.maiaWhere}>
                · {describeInHand(hand)} in the natal chart is selected, so you can say “this”
              </span>
            )}
            {leftOut && (
              <span className={styles.maiaWhere} role="status">
                · {describeInHand(leftOut)} is selected, but MAIA doesn’t use it in this reading
              </span>
            )}
            {(hand || leftOut || showing.length > 0) && (
              <button type="button" className={styles.back} onClick={clearAll}
                title="Clear what is selected and what MAIA is showing on the wheel">
                Clear
              </button>
            )}
            {showing.length > 0 && (
              <span className={styles.maiaWhere} role="status">
                · MAIA is showing on the wheel: {showing.map(describeShowItem).join(', ')}
              </span>
            )}
          </div>
          <p className={styles.maiaMode}>
            {mode === 'mentor'
              ? 'Mentor teaches the technique and uses this chart only as an example.'
              : 'Ask reads the chart with you. Follow-ups build on what has been said.'}
          </p>
          <div className={styles.maiaBody}>
            <ProAskMaiaConversation key={subject.key} request={subject.request} readsWhose={subject.readsWhose} mode={mode} stage />
          </div>
        </div>
      )}
    </section>
  );
}
