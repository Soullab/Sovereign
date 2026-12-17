export const dynamic = 'force-dynamic';

/**
 * EMAIL TEMPLATES API
 *
 * Reusable email templates with MAIA voice
 */

import { NextRequest, NextResponse } from 'next/server';
import { getEmailTemplates, createEmailTemplate } from '@/lib/stellium/marketing';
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
      category: searchParams.get('category') || undefined,
      status: searchParams.get('status') || undefined,
    };

    const templates = await getEmailTemplates(practitionerId, options);

    return NextResponse.json({ templates });
  } catch (error) {
    console.error('Failed to get templates:', error);
    return NextResponse.json(
      { error: 'Failed to get templates' },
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

    if (!data.name || !data.subject || !data.body_html) {
      return NextResponse.json(
        { error: 'name, subject, and body_html are required' },
        { status: 400 }
      );
    }

    const template = await createEmailTemplate(practitionerId, data);

    return NextResponse.json({ template }, { status: 201 });
  } catch (error) {
    console.error('Failed to create template:', error);
    return NextResponse.json(
      { error: 'Failed to create template' },
      { status: 500 }
    );
  }
}
