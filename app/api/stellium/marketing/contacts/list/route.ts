export const dynamic = 'force-dynamic';

/**
 * MARKETING CONTACTS API
 *
 * Lead and prospect management
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getContacts,
  createContact,
  type ContactStatus,
  type ContactSource,
} from '@/lib/stellium/marketing';
import { sessionMember } from '@/lib/stellium/sessionPractice';

export async function GET(request: NextRequest) {
  // Static export: return stub response during pre-rendering
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ stub: true });
  }
  try {
    const { searchParams } = new URL(request.url);
    // The owner is the verified session's member (marketing tables reference members.id); a practitionerId
    // sent with the request is ignored.
    const member = await sessionMember(request);
    if ('response' in member) return member.response;
    const practitionerId = member.memberId;

    const options = {
      status: searchParams.get('status') as ContactStatus | undefined,
      source: searchParams.get('source') as ContactSource | undefined,
      tags: searchParams.get('tags')?.split(',').filter(Boolean),
      search: searchParams.get('search') || undefined,
      limit: parseInt(searchParams.get('limit') || '50'),
      offset: parseInt(searchParams.get('offset') || '0'),
      sortBy: (searchParams.get('sortBy') as 'name' | 'created_at' | 'lead_score' | 'last_email_at') || 'created_at',
      sortOrder: (searchParams.get('sortOrder') as 'asc' | 'desc') || 'desc',
    };

    const result = await getContacts(practitionerId, options);

    return NextResponse.json(result);
  } catch (error) {
    console.error('Failed to get contacts:', error);
    return NextResponse.json(
      { error: 'Failed to get contacts' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { practitionerId: _ignored, ...data } = body;

    const member = await sessionMember(request);
    if ('response' in member) return member.response;
    const practitionerId = member.memberId;

    if (!data.email) {
      return NextResponse.json(
        { error: 'email is required' },
        { status: 400 }
      );
    }

    const contact = await createContact(practitionerId, data);

    return NextResponse.json({ contact }, { status: 201 });
  } catch (error) {
    console.error('Failed to create contact:', error);

    // Handle duplicate email
    if (error instanceof Error && error.message.includes('duplicate')) {
      return NextResponse.json(
        { error: 'A contact with this email already exists' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: 'Failed to create contact' },
      { status: 500 }
    );
  }
}
