'use client';

/**
 * Prewritten Encounter. Switching prompts only swaps text the preview already
 * received from the role-checked route: no fetch here, no input, no storage, no analytics.
 */
import { useState } from 'react';
import type { EncounterPrompt } from '@/lib/marketing/unfoldingStory/types';
import styles from './unfolding.module.css';

export default function Encounter({ question, prompts }: { question: string; prompts: EncounterPrompt[] }) {
  const [activeId, setActiveId] = useState(prompts[0]?.id);
  const active = prompts.find((p) => p.id === activeId) ?? prompts[0];
  if (!active) return null;

  return (
    <div className={styles.encounter}>
      <p className={styles.encounterQuestion} id="encounter-question">{question}</p>
      <div className={styles.encounterChoices} role="group" aria-labelledby="encounter-question">
        {prompts.map((p) => (
          <button
            key={p.id}
            type="button"
            className={styles.choice}
            aria-pressed={p.id === active.id}
            onClick={() => setActiveId(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className={styles.dialogue} aria-live="polite">
        <p className={styles.writerLine}>
          <span className={styles.speaker}>Writer</span>
          {active.exchange.writer}
        </p>
        <p className={styles.maiaLine}>
          <span className={styles.speaker}>MAIA</span>
          {active.exchange.maia}
        </p>
      </div>
    </div>
  );
}
