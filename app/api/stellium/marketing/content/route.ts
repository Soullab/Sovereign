export const dynamic = 'force-dynamic';

/**
 * SOCIAL CONTENT API
 *
 * MAIA-generated social media content
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getSocialContent,
  createSocialContent,
  type ContentPlatform,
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
      platform: searchParams.get('platform') as ContentPlatform | undefined,
      status: searchParams.get('status') || undefined,
      startDate: searchParams.get('startDate') ? new Date(searchParams.get('startDate')!) : undefined,
      endDate: searchParams.get('endDate') ? new Date(searchParams.get('endDate')!) : undefined,
      limit: parseInt(searchParams.get('limit') || '50'),
      offset: parseInt(searchParams.get('offset') || '0'),
    };

    const content = await getSocialContent(practitionerId, options);

    return NextResponse.json({ content });
  } catch (error) {
    console.error('Failed to get content:', error);
    return NextResponse.json(
      { error: 'Failed to get content' },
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

    if (!data.content_text) {
      return NextResponse.json(
        { error: 'content_text is required' },
        { status: 400 }
      );
    }

    const content = await createSocialContent(practitionerId, data);

    return NextResponse.json({ content }, { status: 201 });
  } catch (error) {
    console.error('Failed to create content:', error);
    return NextResponse.json(
      { error: 'Failed to create content' },
      { status: 500 }
    );
  }
}
