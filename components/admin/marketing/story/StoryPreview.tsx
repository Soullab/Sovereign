'use client';

/**
 * The Unfolding Story, rendered for a private Creative Field preview (founder ruling D1, #2422).
 *
 * Everything it shows arrives as props, fetched at runtime from the role-checked
 * `/api/admin/creative-field?preview=unfolding-story`. This file holds no story copy, so
 * nothing of the draft ships in a client bundle. It makes no request of its own.
 */
import Link from 'next/link';
import type { Chapter, StoryPreview as StoryPreviewPayload } from '@/lib/marketing/unfoldingStory/types';
import Encounter from './Encounter';
import styles from './unfolding.module.css';

function ChapterSection({ chapter, preview }: { chapter: Chapter; preview: StoryPreviewPayload }) {
  const headingId = `${chapter.id}-heading`;
  return (
    <section
      id={chapter.id}
      className={`${styles.chapter} ${styles[chapter.atmosphere]}`}
      aria-labelledby={headingId}
      data-claim={chapter.claim}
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
              <p className={styles.pageMeta}>{preview.meta.studio} · {chapter.manuscript.chapterLabel}</p>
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
          <Link className={styles.exit} href={preview.exit.href}>
            {preview.exit.label} →
          </Link>
        )}

        {chapter.label && <p className={styles.claimLabel}>{chapter.label}</p>}
      </div>
    </section>
  );
}

export default function StoryPreview({ preview }: { preview: StoryPreviewPayload }) {
  const first = preview.chapters[0]?.id;
  return (
    <div className={styles.frame}>
      <main className={styles.story}>
        {first && <a className={styles.skip} href={`#${first}`}>Skip to the story</a>}
        <header className={styles.banner}>
          <span className={styles.brand}>Soullab</span>
          <span className={styles.stage}>{preview.meta.stage}</span>
        </header>

        <div className={styles.opening}>
          <p className={styles.eyebrow}>{preview.meta.studio}</p>
          <h1 className={styles.title}>{preview.meta.title}</h1>
          <nav aria-label="Chapters" className={styles.contents}>
            <ol>
              {preview.chapters.map((c) => (
                <li key={c.id}><a href={`#${c.id}`}>{c.numeral}. {c.title}</a></li>
              ))}
            </ol>
          </nav>
        </div>

        {preview.chapters.map((c) => <ChapterSection key={c.id} chapter={c} preview={preview} />)}

        <footer className={styles.footer}>
          <p>{preview.meta.principle}</p>
          <p className={styles.disclaimer}>{preview.meta.disclaimer}</p>
        </footer>
      </main>
    </div>
  );
}
