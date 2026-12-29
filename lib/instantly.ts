// Reads campaign and lead data from Instantly (API v2). Read-only: this file
// never sends, edits or deletes anything in Instantly.
//
// Needs INSTANTLY_API_KEY (set in Vercel only). Create the key in Instantly
// with just the permissions "campaigns:read", "leads:read" and "emails:read".

const BASE = process.env.INSTANTLY_API_BASE || 'https://api.instantly.ai/api/v2';

export interface InstantlyCampaign {
  id: string;
  name: string;
  status: number | null;       // 0 draft, 1 active, 2 paused, 3 completed ...
  senders: string[] | null;    // sending mailboxes (lower-case); null if Instantly didn't say
  startedAt: string | null;
}

// Thrown when Instantly says a campaign does not exist (it was deleted there).
export class CampaignGoneError extends Error {
  constructor(message = 'Instantly could not find that campaign. Check the campaign ID.') {
    super(message);
    this.name = 'CampaignGoneError';
  }
}

export interface MailboxEmail {
  instantly_email_id: string;
  thread_id: string | null;
  direction: 'received' | 'sent';
  from_name: string | null;
  from_email: string | null;
  to_email: string | null;
  subject: string | null;
  body: string | null;
  received_at: string | null;
  is_auto_reply: boolean;
  is_unread: boolean;
  campaign_id: string | null;
}

export interface NormalizedReply {
  instantly_email_id: string;
  thread_id: string | null;
  lead_email: string | null;
  from_name: string | null;
  subject: string | null;
  body: string | null;
  received_at: string | null;
  is_auto_reply: boolean;
}

export interface CampaignAnalytics {
  name: string | null;
  status: number | null;
  leads: number | null;
  contacted: number | null;
  replied: number | null;
}

export interface NormalizedLead {
  instantly_lead_id: string;
  email: string;
  contact_name: string | null;
  company_name: string | null;
  lead_status: number | null;
  interest_status: number | null;
  contacted: boolean;
  contacted_at: string | null;
  replied: boolean;
  replied_at: string | null;
}

function apiKey(): string {
  const key = process.env.INSTANTLY_API_KEY;
  if (!key) {
    throw new Error('INSTANTLY_API_KEY is not set. Add it in Vercel → Settings → Environment Variables, then redeploy.');
  }
  return key;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const key = apiKey();
  let lastErr = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      method: init.method || 'GET',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
    });

    if (res.status === 429 || res.status >= 500) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 2 * (attempt + 1), 10);
      lastErr = `Instantly answered ${res.status}`;
      await sleep(wait * 1000);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Instantly refused the API key. Check INSTANTLY_API_KEY in Vercel, and that the key allows campaigns:read, leads:read and emails:read.');
    }
    if (res.status === 404) {
      throw new CampaignGoneError();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Instantly error ${res.status}: ${text.slice(0, 200)}`);
    }
    return res.json();
  }
  throw new Error(`${lastErr || 'Instantly is not responding'}. Try again in a minute.`);
}

const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const asIso = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const asText = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t || null;
};

function parseCampaign(c: any, fallbackId?: string): InstantlyCampaign {
  const list = Array.isArray(c?.email_list)
    ? c.email_list.filter((e: unknown) => typeof e === 'string').map((e: string) => e.trim().toLowerCase()).filter(Boolean)
    : null;
  return {
    id: String(c?.id || fallbackId || ''),
    name: String(c?.name || 'Untitled campaign'),
    status: asNumber(c?.status),
    senders: list,
    startedAt: asIso(c?.campaign_schedule?.start_date) ?? asIso(c?.timestamp_created),
  };
}

export async function listCampaigns(): Promise<InstantlyCampaign[]> {
  const out: InstantlyCampaign[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ limit: '100' });
    if (cursor) qs.set('starting_after', cursor);
    const data = await call(`/campaigns?${qs.toString()}`);
    for (const c of data?.items || []) {
      if (c?.id) out.push(parseCampaign(c));
    }
    const next = data?.next_starting_after;
    if (!next || next === cursor) break;
    cursor = String(next);
  }
  return out;
}

export async function getCampaign(id: string): Promise<InstantlyCampaign> {
  const c = await call(`/campaigns/${encodeURIComponent(id)}`);
  return parseCampaign(c, id);
}

// The launched campaigns that send from one mailbox. Drafts are ignored: a
// campaign that was never launched means outreach has not begun.
export async function findCampaignsForMailbox(email: string): Promise<InstantlyCampaign[]> {
  const mailbox = email.trim().toLowerCase();
  const all = await listCampaigns();
  const out: InstantlyCampaign[] = [];
  let detailCalls = 0;
  for (const c of all) {
    if (c.status === 0) continue;
    let senders = c.senders;
    if (senders === null && detailCalls < 100) {
      // The list didn't include the sending mailboxes; ask for this campaign on its own.
      detailCalls++;
      senders = (await getCampaign(c.id)).senders;
    }
    if (senders && senders.includes(mailbox)) out.push({ ...c, senders });
  }
  return out;
}

// Instantly's own totals for the campaign. Used only as a cross-check.
export async function getCampaignAnalytics(id: string): Promise<CampaignAnalytics | null> {
  const data = await call(`/campaigns/analytics?id=${encodeURIComponent(id)}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    name: asText(row.campaign_name),
    status: asNumber(row.campaign_status),
    leads: asNumber(row.leads_count),
    contacted: asNumber(row.contacted_count),
    replied: asNumber(row.reply_count),
  };
}

// Turns one raw Instantly lead into the few facts the dashboard needs.
//
// lead status:   1 active, 2 paused, 3 completed, -1 bounced, -2 unsubscribed, -3 skipped
// interest:      1 interested, 2 meeting booked, 3 meeting completed, 4 won,
//                0 out of office, -1 not interested, -2 wrong person, -3 lost
export function normalizeLead(raw: any): NormalizedLead | null {
  const id = asText(raw?.id);
  const email = asText(raw?.email)?.toLowerCase();
  if (!id || !email) return null;

  const leadStatus = asNumber(raw.status);
  const interest = asNumber(raw.lt_interest_status);
  const replyCount = asNumber(raw.email_reply_count) ?? 0;
  const openCount = asNumber(raw.email_open_count) ?? 0;
  const lastContact = asIso(raw.timestamp_last_contact);
  const lastReply = asIso(raw.timestamp_last_reply);

  // Instantly keeps ONE interest label per lead email for the whole workspace, so a
  // lead marked "Interested" in another campaign (another company) shows the same label
  // here. The label only counts for this campaign when the lead actually replied to
  // THIS campaign; otherwise it is ignored.
  const interestHere = replyCount > 0 ? interest : null;
  const outOfOffice = interestHere === 0;
  // An out-of-office auto-reply is not a real reply.
  const replied = replyCount > 0 && !outOfOffice;
  // "Contacted" = an email of this campaign really went out (never inferred from a label).
  const contacted = !!lastContact || replyCount > 0 || openCount > 0 || leadStatus === 3;

  const name = [asText(raw.first_name), asText(raw.last_name)].filter(Boolean).join(' ');

  return {
    instantly_lead_id: id,
    email,
    contact_name: name || null,
    company_name: asText(raw.company_name),
    lead_status: leadStatus,
    interest_status: interestHere,
    contacted,
    contacted_at: lastContact ?? (contacted ? lastReply : null),
    replied,
    replied_at: replied ? lastReply : null,
  };
}

// Every lead of one campaign (100 per page, up to 20,000).
export async function listAllLeads(campaignId: string): Promise<NormalizedLead[]> {
  const out: NormalizedLead[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 200; page++) {
    const body: Record<string, unknown> = { campaign: campaignId, limit: 100 };
    if (cursor) body.starting_after = cursor;
    const data = await call('/leads/list', { method: 'POST', body });
    for (const raw of data?.items || []) {
      const lead = normalizeLead(raw);
      if (lead && !seen.has(lead.instantly_lead_id)) {
        seen.add(lead.instantly_lead_id);
        out.push(lead);
      }
    }
    const next = data?.next_starting_after;
    if (!next || next === cursor) break;
    cursor = String(next);
  }
  return out;
}


const stripHtml = (html: string) =>
  html
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

// Keeps what the investor wrote and drops the quoted copy of our own email below it.
export function cleanReplyText(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = input.replace(/\r\n?/g, '\n').trim();
  if (!text) return null;
  const cut = text.search(
    /(^|\n)[ \t]*(On\s[^\n]{3,200}(\n[^\n]{0,200})?wrote:|-{2,}\s*Original Message\s*-{2,}|_{5,}\s*\n|From:\s[^\n]{0,200}\n\s*(Sent|Date):)/i
  );
  let kept = cut > 0 ? text.slice(0, cut) : text;
  kept = kept
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!kept) kept = text;
  return kept.length > 6000 ? kept.slice(0, 6000).trimEnd() + '…' : kept;
}

export function normalizeReply(raw: any, campaignId: string): NormalizedReply | null {
  const id = asText(raw?.id);
  if (!id) return null;
  const bodyText = asText(raw?.body?.text) ?? (asText(raw?.body?.html) ? stripHtml(raw.body.html) : null) ?? asText(raw?.content_preview);
  const lead = asText(raw?.lead) ?? asText(raw?.from_address_email);
  return {
    instantly_email_id: id,
    thread_id: asText(raw?.thread_id),
    lead_email: lead ? lead.toLowerCase() : null,
    from_name: asText(raw?.from_address_json?.[0]?.name) ?? null,
    subject: asText(raw?.subject),
    body: cleanReplyText(bodyText),
    received_at: asIso(raw?.timestamp_email) ?? asIso(raw?.timestamp_created),
    is_auto_reply: raw?.is_auto_reply === 1 || raw?.is_auto_reply === true,
  };
}

// The newest replies investors sent to one campaign (up to 500).
// Instantly allows only 20 of these requests a minute, so we keep it to 5 pages.
export async function listCampaignReplies(campaignId: string, maxPages = 5): Promise<NormalizedReply[]> {
  const out: NormalizedReply[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({ campaign_id: campaignId, email_type: 'received', limit: '100', sort_order: 'desc' });
    if (cursor) qs.set('starting_after', cursor);
    const data = await call(`/emails?${qs.toString()}`);
    for (const raw of data?.items || []) {
      const r = normalizeReply(raw, campaignId);
      if (r && !seen.has(r.instantly_email_id)) {
        seen.add(r.instantly_email_id);
        out.push(r);
      }
    }
    const next = data?.next_starting_after;
    if (!next || next === cursor) break;
    cursor = String(next);
  }
  return out;
}


// Emails of one sending mailbox, as Instantly's Unibox holds them.
// received: everything that arrived (replies and, if Instantly is set to keep them, other mail)
// sent:     everything the mailbox sent (campaign emails and manual replies)
export async function listMailboxEmails(mailbox: string, direction: 'received' | 'sent', maxPages = 3): Promise<MailboxEmail[]> {
  const out: MailboxEmail[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({ eaccount: mailbox, email_type: direction, limit: '100', sort_order: 'desc' });
    if (direction === 'received') qs.set('mode', 'emode_all');
    if (cursor) qs.set('starting_after', cursor);
    const data = await call(`/emails?${qs.toString()}`);
    for (const raw of data?.items || []) {
      const id = asText(raw?.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const bodyText =
        asText(raw?.body?.text) ?? (asText(raw?.body?.html) ? stripHtml(raw.body.html) : null) ?? asText(raw?.content_preview);
      const toList = Array.isArray(raw?.to_address_email_list)
        ? raw.to_address_email_list.join(', ')
        : asText(raw?.to_address_email_list);
      out.push({
        instantly_email_id: id,
        thread_id: asText(raw?.thread_id),
        direction,
        from_name: asText(raw?.from_address_json?.[0]?.name),
        from_email: asText(raw?.from_address_email)?.toLowerCase() ?? null,
        to_email: toList ? toList.toLowerCase() : null,
        subject: asText(raw?.subject),
        body: cleanReplyText(bodyText),
        received_at: asIso(raw?.timestamp_email) ?? asIso(raw?.timestamp_created),
        is_auto_reply: raw?.is_auto_reply === 1 || raw?.is_auto_reply === true,
        is_unread: raw?.is_unread === 1 || raw?.is_unread === true,
        campaign_id: asText(raw?.campaign_id),
      });
    }
    const next = data?.next_starting_after;
    if (!next || next === cursor) break;
    cursor = String(next);
  }
  return out;
}
