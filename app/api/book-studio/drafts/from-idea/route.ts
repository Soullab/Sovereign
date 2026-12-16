/**
 * POST /api/book-studio/drafts/from-idea
 *
 * Bridge from MAIA Ideas to Book Studio drafts.
 *
 *   MAIA Ideas = quick capture + live thinking
 *   Book Studio = intentional writing + editorial form
 *
 * Move only when "this wants form."
 *
 * Writes a markdown draft into docs/book-studio/drafts/<slug>.md and
 * returns the studio URL. Drafts surface on /book-studio under the
 * "Drafts from MAIA Ideas" section.
 */

import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { requireFounder } from '@/lib/founder/founderAuth';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

/** Idea ids become part of a file name: letters, digits, '-' and '_' only. */
const IDEA_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export async function POST(req: NextRequest) {
  const auth = await requireFounder();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const { ideaId, title, content } = await req.json();

    if (!ideaId || !title || !content) {
      return NextResponse.json(
        { error: 'Missing ideaId, title, or content' },
        { status: 400 },
      );
    }

    if (typeof ideaId !== 'string' || !IDEA_ID_PATTERN.test(ideaId)) {
      return NextResponse.json({ error: 'Invalid ideaId' }, { status: 400 });
    }
    if (typeof title !== 'string' || typeof content !== 'string') {
      return NextResponse.json({ error: 'Invalid title or content' }, { status: 400 });
    }

    const draftsDir = path.join(process.cwd(), 'docs', 'book-studio', 'drafts');
    await fs.mkdir(draftsDir, { recursive: true });

    const date = new Date().toISOString();
    const slug = `${slugify(title)}-${ideaId}`;

    const markdown = `# Draft — ${title}

Source: MAIA Ideas
Idea ID: ${ideaId}
Created: ${date}

---

${content}
`;

    const filePath = path.resolve(draftsDir, `${slug}.md`);
    // Defence in depth: the draft must land directly inside the drafts folder.
    if (path.dirname(filePath) !== path.resolve(draftsDir)) {
      return NextResponse.json({ error: 'Invalid ideaId' }, { status: 400 });
    }
    await fs.writeFile(filePath, markdown, 'utf8');

    return NextResponse.json({
      ok: true,
      draftSlug: slug,
      studioUrl: `/book-studio/drafts/${slug}`,
    });
  } catch (error) {
    console.error('[BookStudioDraftFromIdea]', error);
    return NextResponse.json(
      { error: 'Failed to create Studio draft' },
      { status: 500 },
    );
  }
}
