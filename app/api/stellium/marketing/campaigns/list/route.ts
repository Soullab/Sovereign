export const dynamic = 'force-dynamic';

/**
 * MARKETING CAMPAIGNS API
 *
 * Email sequences and broadcast campaigns
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getCampaigns,
  createCampaign,
  type CampaignType,
  type CampaignStatus,
} from '@/lib/stellium/marketing';
import { memberOwnsRow, sessionMember } from '@/lib/stellium/sessionPractice';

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
      type: searchParams.get('type') as CampaignType | undefined,
      status: searchParams.get('status') as CampaignStatus | undefined,
      limit: parseInt(searchParams.get('limit') || '50'),
      offset: parseInt(searchParams.get('offset') || '0'),
    };

    const result = await getCampaigns(practitionerId, options);

    return NextResponse.json(result);
  } catch (error) {
    console.error('Failed to get campaigns:', error);
    return NextResponse.json(
      { error: 'Failed to get campaigns' },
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

    if (!data.name || !data.type) {
      return NextResponse.json(
        { error: 'name and type are required' },
        { status: 400 }
      );
    }

    // A template the campaign names must be this member's own.
    if (data.template_id && !(await memberOwnsRow('email_templates', practitionerId, data.template_id))) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }

    const campaign = await createCampaign(practitionerId, data);

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (error) {
    console.error('Failed to create campaign:', error);
    return NextResponse.json(
      { error: 'Failed to create campaign' },
      { status: 500 }
    );
  }
}
