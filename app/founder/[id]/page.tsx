'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import FounderNav from '@/components/FounderNav';
import LoadingLogo from '@/components/LoadingLogo';
import { CAMPAIGN_STATUS, fmtDate, fmtDateTime, statusColors as baseStatusColors } from '@/lib/outreachUi';
import { SUPPORT_EMAIL } from '@/lib/support';

interface InvestorRow {
  name: string;
  email?: string | null;
  type: string | null;
  contacted_at: string | null;
  replied_at: string | null;
  status: string;
  note: string | null;
}

interface CampaignRow {
  archived: boolean;
  name: string | null;
  status: number | null;
  started_at: string | null;
  confirmed_at: string | null;
  mailbox: string | null;
}

interface ReplyRow {
  id: string;
  thread: string;
  name: string;
  address?: string | null;
  type: string | null;
  subject: string | null;
  body: string | null;
  received_at: string | null;
}

interface MailItem {
  id: string;
  name: string;
  address: string | null;
  subject: string | null;
  body: string | null;
  received_at: string | null;
  unread?: boolean;
  type?: string | null;
}

type Tab = 'inbox' | 'sent' | 'replies';

interface Dashboard {
  deal: { id: string; company_name: string; sector: string | null; stage: string | null; geography: string | null };
  linked: boolean;
  campaigns: CampaignRow[];
  last_synced_at: string | null;
  totals: { shortlisted: number; emailed: number; replied: number; positive: number; pending: number };
  investors: InvestorRow[];
}

const sora = "Inter, 'Inter Fallback', system-ui, sans-serif";
const dmSans = "Inter, 'Inter Fallback', system-ui, sans-serif";

export default function FounderDealPage() {
  const { id } = useParams<{ id: string }>();
  const supabase = useMemo(() => createClient(), []);
  const [data, setData] = useState<Dashboard | null>(null);
  const [replies, setReplies] = useState<ReplyRow[]>([]);
  const [repliesHidden, setRepliesHidden] = useState(false);
  const [inbox, setInbox] = useState<MailItem[]>([]);
  const [sent, setSent] = useState<MailItem[]>([]);
  const [mailHidden, setMailHidden] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newCampaigns, setNewCampaigns] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [{ data: d, error: e }, { data: r }, { data: mi }, { data: ms }] = await Promise.all([
      supabase.rpc('founder_dashboard', { p_deal_id: id }),
      supabase.rpc('founder_replies', { p_deal_id: id }),
      supabase.rpc('founder_mailbox', { p_deal_id: id, p_folder: 'inbox' }),
      supabase.rpc('founder_mailbox', { p_deal_id: id, p_folder: 'sent' }),
    ]);
    if (!e) {
      setReplies(((r as any)?.items || []) as ReplyRow[]);
      setRepliesHidden((r as any)?.hidden === true);
      setInbox(((mi as any)?.items || []) as MailItem[]);
      setSent(((ms as any)?.items || []) as MailItem[]);
      setMailHidden((mi as any)?.hidden === true);
    }
    if (e) {
      setError(/not allowed/i.test(e.message) ? 'This deal is not shared with your login.' : 'Could not load the dashboard. Please refresh the page.');
      return;
    }
    setError(null);
    setData(d as Dashboard);
  }, [supabase, id]);

  // Asks the server to pull fresh numbers (it only does so if the last pull is
  // older than 5 minutes), then re-reads the dashboard.
  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/outreach/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dealId: id }),
      });
      const j = await res.json();
      if (j?.refreshed) await load();
    } catch {
      // The numbers already on screen are still correct as of the last update.
    }
  }, [id, load]);

  useEffect(() => {
    load().then(() => setLoading(false));
    refresh();
    const timer = setInterval(() => { refresh(); load(); }, 60000);
    return () => clearInterval(timer);
  }, [load, refresh]);

  // Which folder opens first: the mailbox when it has mail, otherwise the investor replies.
  useEffect(() => {
    if (loading || tab !== null) return;
    setTab(!mailHidden && inbox.length > 0 ? 'inbox' : 'replies');
  }, [loading, tab, mailHidden, inbox.length]);

  const showEmail = !!data?.investors?.some((i) => i.email);

  const asItems = (t: Tab): MailItem[] =>
    t === 'inbox' ? inbox : t === 'sent' ? sent
      : replies.map((r) => ({ id: r.id, name: r.name, address: r.address ?? null, subject: r.subject, body: r.body, received_at: r.received_at, type: r.type }));
  const current = tab ? asItems(tab) : [];
  useEffect(() => {
    setOpenId((cur) => (cur && current.some((x) => x.id === cur) ? cur : current[0]?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, inbox, sent, replies]);

  // A new campaign may have been launched since the founder confirmed the last one.
  useEffect(() => {
    fetch('/api/founder/discover', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setNewCampaigns(j && !j.unavailable ? (j.found || []).length : 0))
      .catch(() => setNewCampaigns(0));
  }, [id]);

  if (loading) return <div><FounderNav /><LoadingLogo label="Loading your dashboard…" /></div>;

  if (error || !data) {
    return (
      <div>
        <FounderNav />
        <p style={{ maxWidth: 600, margin: '60px auto', padding: '0 24px', fontFamily: dmSans }}>{error || 'Not found.'}</p>
      </div>
    );
  }

  const t = data.totals;
  const pct = t.shortlisted > 0 ? Math.round((t.emailed / t.shortlisted) * 100) : 0;
  const replyRate = t.emailed > 0 ? Math.round((t.replied / t.emailed) * 100) : 0;

  const tiles: { label: string; value: number; hint: string; accent?: string }[] = [
    { label: 'Shortlisted', value: t.shortlisted, hint: 'investors chosen for your raise' },
    { label: 'Emailed', value: t.emailed, hint: t.shortlisted ? `${pct}% of the shortlist` : '' },
    { label: 'Replied', value: t.replied, hint: t.emailed ? `${replyRate}% of those emailed` : '', accent: '#1380f0' },
    { label: 'Pending', value: t.pending, hint: 'scheduled, not sent yet' },
  ];
  if (t.positive > 0) tiles.splice(3, 0, { label: 'Interested', value: t.positive, hint: 'positive responses', accent: '#0c8a5b' });

  return (
    <div style={{ background: '#f5f9fd', minHeight: '100vh' }}>
      <FounderNav />

      <div style={{ background: '#fff', padding: '44px 24px 40px', borderBottom: '1px solid #e4ecf5' }}>
        <div style={{ maxWidth: 1040, margin: '0 auto' }}>
          <div style={{ ...eyebrow, marginBottom: 12 }}>Investor outreach progress</div>
          <div style={{ fontFamily: sora, fontSize: 44, lineHeight: 1.08, fontWeight: 800, letterSpacing: '-0.035em', color: '#0b1b33' }}>{data.deal.company_name}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
            {[data.deal.sector, data.deal.stage, data.deal.geography].filter(Boolean).map((x, i) => (
              <span key={i} style={{ background: '#e7f6fb', color: '#0b5f75', padding: '6px 16px', borderRadius: 999, fontSize: 13, fontWeight: 600, fontFamily: dmSans }}>{x}</span>
            ))}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1040, margin: '0 auto', padding: '32px 24px 72px', fontFamily: dmSans, color: '#0b1b33' }}>
        {!data.linked ? (
          <div style={{ ...card, padding: 28 }}>
            <h2 style={{ fontFamily: sora, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 8px' }}>Your outreach has not yet begun</h2>
            <p style={{ color: '#5b6b82', margin: '0 0 16px', fontSize: 14 }}>
              We have no campaign linked to this raise yet. Please contact support, or check again if you have just launched one.
            </p>
            <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Outreach not started')}`} style={{ color: '#1380f0', fontWeight: 700, fontSize: 14, marginRight: 18 }}>Contact support</a>
            <Link href="/founder?check=1" style={{ color: '#1380f0', fontWeight: 700, fontSize: 14 }}>Check again</Link>
          </div>
        ) : (
          <>
            <div style={{ ...card, padding: '16px 20px', marginBottom: 18 }}>
              <div style={{ ...eyebrow, fontSize: 12, marginBottom: 6 }}>
                {data.campaigns.length === 1 ? 'YOUR CAMPAIGN' : 'YOUR CAMPAIGNS'}
              </div>
              {data.campaigns.map((c, i) => (
                <div key={i} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: i ? '1px solid #edf2f8' : 'none' }}>
                  <div>
                    <div style={{ fontFamily: sora, fontWeight: 700, fontSize: 15 }}>{c.name || 'Campaign'}</div>
                    <div style={{ fontSize: 12.5, color: '#8a96a8', marginTop: 2 }}>
                      {c.mailbox ? `Sending from ${c.mailbox}` : ''}
                      {c.mailbox && c.started_at ? ' · ' : ''}
                      {c.started_at ? `Started ${fmtDate(c.started_at)}` : ''}
                    </div>
                  </div>
                  {c.archived ? (
                    <span style={{ background: '#eef2f7', color: '#5b6b82', padding: '4px 12px', borderRadius: 20, fontSize: 12.5, fontWeight: 700 }}>Finished · history kept</span>
                  ) : (
                    c.status !== null && CAMPAIGN_STATUS[String(c.status)] && (
                      <span style={{ background: c.status === 1 ? '#e6f7ef' : '#eef2f7', color: c.status === 1 ? '#0c8a5b' : '#5b6b82', padding: '4px 12px', borderRadius: 20, fontSize: 12.5, fontWeight: 700 }}>
                        {CAMPAIGN_STATUS[String(c.status)]}
                      </span>
                    )
                  )}
                </div>
              ))}
            </div>

            {newCampaigns > 0 && (
              <div style={{ background: '#eaf2fb', border: '1px solid #cfe2f9', borderRadius: 14, padding: '14px 18px', marginBottom: 18, display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 14, color: '#0b1b33' }}>
                  <strong>{newCampaigns === 1 ? 'A new campaign' : `${newCampaigns} new campaigns`}</strong> sending from your mailbox {newCampaigns === 1 ? 'was' : 'were'} found.
                </span>
                <Link href="/founder?check=1" style={{ background: '#1380f0', color: '#fff', padding: '10px 18px', borderRadius: 10, fontSize: 13.5, fontWeight: 600, textDecoration: 'none', fontFamily: sora }}>
                  Review and confirm
                </Link>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
              {tiles.map((x) => (
                <div key={x.label} style={{ ...card, padding: '20px 22px' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#5b6b82', fontFamily: sora, letterSpacing: '0.1em' }}>{x.label.toUpperCase()}</div>
                  <div style={{ fontFamily: sora, fontSize: 42, fontWeight: 800, letterSpacing: '-0.03em', color: x.accent || '#0b1b33', lineHeight: 1.15, marginTop: 8 }}>{x.value}</div>
                  <div style={{ fontSize: 12.5, color: '#8a96a8', marginTop: 2, minHeight: 16 }}>{x.hint}</div>
                </div>
              ))}
            </div>

            {t.shortlisted > 0 && (
              <div style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#5b6b82', marginBottom: 6 }}>
                  <span>{t.emailed} of {t.shortlisted} investors emailed</span>
                  <span>{pct}%</span>
                </div>
                <div style={{ height: 12, background: '#e7eef7', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #1380f0, #3fd3e8)', borderRadius: 999 }} />
                </div>
              </div>
            )}

            {t.pending > 0 && (
              <p style={{ fontSize: 13, color: '#5b6b82', marginTop: 14 }}>
                {t.pending} more investor{t.pending === 1 ? ' is' : 's are'} scheduled. {t.pending === 1 ? 'Its name appears' : 'Their names appear'} here once the email has gone out.
              </p>
            )}

            <h2 style={{ fontFamily: sora, fontSize: 24, fontWeight: 800, letterSpacing: '-0.025em', margin: '38px 0 14px' }}>Investors contacted</h2>
            {data.investors.length === 0 ? (
              <div style={{ ...card, padding: 24, color: '#5b6b82', fontSize: 14 }}>
                No emails have gone out yet. The first investors will show up here as soon as they are contacted.
              </div>
            ) : (
              <div style={{ ...card, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: showEmail ? 760 : 560 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#5b6b82', fontSize: 12, fontFamily: sora }}>
                      <th style={th}>INVESTOR</th>
                      {showEmail && <th style={th}>EMAIL</th>}
                      <th style={th}>TYPE</th>
                      <th style={th}>LAST EMAILED</th>
                      <th style={th}>STATUS</th>
                      <th style={th}>NOTE FROM OUR TEAM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.investors.map((inv, i) => {
                      const c = statusColors(inv.status);
                      return (
                        <tr key={i} style={{ borderTop: '1px solid #edf2f8' }}>
                          <td style={{ ...td, fontWeight: 600 }}>{inv.name}</td>
                          {showEmail && <td style={{ ...td, color: '#25364f', wordBreak: 'break-all' }}>{inv.email || '—'}</td>}
                          <td style={{ ...td, color: '#5b6b82' }}>{inv.type || '—'}</td>
                          <td style={{ ...td, color: '#5b6b82', whiteSpace: 'nowrap' }}>{fmtDate(inv.contacted_at)}</td>
                          <td style={td}>
                            <span style={{ background: c.bg, color: c.fg, padding: '4px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{inv.status}</span>
                          </td>
                          <td style={{ ...td, color: '#25364f' }}>{inv.note || ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {(!mailHidden || !repliesHidden) && tab && (
              <>
                <h2 style={{ fontFamily: sora, fontSize: 24, fontWeight: 800, letterSpacing: '-0.025em', margin: '44px 0 14px' }}>Your mailbox</h2>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  {([
                    ['inbox', 'Inbox', inbox.length, !mailHidden],
                    ['sent', 'Sent', sent.length, !mailHidden],
                    ['replies', 'Investor replies', replies.length, !repliesHidden],
                  ] as [Tab, string, number, boolean][]).filter((x) => x[3]).map(([key, label, n]) => (
                    <button
                      key={key}
                      onClick={() => setTab(key)}
                      style={{ border: '1px solid ' + (tab === key ? '#1380f0' : '#dfe6ee'), background: tab === key ? '#1380f0' : '#fff', color: tab === key ? '#fff' : '#25364f', borderRadius: 999, padding: '9px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: dmSans }}
                    >
                      {label}{n > 0 ? ` (${n})` : ''}
                    </button>
                  ))}
                </div>

                {current.length === 0 ? (
                  <div style={{ ...card, padding: 24, color: '#5b6b82', fontSize: 14 }}>
                    {tab === 'sent' ? 'No sent emails to show yet.' : tab === 'inbox' ? 'Your inbox is empty for now.' : 'No replies yet. When an investor writes back, their message will appear here.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', ...card, overflow: 'hidden', minHeight: 320 }}>
                    <div style={{ flex: '1 1 280px', maxWidth: 360, maxHeight: 520, overflowY: 'auto', borderRight: '1px solid #edf2f8' }}>
                      {current.map((r) => {
                        const active = r.id === openId;
                        return (
                          <button
                            key={r.id}
                            onClick={() => setOpenId(r.id)}
                            style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', borderBottom: '1px solid #edf2f8', background: active ? '#eaf2fb' : '#fff', padding: '14px 16px', cursor: 'pointer', fontFamily: dmSans, color: '#0b1b33' }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ fontWeight: r.unread ? 800 : 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tab === 'sent' ? `To: ${r.name}` : r.name}</span>
                              <span style={{ fontSize: 12, color: '#8a96a8', whiteSpace: 'nowrap' }}>{fmtDate(r.received_at)}</span>
                            </div>
                            <div style={{ fontSize: 13, color: '#25364f', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.subject || '(no subject)'}</div>
                            <div style={{ fontSize: 12.5, color: '#8a96a8', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(r.body || '').replace(/\s+/g, ' ').slice(0, 90)}</div>
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ flex: '2 1 320px', padding: '22px 26px', maxHeight: 520, overflowY: 'auto' }}>
                      {(() => {
                        const r = current.find((x) => x.id === openId);
                        if (!r) return null;
                        return (
                          <>
                            <div style={{ fontFamily: sora, fontWeight: 700, fontSize: 17 }}>{r.subject || '(no subject)'}</div>
                            <div style={{ fontSize: 13, color: '#5b6b82', margin: '6px 0 18px' }}>
                              {tab === 'sent' ? 'To ' : 'From '}<strong style={{ color: '#0b1b33' }}>{r.name}</strong>
                              {r.address && r.address !== r.name ? ` <${r.address}>` : ''}
                              {r.type ? ` · ${r.type}` : ''} · {fmtDateTime(r.received_at)}
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap', fontSize: 14.5, lineHeight: 1.65, color: '#0b1b33' }}>{r.body || ''}</div>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </>
            )}

            <p style={{ fontSize: 12, color: '#8a96a8', marginTop: 14 }}>
              Last updated {fmtDateTime(data.last_synced_at)}. This page refreshes by itself.{' '}
              <Link href="/founder?check=1" style={{ color: '#1380f0' }}>Check for new campaigns</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// Same status wording as before, re-coloured to the site's blue theme.
function statusColors(status: string): { bg: string; fg: string } {
  const c = baseStatusColors(status);
  if (c.fg === '#4F3FE0') return { bg: '#eaf2fb', fg: '#1380f0' };
  if (c.fg === '#1E8A4C') return { bg: '#e6f7ef', fg: '#0c8a5b' };
  return c;
}

const card: React.CSSProperties = { border: '1px solid #edf1f7', background: '#fff', borderRadius: 20, boxShadow: '0 1px 2px rgba(15,35,70,.04), 0 10px 30px rgba(15,35,70,.07)' };
const eyebrow: React.CSSProperties = { fontFamily: "Inter, 'Inter Fallback', system-ui, sans-serif", fontSize: 12.5, fontWeight: 700, color: '#1380f0', letterSpacing: '0.14em', textTransform: 'uppercase' };
const th: React.CSSProperties = { padding: '14px 16px', fontWeight: 700, letterSpacing: '0.08em', background: '#f5f9fd', color: '#5b6b82', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '14px 16px', verticalAlign: 'top' };
