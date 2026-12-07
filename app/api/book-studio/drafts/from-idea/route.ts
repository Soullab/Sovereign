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
import { requireFounder } from '@/lib/founder/founderAuth';
import { promises as fs } from 'fs';
import path from 'path';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

// An idea id is a plain token: letters, digits, "-" and "_", nothing that can
// name another folder (security review 2026-12-07, #1962).
const IDEA_ID = /^[A-Za-z0-9_-]{1,80}$/;

export async function POST(req: NextRequest) {
  // Founder only: this writes into the repository's drafts folder.
  const auth = await requireFounder();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  try {
    const { ideaId, title, content } = await req.json();

    if (!ideaId || !title || !content || typeof ideaId !== 'string' || typeof title !== 'string' || typeof content !== 'string') {
      return NextResponse.json(
        { error: 'Missing ideaId, title, or content' },
        { status: 400 },
      );
    }
    if (!IDEA_ID.test(ideaId)) {
      return NextResponse.json({ error: 'Invalid ideaId' }, { status: 400 });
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

    const filePath = path.join(draftsDir, `${slug}.md`);
    // Belt and braces: the file must land directly inside the drafts folder.
    if (path.dirname(path.resolve(filePath)) !== path.resolve(draftsDir)) {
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
