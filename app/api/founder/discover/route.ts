import { NextResponse } from 'next/server';
import { getSessionUser, isAdminEmail } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { discoverForFounder } from '@/lib/founderLink';

export const runtime = 'nodejs';
export const maxDuration = 30;

// A founder asks: "which of my campaigns can be connected?"
// Matching is by the founder's own login email = a sending mailbox of the campaign.
// The answer never contains technical details; failures become a plain "unavailable".
export async function GET() {
  const user = await getSessionUser();
  if (!user || !user.email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (isAdminEmail(user.email)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  try {
    const d = await discoverForFounder(createAdminClient(), user.id, user.email);
    return NextResponse.json({
      deals: d.deals,
      found: d.found.map((c) => ({ id: c.id, name: c.name, status: c.status, startedAt: c.startedAt })),
    });
  } catch {
    return NextResponse.json({ unavailable: true }, { status: 200 });
  }
}
