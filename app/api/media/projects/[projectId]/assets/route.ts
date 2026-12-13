export const dynamic = 'force-dynamic';
export async function generateStaticParams() { return []; }

/**
 * MEDIA ASSETS API
 *
 * GET /api/media/projects/[projectId]/assets
 */

import { NextRequest, NextResponse } from 'next/server';
import db from '@/lib/db/postgres';
import { resolveMediaOwner } from '@/lib/media/mediaOwner';

type RouteParams = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params;
    const owner = await resolveMediaOwner(request);
    if (!owner.ok) return owner.response;

    const projectResult = await db.query(
      'SELECT id FROM media_projects WHERE id = $1 AND practitioner_id = $2',
      [projectId, owner.practitionerId]
    );
    if (projectResult.rows.length === 0) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const assetsResult = await db.query(
      'SELECT * FROM media_assets WHERE project_id = $1 ORDER BY created_at',
      [projectId]
    );

    return NextResponse.json({
      success: true,
      data: assetsResult.rows,
    });
  } catch (err) {
    console.error('[Media] Assets error:', err);
    return NextResponse.json({ error: 'Failed to list assets' }, { status: 500 });
  }
}
