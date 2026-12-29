import { findCampaignsForMailbox, type InstantlyCampaign } from '@/lib/instantly';

export interface FounderDealRow {
  id: string;
  company_name: string;
  linked: boolean;
}

export interface Discovery {
  deals: FounderDealRow[];
  found: InstantlyCampaign[]; // launched campaigns sending from the founder's mailbox, not linked yet
}

// What a founder's login can be connected to right now.
//  - deals: the deals this login was given access to
//  - found: campaigns in Instantly that send from the login's own email and are
//           not linked to any deal yet
// Throws if Instantly can't be reached (callers show a plain "try again").
export async function discoverForFounder(admin: any, userId: string, email: string): Promise<Discovery> {
  const { data: rows, error } = await admin
    .from('deal_founders')
    .select('deal_id, deals(id, company_name)')
    .eq('user_id', userId);
  if (error) throw new Error(error.message);

  const dealIds = (rows || []).map((r: any) => r.deal_id as string);
  if (dealIds.length === 0) return { deals: [], found: [] };

  const { data: linkedRows, error: linkedErr } = await admin
    .from('outreach_campaigns')
    .select('deal_id')
    .in('deal_id', dealIds);
  if (linkedErr) throw new Error(linkedErr.message);
  const linkedDeals = new Set((linkedRows || []).map((r: any) => r.deal_id as string));

  const deals: FounderDealRow[] = (rows || []).map((r: any) => ({
    id: r.deal_id,
    company_name: r.deals?.company_name || 'Your raise',
    linked: linkedDeals.has(r.deal_id),
  }));

  const matches = await findCampaignsForMailbox(email);
  if (matches.length === 0) return { deals, found: [] };

  // Campaigns that are already linked to any deal (this founder's or anyone else's) are not offered again.
  const { data: taken, error: takenErr } = await admin
    .from('outreach_campaigns')
    .select('instantly_campaign_id')
    .in('instantly_campaign_id', matches.map((m) => m.id));
  if (takenErr) throw new Error(takenErr.message);
  const takenIds = new Set((taken || []).map((t: any) => t.instantly_campaign_id as string));

  return { deals, found: matches.filter((m) => !takenIds.has(m.id)) };
}
