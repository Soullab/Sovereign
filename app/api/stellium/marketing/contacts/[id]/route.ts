export const dynamic = 'force-dynamic';
export async function generateStaticParams() { return []; }

/**
 * SINGLE CONTACT API
 *
 * Individual contact operations
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getContact,
  updateContact,
  addContactTags,
  removeContactTags,
  convertContactToClient,
} from '@/lib/stellium/marketing';
import { query } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

/**
 * A contact is reached only by its own practitioner: the verified session member (marketing_contacts.practitioner_id
 * references members.id). Anyone else gets the same answer as for a contact that does not exist.
 */
async function ownContact(request: NextRequest, id: string): Promise<{ memberId: string } | { response: NextResponse }> {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) {
    return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  }
  const owned = await query('SELECT 1 FROM marketing_contacts WHERE id = $1 AND practitioner_id = $2', [id, memberId]);
  if (owned.rows.length === 0) {
    return { response: NextResponse.json({ error: 'Contact not found' }, { status: 404 }) };
  }
  return { memberId };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const own = await ownContact(request, id);
    if ('response' in own) return own.response;
    const contact = await getContact(id);

    if (!contact) {
      return NextResponse.json(
        { error: 'Contact not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ contact });
  } catch (error) {
    console.error('Failed to get contact:', error);
    return NextResponse.json(
      { error: 'Failed to get contact' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const own = await ownContact(request, id);
    if ('response' in own) return own.response;
    const body = await request.json();
    const { action, ...data } = body;

    let contact;

    switch (action) {
      case 'add_tags':
        if (!data.tags || !Array.isArray(data.tags)) {
          return NextResponse.json(
            { error: 'tags array is required' },
            { status: 400 }
          );
        }
        contact = await addContactTags(id, data.tags);
        break;

      case 'remove_tags':
        if (!data.tags || !Array.isArray(data.tags)) {
          return NextResponse.json(
            { error: 'tags array is required' },
            { status: 400 }
          );
        }
        contact = await removeContactTags(id, data.tags);
        break;

      case 'convert':
        if (!data.clientId) {
          return NextResponse.json(
            { error: 'clientId is required' },
            { status: 400 }
          );
        }
        {
          // The client it converts into must belong to the same member's own practice.
          const ownClient = await query(
            `SELECT 1 FROM practitioner_clients c JOIN practitioners p ON p.id = c.practitioner_id
              WHERE c.id = $1 AND p.member_id = $2`,
            [data.clientId, own.memberId],
          );
          if (ownClient.rows.length === 0) {
            return NextResponse.json({ error: 'Client not found' }, { status: 404 });
          }
        }
        contact = await convertContactToClient(id, data.clientId, data.conversionValue);
        break;

      default:
        contact = await updateContact(id, data);
    }

    return NextResponse.json({ contact });
  } catch (error) {
    console.error('Failed to update contact:', error);
    return NextResponse.json(
      { error: 'Failed to update contact' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Only the contact's own practitioner (the verified session's member) may delete it.
    const memberId = await getMemberIdFromRequest(request);
    if (!memberId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const removed = await query(
      'DELETE FROM marketing_contacts WHERE id = $1 AND practitioner_id = $2 RETURNING id',
      [id, memberId],
    );
    if ((removed.rowCount ?? removed.rows.length) === 0) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete contact:', error);
    return NextResponse.json(
      { error: 'Failed to delete contact' },
      { status: 500 }
    );
  }
}
