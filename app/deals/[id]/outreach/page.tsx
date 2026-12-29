'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import NavBar from '@/components/NavBar';
import LoadingLogo from '@/components/LoadingLogo';
import { CAMPAIGN_STATUS, fmtDate, fmtDateTime, leadStatus, statusColors } from '@/lib/outreachUi';

const sora = "Inter, system-ui, sans-serif";
const dmSans = "Inter, system-ui, sans-serif";

interface Campaign { id: string; name: string; status: number | null }
interface Credentials { email: string; password: string | null; newLogin: boolean }

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json: any = {};
  try { json = await res.json(); } catch { /* empty body */ }
  if (!res.ok || json.ok === false) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

export default function OutreachPage() {
  const { id } = useParams<{ id: string }>();
  const supabase = useMemo(() => createClient(), []);

  const [deal, setDeal] = useState<any>(null);
  const [link, setLink] = useState<any>(null);
  const [camps, setCamps] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [founders, setFounders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [pickedCampaign, setPickedCampaign] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [founderEmail, setFounderEmail] = useState('');
  const [founderPassword, setFounderPassword] = useState('');
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<'all' | 'emailed' | 'replied' | 'scheduled' | 'bounced'>('all');

  const load = useCallback(async () => {
    const [d, l, ls, f, cs] = await Promise.all([
      supabase.from('deals').select('id, company_name').eq('id', id).single(),
      supabase.from('outreach_links').select('*').eq('deal_id', id).maybeSingle(),
      supabase.from('outreach_leads').select('*').eq('deal_id', id).order('contacted_at', { ascending: false, nullsFirst: false }),
      supabase.from('deal_founders').select('*').eq('deal_id', id).order('created_at'),
      supabase.from('outreach_campaigns').select('*').eq('deal_id', id).order('created_at'),
    ]);
    setDeal(d.data);
    setLink(l.data);
    setLeads(ls.data || []);
    setFounders(f.data || []);
    setCamps(cs.data || []);
  }, [supabase, id]);

  useEffect(() => {
    load().then(() => setLoading(false));
  }, [load]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setNotice(null);
    try {
      await fn();
    } catch (e: any) {
      setNotice({ kind: 'error', text: e.message || 'Something went wrong' });
    } finally {
      setBusy(null);
    }
  }

  const loadCampaigns = () =>
    run('campaigns', async () => {
      const j = await api('/api/outreach/campaigns', 'GET');
      setCampaigns(j.campaigns);
      if (!j.campaigns.length) setNotice({ kind: 'error', text: 'No campaigns found in your Instantly account.' });
    });

  const linkCampaign = () =>
    run('link', async () => {
      const j = await api('/api/outreach/link', 'POST', { dealId: id, campaignId: pickedCampaign });
      setPickedCampaign('');
      await load();
      setNotice({ kind: 'ok', text: `Linked. ${j.leads ?? 0} leads pulled from Instantly.` });
    });

  const syncNow = () =>
    run('sync', async () => {
      const j = await api('/api/outreach/sync', 'POST', { dealId: id, force: true });
      await load();
      setNotice({ kind: 'ok', text: j.refreshed ? `Updated. ${j.leads ?? 0} leads.` : 'Already up to date.' });
    });

  const unlink = (campaignId: string, name: string) => {
    if (!confirm(`Unlink "${name}"? Its investors and replies disappear from the founder's dashboard. If the campaign still sends from the founder's mailbox, they will be asked to confirm it again.`)) return;
    return run('unlink-' + campaignId, async () => {
      await api('/api/outreach/link', 'DELETE', { dealId: id, campaignId });
      await load();
    });
  };

  const toggleNames = (show: boolean) =>
    run('names', async () => {
      await api('/api/outreach/link', 'PATCH', { dealId: id, showNames: show });
      await load();
    });

  const toggleEmails = (show: boolean) =>
    run('emails', async () => {
      await api('/api/outreach/link', 'PATCH', { dealId: id, showEmails: show });
      await load();
    });

  const toggleMailbox = (show: boolean) =>
    run('mailbox', async () => {
      await api('/api/outreach/link', 'PATCH', { dealId: id, showMailbox: show });
      await load();
    });

  const saveNote = async (leadId: string, note: string, previous: string | null) => {
    const clean = note.trim();
    if (clean === (previous || '')) return;
    const { error } = await supabase.from('outreach_leads').update({ founder_note: clean || null }).eq('id', leadId);
    if (error) setNotice({ kind: 'error', text: `Could not save note: ${error.message}` });
    else setLeads((prev) => prev.map((x) => (x.id === leadId ? { ...x, founder_note: clean || null } : x)));
  };

  const addFounder = () =>
    run('founder', async () => {
      const j = await api('/api/founders', 'POST', { dealId: id, email: founderEmail, password: founderPassword || undefined });
      setCreds({ email: j.email, password: j.password, newLogin: j.newLogin });
      setFounderEmail('');
      setFounderPassword('');
      setCopied(false);
      await load();
    });

  const resetFounder = (email: string) => {
    if (!confirm(`Create a new password for ${email}? Their old password stops working.`)) return;
    return run('reset-' + email, async () => {
      const j = await api('/api/founders', 'POST', { dealId: id, email, resetPassword: true });
      setCreds({ email: j.email, password: j.password, newLogin: false });
      setCopied(false);
    });
  };

  const removeFounder = (userId: string, email: string) => {
    if (!confirm(`Remove ${email}'s access to this deal?`)) return;
    return run('remove-' + userId, async () => {
      const j = await api('/api/founders', 'DELETE', { dealId: id, userId });
      await load();
      setNotice({ kind: 'ok', text: j.loginRemoved ? `${email} removed, and their login deleted.` : `${email} removed from this deal.` });
    });
  };

  const loginMessage = creds && creds.password
    ? `Hi, your investor progress dashboard is ready.\n\nSign in here: ${window.location.origin}/login?mode=password&email=${encodeURIComponent(creds.email)}\nEmail: ${creds.email}\nPassword: ${creds.password}\n\nYou'll see which investors have been emailed and who has replied.`
    : '';

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(loginMessage);
      setCopied(true);
    } catch {
      setNotice({ kind: 'error', text: 'Could not copy automatically. Select the text and copy it by hand.' });
    }
  }

  if (loading) return <div><NavBar /><LoadingLogo label="Loading…" /></div>;
  if (!deal) return <div><NavBar /><p style={{ padding: 24 }}>Deal not found.</p></div>;

  // Numbers as this platform sees them (bounced addresses are left out, as founders see it).
  const valid = leads.filter((x) => x.lead_status !== -1);
  const emailed = valid.filter((x) => x.contacted);
  const replied = emailed.filter((x) => x.replied);
  const bounced = leads.filter((x) => x.lead_status === -1);
  const scheduled = valid.filter((x) => !x.contacted);

  const shown = leads.filter((x) => {
    if (filter === 'emailed') return x.contacted && x.lead_status !== -1;
    if (filter === 'replied') return x.replied && x.contacted && x.lead_status !== -1;
    if (filter === 'scheduled') return !x.contacted && x.lead_status !== -1;
    if (filter === 'bounced') return x.lead_status === -1;
    return true;
  });

  const card: React.CSSProperties = { border: '1px solid #e4ecf5', background: '#fff', borderRadius: 16, padding: 22, marginBottom: 20 };
  const h2: React.CSSProperties = { fontSize: 15, margin: '0 0 12px', color: '#1380f0', fontFamily: sora };
  const btn: React.CSSProperties = { background: '#1380f0', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: sora };
  const btnLight: React.CSSProperties = { background: '#fff', color: '#1380f0', border: '1px solid #dfe6ee', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: sora };
  const input: React.CSSProperties = { border: '1px solid #dfe6ee', borderRadius: 10, padding: '10px 12px', fontSize: 14, fontFamily: dmSans, boxSizing: 'border-box' };

  const linked = camps.length > 0;
  const withTotals = camps.filter((c) => c.instantly_leads_count !== null);
  const sumOf = (k: string) => withTotals.reduce((a, c) => a + (c[k] || 0), 0);
  const mismatch =
    withTotals.length > 0 &&
    (sumOf('instantly_contacted_count') !== emailed.length || sumOf('instantly_reply_count') !== replied.length);

  return (
    <div>
      <NavBar />
      <div style={{ background: 'linear-gradient(120deg, #0a2f6b 0%, #1380f0 100%)', padding: '32px 24px 38px', color: '#fff' }}>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <Link href={`/deals/${id}`} style={{ color: '#cfe2f9', fontSize: 13, textDecoration: 'none', fontFamily: dmSans }}>← Back to {deal.company_name}</Link>
          <div style={{ fontFamily: sora, fontSize: 30, fontWeight: 700, marginTop: 8 }}>Outreach &amp; founder access</div>
          <p style={{ color: '#cfe2f9', fontSize: 14, margin: '6px 0 0' }}>
            Give the founder a login with the email that sends the campaign. When they sign in, they confirm their campaign and it links itself.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: '0 auto', fontFamily: dmSans, padding: '28px 24px 60px', color: '#0b1b33' }}>
        {notice && (
          <p style={{ color: notice.kind === 'ok' ? '#0c8a5b' : '#B4650F', background: notice.kind === 'ok' ? '#e6f7ef' : '#FDF0E4', padding: '10px 14px', borderRadius: 10, fontSize: 13, marginBottom: 16 }}>
            {notice.text}
          </p>
        )}

        {/* 1. Instantly campaign */}
        <div style={card}>
          <h2 style={h2}>1. Instantly campaigns</h2>
          <p style={{ fontSize: 13.5, color: '#5b6b82', margin: '0 0 14px' }}>
            Normally you do nothing here: when the founder signs in with the sender email of a launched campaign, they confirm it and it links itself.
            You can also add a campaign by hand below.
          </p>

          {linked && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
                <div style={{ fontSize: 13, color: '#5b6b82' }}>Last updated {fmtDateTime(link?.last_synced_at)}</div>
                <button style={btn} onClick={syncNow} disabled={busy === 'sync'}>{busy === 'sync' ? 'Updating…' : 'Update now'}</button>
              </div>

              <div style={{ marginTop: 12 }}>
                {camps.map((c) => (
                  <div key={c.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '12px 0', borderTop: '1px solid #edf2f8' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{c.campaign_name || 'Linked campaign'}</div>
                      <div style={{ fontSize: 12.5, color: '#5b6b82', marginTop: 2 }}>
                        {c.archived_at ? 'Deleted in Instantly: history kept · ' : c.campaign_status !== null && CAMPAIGN_STATUS[String(c.campaign_status)] ? `${CAMPAIGN_STATUS[String(c.campaign_status)]} · ` : ''}
                        {(c.sender_emails || []).length ? `sends from ${(c.sender_emails || []).join(', ')} · ` : ''}
                        {c.confirmed_by === 'admin' ? 'linked by you' : `confirmed by ${c.confirmed_by}`} {fmtDate(c.confirmed_at)}
                      </div>
                    </div>
                    <button style={{ ...btnLight, padding: '6px 12px', fontSize: 12 }} onClick={() => unlink(c.instantly_campaign_id, c.campaign_name || 'this campaign')} disabled={busy === 'unlink-' + c.instantly_campaign_id}>
                      Unlink
                    </button>
                  </div>
                ))}
              </div>

              {link?.last_sync_error && (
                <p style={{ color: '#C0392B', background: '#FBE9E7', padding: '10px 14px', borderRadius: 10, fontSize: 13, marginTop: 14 }}>
                  Last update failed: {link.last_sync_error}
                </p>
              )}
              {link?.last_replies_error && (
                <p style={{ color: '#B4650F', background: '#FDF0E4', padding: '10px 14px', borderRadius: 10, fontSize: 13, marginTop: 14 }}>
                  {link.last_replies_error} The founder's replies mailbox stays empty until this is fixed. Most often the Instantly API key is missing the "emails:read" permission.
                </p>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginTop: 18 }}>
                {[
                  ['Shortlisted', valid.length],
                  ['Emailed', emailed.length],
                  ['Replied', replied.length],
                  ['Scheduled', scheduled.length],
                  ['Bounced', bounced.length],
                ].map(([label, value]) => (
                  <div key={label as string} style={{ background: '#f5f9fd', borderRadius: 12, padding: '12px 14px' }}>
                    <div style={{ fontSize: 11.5, color: '#5b6b82', fontFamily: sora, fontWeight: 600 }}>{(label as string).toUpperCase()}</div>
                    <div style={{ fontFamily: sora, fontSize: 24, fontWeight: 700 }}>{value as number}</div>
                  </div>
                ))}
              </div>

              {withTotals.length > 0 && (
                <p style={{ fontSize: 12.5, color: mismatch ? '#B4650F' : '#8a96a8', marginTop: 12 }}>
                  Instantly itself reports {sumOf('instantly_leads_count')} leads · {sumOf('instantly_contacted_count')} contacted · {sumOf('instantly_reply_count')} replied.
                  {mismatch ? ' Small differences are normal (out-of-office replies and bounced addresses are counted differently). If the gap is big, tell me.' : ' These match the numbers above.'}
                </p>
              )}

              <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={link?.show_investor_names ?? true}
                  disabled={busy === 'names'}
                  onChange={(e) => toggleNames(e.target.checked)}
                />
                Show investor names and replies to the founder (untick to show "Investor 1 (VC)" and hide the replies mailbox)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={link?.show_investor_emails ?? true}
                  disabled={busy === 'emails'}
                  onChange={(e) => toggleEmails(e.target.checked)}
                />
                Show each investor's email address to the founder (only shown while names are shown)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={link?.show_mailbox ?? true}
                  disabled={busy === 'mailbox'}
                  onChange={(e) => toggleMailbox(e.target.checked)}
                />
                Show the founder their full mailbox (Inbox and Sent, as Instantly holds it)
              </label>
            </>
          )}

          <div style={{ marginTop: linked ? 20 : 0, paddingTop: linked ? 16 : 0, borderTop: linked ? '1px solid #edf2f8' : 'none' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>{linked ? 'Add another campaign by hand' : 'Link a campaign by hand'}</div>
            {campaigns === null ? (
              <button style={btnLight} onClick={loadCampaigns} disabled={busy === 'campaigns'}>
                {busy === 'campaigns' ? 'Loading…' : 'Load my Instantly campaigns'}
              </button>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <select value={pickedCampaign} onChange={(e) => setPickedCampaign(e.target.value)} style={{ ...input, minWidth: 280, flex: 1 }}>
                  <option value="">Choose a campaign…</option>
                  {campaigns.filter((c) => !camps.some((x) => x.instantly_campaign_id === c.id)).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.status !== null && CAMPAIGN_STATUS[String(c.status)] ? ` (${CAMPAIGN_STATUS[String(c.status)]})` : ''}
                    </option>
                  ))}
                </select>
                <button style={btn} onClick={linkCampaign} disabled={!pickedCampaign || busy === 'link'}>
                  {busy === 'link' ? 'Linking…' : 'Link campaign'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 2. Founder access */}
        <div style={card}>
          <h2 style={h2}>2. Founder login</h2>
          <p style={{ fontSize: 14, color: '#5b6b82', margin: '0 0 14px' }}>
            The login email must be the email that sends the campaign in Instantly: that is how we find their campaign. They only ever see this deal.
          </p>

          {founders.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              {founders.map((f) => (
                <div key={f.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid #edf2f8' }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{f.email}</span>
                  <span style={{ display: 'flex', gap: 8 }}>
                    <button style={{ ...btnLight, padding: '6px 12px', fontSize: 12 }} onClick={() => resetFounder(f.email)} disabled={busy === 'reset-' + f.email}>New password</button>
                    <button style={{ ...btnLight, padding: '6px 12px', fontSize: 12, color: '#C0392B' }} onClick={() => removeFounder(f.user_id, f.email)} disabled={busy === 'remove-' + f.user_id}>Remove</button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <input
              type="email"
              placeholder="Founder's email"
              value={founderEmail}
              onChange={(e) => setFounderEmail(e.target.value)}
              style={{ ...input, flex: '1 1 240px' }}
            />
            <input
              type="text"
              placeholder="Password (leave empty to generate one)"
              value={founderPassword}
              onChange={(e) => setFounderPassword(e.target.value)}
              autoComplete="off"
              style={{ ...input, flex: '1 1 240px' }}
            />
            <button style={btn} onClick={addFounder} disabled={!founderEmail.trim() || busy === 'founder'}>
              {busy === 'founder' ? 'Creating…' : 'Give access'}
            </button>
          </div>
          <p style={{ fontSize: 12, color: '#8a96a8', margin: '10px 0 0' }}>
            Any password works. If you use the founder's email password, remember that whoever sees the message below could also open their inbox.
          </p>

          {creds && (
            <div style={{ marginTop: 18, background: '#F7F6FE', border: '1px solid #dfe6ee', borderRadius: 12, padding: 16 }}>
              {creds.password ? (
                <>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
                    {creds.newLogin ? 'Login created.' : 'New password set.'} Copy it now: the password is shown only this once.
                  </div>
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13, margin: '0 0 12px', background: '#fff', borderRadius: 8, padding: 12, border: '1px solid #e4ecf5' }}>{loginMessage}</pre>
                  <button style={btn} onClick={copyMessage}>{copied ? 'Copied ✓' : 'Copy message'}</button>
                </>
              ) : (
                <div style={{ fontSize: 14 }}>
                  {creds.email} already had a login, so it now has access to this deal as well. Their password is unchanged. Use "New password" above if they forgot it.
                </div>
              )}
              <button style={{ ...btnLight, marginLeft: 10 }} onClick={() => setCreds(null)}>Done</button>
            </div>
          )}

          {founders.length > 0 && (
            <p style={{ margin: '16px 0 0' }}>
              <Link href={`/founder/${id}`} style={{ color: '#1380f0', fontWeight: 700, fontSize: 14, textDecoration: 'none' }}>
                Preview what the founder sees →
              </Link>
            </p>
          )}
        </div>

        {/* 3. Leads */}
        {linked && (
          <div style={card}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <h2 style={{ ...h2, margin: 0 }}>3. Investors in the linked campaigns ({leads.length})</h2>
              <select value={filter} onChange={(e) => setFilter(e.target.value as any)} style={{ ...input, padding: '7px 10px', fontSize: 13 }}>
                <option value="all">All</option>
                <option value="emailed">Emailed</option>
                <option value="replied">Replied</option>
                <option value="scheduled">Scheduled (hidden from founder)</option>
                <option value="bounced">Bounced</option>
              </select>
            </div>
            {leads.length === 0 ? (
              <p style={{ fontSize: 14, color: '#5b6b82' }}>No leads yet. Add investors to the campaign in Instantly, then press "Update now".</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, minWidth: 640 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#5b6b82', fontSize: 11.5, fontFamily: sora }}>
                      <th style={th}>INVESTOR</th>
                      <th style={th}>EMAIL</th>
                      <th style={th}>LAST EMAILED</th>
                      <th style={th}>STATUS</th>
                      <th style={th}>NOTE FOR FOUNDER</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((l) => {
                      const status = leadStatus(l);
                      const c = statusColors(status);
                      return (
                        <tr key={l.id} style={{ borderTop: '1px solid #edf2f8' }}>
                          <td style={{ ...td, fontWeight: 600 }}>{l.investor_name || l.company_name || l.contact_name || '—'}</td>
                          <td style={{ ...td, color: '#5b6b82' }}>{l.email}</td>
                          <td style={{ ...td, color: '#5b6b82', whiteSpace: 'nowrap' }}>{fmtDate(l.contacted_at)}</td>
                          <td style={td}>
                            <span style={{ background: c.bg, color: c.fg, padding: '3px 10px', borderRadius: 20, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{status}</span>
                          </td>
                          <td style={td}>
                            {l.contacted && l.lead_status !== -1 ? (
                              <input
                                defaultValue={l.founder_note || ''}
                                placeholder="e.g. Call booked Friday"
                                onBlur={(e) => saveNote(l.id, e.target.value, l.founder_note)}
                                style={{ ...input, width: '100%', padding: '6px 10px', fontSize: 13 }}
                              />
                            ) : (
                              <span style={{ color: '#C4C2D4' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const th: React.CSSProperties = { padding: '10px 10px', fontWeight: 600, letterSpacing: '0.03em' };
const td: React.CSSProperties = { padding: '10px 10px', verticalAlign: 'middle' };
