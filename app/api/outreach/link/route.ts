import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { getCampaign } from '@/lib/instantly';
import { syncDeal } from '@/lib/outreachSync';

export const runtime = 'nodejs';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function deny() {
  return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
}

// Admin: add an Instantly campaign to a deal (a deal can have several) and pull
// the first snapshot. Founders normally do this themselves on the confirm screen.
export async function POST(req: Request) {
  if (!(await requireAdmin())) return deny();
  try {
    const { dealId, campaignId } = await req.json();
    if (!UUID.test(String(dealId || '')) || !String(campaignId || '').trim()) {
      return NextResponse.json({ error: 'dealId and campaignId are required' }, { status: 400 });
    }
    const admin = createAdminClient();

    const campaign = await getCampaign(String(campaignId).trim()); // also proves the ID is real

    const { data: existing } = await admin
      .from('outreach_campaigns')
      .select('deal_id')
      .eq('instantly_campaign_id', campaign.id)
      .maybeSingle();
    if (existing && existing.deal_id !== dealId) {
      return NextResponse.json({ error: 'That campaign is already linked to another deal. Unlink it there first.' }, { status: 409 });
    }

    if (!existing) {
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
        confirmed_by: 'admin',
        confirmed_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
    }

    const result = await syncDeal(admin, dealId, { force: true });
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}

// Show or hide investor names (and the replies mailbox), or the full mailbox, on the founder's dashboard.
export async function PATCH(req: Request) {
  if (!(await requireAdmin())) return deny();
  try {
    const { dealId, showNames, showMailbox } = await req.json();
    const names = typeof showNames === 'boolean' ? showNames : undefined;
    const mailbox = typeof showMailbox === 'boolean' ? showMailbox : undefined;
    if (!UUID.test(String(dealId || '')) || (names === undefined && mailbox === undefined)) {
      return NextResponse.json({ error: 'dealId and showNames or showMailbox are required' }, { status: 400 });
    }
    const admin = createAdminClient();
    const { error: seedErr } = await admin
      .from('outreach_links')
      .upsert({ deal_id: dealId }, { onConflict: 'deal_id', ignoreDuplicates: true });
    if (seedErr) throw new Error(seedErr.message);
    const update: Record<string, boolean> = {};
    if (names !== undefined) update.show_investor_names = names;
    if (mailbox !== undefined) update.show_mailbox = mailbox;
    const { error } = await admin.from('outreach_links').update(update).eq('deal_id', dealId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}

// Unlink one campaign (pass campaignId), or all of a deal's campaigns (no campaignId).
// The founder then sees the confirm screen again if the campaign still sends from their mailbox.
export async function DELETE(req: Request) {
  if (!(await requireAdmin())) return deny();
  try {
    const { dealId, campaignId } = await req.json();
    if (!UUID.test(String(dealId || ''))) return NextResponse.json({ error: 'dealId is required' }, { status: 400 });
    const admin = createAdminClient();

    if (campaignId) {
      const id = String(campaignId);
      await admin.from('outreach_leads').delete().eq('deal_id', dealId).eq('campaign_id', id);
      await admin.from('outreach_replies').delete().eq('deal_id', dealId).eq('campaign_id', id);
      const { error } = await admin.from('outreach_campaigns').delete().eq('deal_id', dealId).eq('instantly_campaign_id', id);
      if (error) throw new Error(error.message);
    } else {
      await admin.from('outreach_leads').delete().eq('deal_id', dealId);
      await admin.from('outreach_replies').delete().eq('deal_id', dealId);
      await admin.from('outreach_mailbox').delete().eq('deal_id', dealId);
      const { error } = await admin.from('outreach_campaigns').delete().eq('deal_id', dealId);
      if (error) throw new Error(error.message);
    }

    const { count } = await admin.from('outreach_campaigns').select('id', { count: 'exact', head: true }).eq('deal_id', dealId);
    if (!count) await admin.from('outreach_links').delete().eq('deal_id', dealId);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
