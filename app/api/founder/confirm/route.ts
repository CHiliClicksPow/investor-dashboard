import { NextResponse } from 'next/server';
import { getSessionUser, isAdminEmail } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { discoverForFounder } from '@/lib/founderLink';
import { syncDeal } from '@/lib/outreachSync';

export const runtime = 'nodejs';
export const maxDuration = 60;

// The founder pressed "Yes, these are my campaigns".
// The browser only says which deal each campaign belongs to. Which campaigns
// are the founder's is worked out again here, from Instantly, using the login
// email. A campaign that does not send from that mailbox can never be linked.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !user.email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (isAdminEmail(user.email)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  try {
    const body = await req.json().catch(() => ({}));
    const assignments: Record<string, string> = {};
    if (Array.isArray(body?.assignments)) {
      for (const a of body.assignments) {
        if (a && typeof a.campaignId === 'string' && typeof a.dealId === 'string') assignments[a.campaignId] = a.dealId;
      }
    }

    const admin = createAdminClient();
    const d = await discoverForFounder(admin, user.id, user.email);
    if (d.deals.length === 0 || d.found.length === 0) {
      return NextResponse.json({ ok: false, error: 'Nothing to confirm' }, { status: 409 });
    }
    const myDeals = new Set(d.deals.map((x) => x.id));

    // With one deal there is nothing to choose; with several, every campaign needs a deal.
    const plan: { campaign: (typeof d.found)[number]; dealId: string }[] = [];
    for (const c of d.found) {
      const dealId = d.deals.length === 1 ? d.deals[0].id : assignments[c.id];
      if (!dealId || !myDeals.has(dealId)) {
        return NextResponse.json({ ok: false, error: 'Choose a deal for every campaign' }, { status: 400 });
      }
      plan.push({ campaign: c, dealId });
    }

    const now = new Date().toISOString();
    const touched = new Set<string>();
    for (const { campaign, dealId } of plan) {
      const { error: seedErr } = await admin
        .from('outreach_links')
        .upsert({ deal_id: dealId }, { onConflict: 'deal_id', ignoreDuplicates: true });
      if (seedErr) throw new Error(seedErr.message);
      const { error } = await admin.from('outreach_campaigns').insert({
        deal_id: dealId,
        instantly_campaign_id: campaign.id,
        campaign_name: campaign.name,
        campaign_status: campaign.status,
        sender_emails: campaign.senders || [],
        campaign_started_at: campaign.startedAt,
        confirmed_by: user.email.toLowerCase(),
        confirmed_at: now,
      });
      // 23505: already linked a moment ago (double click). Fine.
      if (error && (error as any).code !== '23505') throw new Error(error.message);
      touched.add(dealId);
    }

    // First snapshot, so the dashboard is full the moment they land on it.
    for (const dealId of Array.from(touched)) {
      await syncDeal(admin, dealId, { force: true });
    }
    return NextResponse.json({ ok: true, linked: plan.length, dealId: Array.from(touched)[0] });
  } catch {
    return NextResponse.json({ ok: false, error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
