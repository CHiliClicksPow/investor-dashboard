import { NextResponse } from 'next/server';
import { getSessionUser, isAdminEmail } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { syncDeal } from '@/lib/outreachSync';

export const runtime = 'nodejs';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Refreshes a deal's numbers from Instantly.
//  - Admin: always refreshes when asked.
//  - Founder (of that deal only): refreshes at most once every 5 minutes, so a
//    busy dashboard can't hammer Instantly.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  try {
    const { dealId, force } = await req.json();
    if (!UUID.test(String(dealId || ''))) return NextResponse.json({ error: 'dealId is required' }, { status: 400 });
    const admin = createAdminClient();

    if (isAdminEmail(user.email)) {
      const result = await syncDeal(admin, dealId, { force: force === true, minAgeSeconds: 60 });
      return NextResponse.json(result, { status: result.ok ? 200 : 502 });
    }

    const { data: mine } = await admin
      .from('deal_founders')
      .select('id')
      .eq('deal_id', dealId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mine) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const result = await syncDeal(admin, dealId, { minAgeSeconds: 300 });
    // Founders never see technical error text.
    return NextResponse.json({ ok: result.ok, refreshed: result.refreshed });
  } catch {
    return NextResponse.json({ ok: false, refreshed: false });
  }
}
