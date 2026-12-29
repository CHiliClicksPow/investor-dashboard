import { CampaignGoneError, getCampaign, getCampaignAnalytics, listAllLeads, listCampaignReplies, listMailboxEmails } from '@/lib/instantly';

// Copies the current state of a deal's Instantly campaigns into our own tables
// (outreach_leads, outreach_replies, outreach_mailbox), so the founder dashboard
// loads instantly and never talks to Instantly itself. `admin` is the
// service-role Supabase client.
//
// A campaign that was deleted in Instantly is NOT removed here: it is marked
// archived and its investors and replies stay as history.

export interface SyncResult {
  ok: boolean;
  refreshed: boolean;
  leads?: number;
  replies?: number;
  mailbox?: number;
  archived?: number;
  reason?: string;
  error?: string;
}

const LOCK_SECONDS = 120;

export async function syncDeal(
  admin: any,
  dealId: string,
  opts: { force?: boolean; minAgeSeconds?: number } = {}
): Promise<SyncResult> {
  const { data: campaigns, error: campErr } = await admin
    .from('outreach_campaigns')
    .select('id, instantly_campaign_id, sender_emails, archived_at')
    .eq('deal_id', dealId);
  if (campErr) return { ok: false, refreshed: false, error: campErr.message };
  if (!campaigns || campaigns.length === 0) return { ok: true, refreshed: false, reason: 'not-linked' };

  // The settings/lock row. Created on first link; make sure it exists.
  const { error: seedErr } = await admin
    .from('outreach_links')
    .upsert({ deal_id: dealId }, { onConflict: 'deal_id', ignoreDuplicates: true });
  if (seedErr) return { ok: false, refreshed: false, error: seedErr.message };
  const { data: link, error: linkErr } = await admin
    .from('outreach_links')
    .select('deal_id, last_synced_at')
    .eq('deal_id', dealId)
    .maybeSingle();
  if (linkErr) return { ok: false, refreshed: false, error: linkErr.message };

  const minAge = opts.minAgeSeconds ?? 300;
  if (!opts.force && link?.last_synced_at) {
    const age = (Date.now() - new Date(link.last_synced_at).getTime()) / 1000;
    if (age < minAge) return { ok: true, refreshed: false, reason: 'fresh' };
  }

  // Only one sync at a time per deal (two founders opening the page together).
  const { data: gotLock, error: lockErr } = await admin.rpc('outreach_try_lock', {
    p_deal_id: dealId,
    p_stale_seconds: LOCK_SECONDS,
  });
  if (lockErr) return { ok: false, refreshed: false, error: lockErr.message };
  if (!gotLock) return { ok: true, refreshed: false, reason: 'busy' };

  try {
    // Stamp every row with this sync's time; anything left with an older stamp
    // (in a campaign that is still live) is no longer in the campaign and is removed afterwards.
    const stamp = new Date().toISOString();
    let leadTotal = 0;
    const live: { id: string; campaignId: string; senders: string[] }[] = [];
    let archivedNow = 0;

    for (const c of campaigns) {
      const campaignId = c.instantly_campaign_id as string;

      // Is the campaign still in Instantly? If not, keep its history and move on.
      try {
        await getCampaign(campaignId);
      } catch (err) {
        if (err instanceof CampaignGoneError) {
          if (!c.archived_at) {
            await admin.from('outreach_campaigns').update({ archived_at: stamp }).eq('id', c.id);
            archivedNow++;
          }
          continue;
        }
        throw err;
      }
      if (c.archived_at) await admin.from('outreach_campaigns').update({ archived_at: null }).eq('id', c.id);
      live.push({ id: c.id, campaignId, senders: c.sender_emails || [] });

      const leads = await listAllLeads(campaignId);
      leadTotal += leads.length;
      for (let i = 0; i < leads.length; i += 500) {
        const rows = leads.slice(i, i + 500).map((l) => ({ ...l, deal_id: dealId, campaign_id: campaignId, updated_at: stamp }));
        const { error } = await admin.from('outreach_leads').upsert(rows, { onConflict: 'deal_id,instantly_lead_id' });
        if (error) throw new Error(`Saving leads failed: ${error.message}`);
      }

      // Instantly's own totals for this campaign (a cross-check; optional).
      try {
        const a = await getCampaignAnalytics(campaignId);
        if (a) {
          const upd: Record<string, unknown> = {
            campaign_status: a.status,
            instantly_leads_count: a.leads,
            instantly_contacted_count: a.contacted,
            instantly_reply_count: a.replied,
          };
          if (a.name) upd.campaign_name = a.name;
          await admin.from('outreach_campaigns').update(upd).eq('id', c.id);
        }
      } catch {
        // The sync still works without the cross-check numbers.
      }
    }

    // Remove investors that left a LIVE campaign. Leads of archived campaigns are never touched.
    if (live.length > 0) {
      const ids = live.map((l) => `"${l.campaignId.replace(/"/g, '')}"`).join(',');
      const { error: delErr } = await admin
        .from('outreach_leads')
        .delete()
        .eq('deal_id', dealId)
        .lt('updated_at', stamp)
        .or(`campaign_id.in.(${ids}),campaign_id.is.null`);
      if (delErr) throw new Error(`Cleaning old leads failed: ${delErr.message}`);
    }

    const { error: enrichErr } = await admin.rpc('outreach_enrich_leads', { p_deal_id: dealId });
    if (enrichErr) throw new Error(`Matching investor names failed: ${enrichErr.message}`);

    // Replies and the mailbox are separate: if the API key lacks "emails:read"
    // the dashboard numbers must still update, so a problem here is recorded, not thrown.
    let replyTotal = 0;
    let mailTotal = 0;
    let repliesError: string | null = null;
    try {
      for (const c of live) {
        const replies = await listCampaignReplies(c.campaignId, 3);
        replyTotal += replies.length;
        for (let i = 0; i < replies.length; i += 200) {
          const rows = replies
            .slice(i, i + 200)
            .map((r) => ({ ...r, deal_id: dealId, campaign_id: c.campaignId, updated_at: stamp }));
          const { error } = await admin.from('outreach_replies').upsert(rows, { onConflict: 'deal_id,instantly_email_id' });
          if (error) throw new Error(error.message);
        }
      }

      // The founders' own mailboxes: only sending mailboxes that match a founder login of this deal.
      const { data: fRows } = await admin.from('deal_founders').select('email').eq('deal_id', dealId);
      const founderEmails = new Set<string>((fRows || []).map((r: any) => String(r.email || '').toLowerCase()));
      const mailboxes = new Set<string>();
      for (const c of campaigns) for (const e of c.sender_emails || []) if (founderEmails.has(String(e).toLowerCase())) mailboxes.add(String(e).toLowerCase());

      for (const mailbox of Array.from(mailboxes)) {
        const batches = [...(await listMailboxEmails(mailbox, 'received', 3)), ...(await listMailboxEmails(mailbox, 'sent', 2))];
        mailTotal += batches.length;
        for (let i = 0; i < batches.length; i += 200) {
          const rows = batches.slice(i, i + 200).map((m) => ({ ...m, deal_id: dealId, mailbox, updated_at: stamp }));
          const { error } = await admin.from('outreach_mailbox').upsert(rows, { onConflict: 'deal_id,instantly_email_id' });
          if (error) throw new Error(error.message);
        }
      }
    } catch (err: any) {
      repliesError = `Replies and mailbox could not be loaded: ${String(err?.message || err).slice(0, 250)}`;
    }

    await admin
      .from('outreach_links')
      .update({
        last_synced_at: new Date().toISOString(),
        last_sync_error: null,
        last_replies_error: repliesError,
        sync_started_at: null,
      })
      .eq('deal_id', dealId);
    return { ok: true, refreshed: true, leads: leadTotal, replies: replyTotal, mailbox: mailTotal, archived: archivedNow };
  } catch (err: any) {
    const message = String(err?.message || err).slice(0, 300);
    await admin.from('outreach_links').update({ last_sync_error: message, sync_started_at: null }).eq('deal_id', dealId);
    return { ok: false, refreshed: false, error: message };
  }
}
