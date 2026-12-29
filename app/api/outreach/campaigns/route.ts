import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { listCampaigns } from '@/lib/instantly';

export const runtime = 'nodejs';
export const maxDuration = 30;

// Admin only: the list of campaigns in your Instantly account, for the
// "which campaign is this deal?" dropdown.
export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  try {
    const campaigns = await listCampaigns();
    return NextResponse.json({ campaigns });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Could not reach Instantly' }, { status: 502 });
  }
}
