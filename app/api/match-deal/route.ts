import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { runMatching } from '@/lib/matching';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Runs (or re-runs) investor matching for a deal, applying the deal's
// "what kind of investors do I want" preference if it has one.
export async function POST(req: Request) {
  try {
    const { dealId } = await req.json();
    if (!dealId) return NextResponse.json({ error: 'dealId is required' }, { status: 400 });

    const result = await runMatching(createAdminClient(), dealId);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('match-deal error:', err);
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
