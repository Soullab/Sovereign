/**
 * Admin System Settings API
 *
 * GET - Retrieve all or specific settings
 * POST - Update a setting
 *
 * Admin-secret gated (LABTOOLS_ADMIN_PASSWORD via x-admin-password) — fail-closed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { isAdminRequest } from '@/lib/admin/requireAdmin';

export const dynamic = 'force-dynamic';

/** Type-safe row shape from system_settings table */
type SystemSettingRow = {
  key: string;
  value: unknown;
  description: string | null;
  updated_at: string | Date | null;
  updated_by: string | null;
};

/** Whitelist safe fields from system_settings rows */
function pickSettingFields(row: SystemSettingRow) {
  return {
    key: row.key,
    value: row.value,
    description: row.description,
    updated_at: row.updated_at,
    updated_by: row.updated_by,
  };
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const key = req.nextUrl.searchParams.get('key');

    if (key) {
      // Get specific setting
      const result = await query(
        `SELECT key, value, description, updated_at, updated_by FROM system_settings WHERE key = $1`,
        [key]
      );

      const row = result.rows[0] as SystemSettingRow | undefined;
      if (!row) {
        return NextResponse.json({ error: 'Setting not found' }, { status: 404 });
      }

      return NextResponse.json(pickSettingFields(row));
    }

    // Get all settings
    const result = await query(
      `SELECT key, value, description, updated_at, updated_by FROM system_settings ORDER BY key`
    );

    return NextResponse.json({ settings: (result.rows as SystemSettingRow[]).map(pickSettingFields) });
  } catch (error) {
    console.error('[admin/settings] GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const { key, value, updatedBy } = body;

    if (!key) {
      return NextResponse.json({ error: 'Missing key' }, { status: 400 });
    }

    const result = await query(
      `INSERT INTO system_settings (key, value, updated_at, updated_by)
       VALUES ($1, $2::jsonb, NOW(), $3)
       ON CONFLICT (key)
       DO UPDATE SET value = $2::jsonb, updated_at = NOW(), updated_by = $3
       RETURNING key, value, updated_at, updated_by`,
      [key, JSON.stringify(value), updatedBy || 'admin']
    );

    console.log(`[admin/settings] Updated ${key} = ${JSON.stringify(value)} by ${updatedBy || 'admin'}`);

    const row = result.rows[0] as SystemSettingRow | undefined;
    if (!row) {
      return NextResponse.json({ error: 'Setting update failed' }, { status: 500 });
    }
    return NextResponse.json(pickSettingFields(row));
  } catch (error) {
    console.error('[admin/settings] POST error:', error);
    return NextResponse.json({ error: 'Failed to update setting' }, { status: 500 });
  }
}
