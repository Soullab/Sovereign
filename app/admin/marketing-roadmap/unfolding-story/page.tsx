/**
 * The Unfolding Story — INTERNAL creative prototype for Writer's Studio (#2422).
 *
 * Lives under the admin-gated marketing workspace so it adds no public route.
 * Static: no data fetching, no model calls, no forms, not indexed.
 * Content: lib/marketing/unfoldingStory/writersStudio.ts
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  UNFOLDING_STORY_CHAPTERS,
  UNFOLDING_STORY_EXIT,
  UNFOLDING_STORY_META,
  type Chapter,
} from '@/lib/marketing/unfoldingStory/writersStudio';
import Encounter from './Encounter';
import styles from './unfolding.module.css';

export const metadata: Metadata = {
  title: `${UNFOLDING_STORY_META.title} · internal preview`,
  robots: { index: false, follow: false },
};

function ChapterSection({ chapter }: { chapter: Chapter }) {
  const headingId = `${chapter.id}-heading`;
  return (
    <section
      id={chapter.id}
      className={`${styles.chapter} ${styles[chapter.atmosphere]}`}
      aria-labelledby={headingId}
    >
      {chapter.image && chapter.image.alt === '' && (
        <img className={styles.ambient} src={chapter.image.src} alt="" aria-hidden="true" />
      )}
      <div className={styles.inner}>
        <p className={styles.eyebrow}>
          Chapter {chapter.numeral} · {chapter.title}
        </p>
        <h2 id={headingId} className={styles.headline}>{chapter.headline}</h2>
        <div className={styles.body}>
          {chapter.body.map((p) => <p key={p}>{p}</p>)}
        </div>
        {chapter.coda && <p className={styles.coda}>{chapter.coda}</p>}

        {chapter.manuscript && (
          <figure className={styles.studio}>
            {chapter.image && chapter.image.alt !== '' && (
              <img className={styles.studioImage} src={chapter.image.src} alt={chapter.image.alt} />
            )}
            <div className={styles.page}>
              <p className={styles.pageMeta}>{UNFOLDING_STORY_META.studio} · {chapter.manuscript.chapterLabel}</p>
              <h3 className={styles.pageTitle}>{chapter.manuscript.title}</h3>
              <p className={styles.pageText}>{chapter.manuscript.excerpt}</p>
              <aside className={styles.maiaNote} aria-label="MAIA, illustrative note">
                <span className={styles.speaker}>MAIA · illustrative</span>
                {chapter.manuscript.maiaNote}
              </aside>
            </div>
          </figure>
        )}

        {chapter.encounter && (
          <Encounter question={chapter.encounter.question} prompts={chapter.encounter.prompts} />
        )}

        {chapter.id === 'the-invitation' && (
          <Link className={styles.exit} href={UNFOLDING_STORY_EXIT.href}>
            {UNFOLDING_STORY_EXIT.label} →
          </Link>
        )}

        {chapter.label && <p className={styles.claimLabel}>{chapter.label}</p>}
      </div>
    </section>
  );
}

export default function UnfoldingStoryPage() {
  return (
    <main className={styles.story}>
      <a className={styles.skip} href="#the-call">Skip to the story</a>
      <header className={styles.banner}>
        <span className={styles.brand}>Soullab</span>
        <span className={styles.stage}>{UNFOLDING_STORY_META.stage}</span>
      </header>

      <div className={styles.opening}>
        <p className={styles.eyebrow}>{UNFOLDING_STORY_META.studio}</p>
        <h1 className={styles.title}>{UNFOLDING_STORY_META.title}</h1>
        <nav aria-label="Chapters" className={styles.contents}>
          <ol>
            {UNFOLDING_STORY_CHAPTERS.map((c) => (
              <li key={c.id}><a href={`#${c.id}`}>{c.numeral}. {c.title}</a></li>
            ))}
          </ol>
        </nav>
      </div>

      {UNFOLDING_STORY_CHAPTERS.map((c) => <ChapterSection key={c.id} chapter={c} />)}

      <footer className={styles.footer}>
        <p>{UNFOLDING_STORY_META.principle}</p>
        <p className={styles.disclaimer}>{UNFOLDING_STORY_META.disclaimer}</p>
        <Link href="/admin/marketing-roadmap">← Marketing workspace</Link>
      </footer>
    </main>
  );
}
