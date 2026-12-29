'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import FounderNav from '@/components/FounderNav';
import LoadingLogo from '@/components/LoadingLogo';
import { CAMPAIGN_STATUS, fmtDate } from '@/lib/outreachUi';
import { SUPPORT_EMAIL } from '@/lib/support';

interface DealRow { id: string; company_name: string; linked: boolean }
interface FoundCampaign { id: string; name: string; status: number | null; startedAt: string | null }

const sora = "Inter, 'Inter Fallback', system-ui, sans-serif";
const dmSans = "Inter, 'Inter Fallback', system-ui, sans-serif";

type View =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'not-started' }
  | { kind: 'unavailable' }
  | { kind: 'confirm'; deals: DealRow[]; found: FoundCampaign[] }
  | { kind: 'list'; deals: DealRow[] };

function FounderHome() {
  const router = useRouter();
  const params = useSearchParams();
  const forceCheck = params.get('check') === '1';
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [email, setEmail] = useState('');
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const decide = useCallback(async () => {
    setView({ kind: 'loading' });
    const { data: u } = await supabase.auth.getUser();
    setEmail(u.user?.email || '');

    const { data, error } = await supabase.rpc('founder_deals');
    if (error) return setView({ kind: 'failed' });
    const deals = (data || []) as DealRow[];
    if (deals.length === 0) return setView({ kind: 'not-started' });

    const needsCheck = forceCheck || deals.some((d) => !d.linked);
    let found: FoundCampaign[] = [];
    let unavailable = false;
    if (needsCheck) {
      try {
        const res = await fetch('/api/founder/discover', { cache: 'no-store' });
        const j = await res.json();
        if (res.ok && !j.unavailable) found = j.found || [];
        else unavailable = true;
      } catch {
        unavailable = true;
      }
    }

    if (found.length > 0) {
      const pre: Record<string, string> = {};
      if (deals.length > 1) for (const c of found) pre[c.id] = '';
      setChoice(pre);
      return setView({ kind: 'confirm', deals, found });
    }

    const linked = deals.filter((d) => d.linked);
    if (linked.length === 1) return router.replace(`/founder/${linked[0].id}`);
    if (linked.length > 1) return setView({ kind: 'list', deals: linked });
    return setView(unavailable ? { kind: 'unavailable' } : { kind: 'not-started' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, forceCheck]);

  useEffect(() => {
    decide();
  }, [decide]);

  async function confirm(deals: DealRow[], found: FoundCampaign[]) {
    setSaving(true);
    setSaveError(null);
    try {
      const assignments = deals.length > 1 ? found.map((c) => ({ campaignId: c.id, dealId: choice[c.id] })) : undefined;
      const res = await fetch('/api/founder/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignments }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
      router.replace(`/founder/${j.dealId}`);
    } catch (e: any) {
      setSaveError(e.message || 'Something went wrong. Please try again.');
      setSaving(false);
    }
  }

  const wrap: React.CSSProperties = { maxWidth: 680, margin: '64px auto', padding: '0 24px', fontFamily: dmSans, color: '#0b1b33' };
  const card: React.CSSProperties = { border: '1px solid #edf1f7', background: '#fff', borderRadius: 24, padding: '34px 34px 36px', boxShadow: '0 1px 2px rgba(15,35,70,.04), 0 14px 40px rgba(15,35,70,.09)' };
  const h1: React.CSSProperties = { fontFamily: sora, fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.15, margin: '0 0 10px' };
  const primary: React.CSSProperties = { background: '#1380f0', color: '#fff', border: 'none', borderRadius: 10, padding: '14px 28px', fontSize: 15, fontWeight: 600, fontFamily: sora, cursor: 'pointer' };
  const ghost: React.CSSProperties = { background: '#fff', color: '#1380f0', border: '1.5px solid #cfe2f9', borderRadius: 10, padding: '13px 24px', fontSize: 15, fontWeight: 600, fontFamily: sora, cursor: 'pointer' };

  return (
    <div style={{ background: '#f5f9fd', minHeight: '100vh' }}>
      <FounderNav />
      {view.kind === 'loading' && <LoadingLogo label="Checking your campaigns…" />}

      {view.kind === 'failed' && (
        <div style={wrap}><p>Something went wrong loading your account. Please refresh the page.</p></div>
      )}

      {view.kind === 'not-started' && (
        <div style={wrap}>
          <div style={card}>
            <div style={{ fontSize: 34, marginBottom: 6 }}>🚀</div>
            <h1 style={h1}>Your outreach has not yet begun</h1>
            <p style={{ color: '#5b6b82', fontSize: 15, lineHeight: 1.6, margin: '0 0 20px' }}>
              We could not find a launched campaign for <strong style={{ color: '#0b1b33' }}>{email || 'your email'}</strong>.
              Please contact support and we will get it started.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Outreach not started')}`} style={{ ...primary, textDecoration: 'none', display: 'inline-block' }}>
                Contact support
              </a>
              <button style={ghost} onClick={() => router.replace('/founder?check=1')}>Check again</button>
            </div>
          </div>
        </div>
      )}

      {view.kind === 'unavailable' && (
        <div style={wrap}>
          <div style={card}>
            <h1 style={h1}>We couldn't check your campaigns just now</h1>
            <p style={{ color: '#5b6b82', fontSize: 15, lineHeight: 1.6, margin: '0 0 20px' }}>
              This is usually temporary. Please try again in a minute. If it keeps happening, contact support.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button style={primary} onClick={decide}>Try again</button>
              <a href={`mailto:${SUPPORT_EMAIL}`} style={{ ...ghost, textDecoration: 'none', display: 'inline-block' }}>Contact support</a>
            </div>
          </div>
        </div>
      )}

      {view.kind === 'confirm' && (
        <div style={wrap}>
          <div style={card}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1380f0', fontFamily: sora, letterSpacing: '0.14em', marginBottom: 10 }}>ONE QUICK CHECK</div>
            <h1 style={h1}>{view.found.length === 1 ? 'Is this your campaign?' : 'Are these your campaigns?'}</h1>
            <p style={{ color: '#5b6b82', fontSize: 14.5, lineHeight: 1.6, margin: '0 0 20px' }}>
              We found {view.found.length === 1 ? 'this campaign' : 'these campaigns'} sending from <strong style={{ color: '#0b1b33' }}>{email}</strong>.
              Once you confirm, you'll see the investors contacted and the replies here.
            </p>

            {view.found.map((c) => (
              <div key={c.id} style={{ border: '1px solid #e4ecf5', borderRadius: 16, padding: '16px 18px', marginBottom: 12, background: '#f5f9fd' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontFamily: sora, fontWeight: 700, fontSize: 16 }}>{c.name}</div>
                  {c.status !== null && CAMPAIGN_STATUS[String(c.status)] && (
                    <span style={{ background: c.status === 1 ? '#e6f7ef' : '#eef2f7', color: c.status === 1 ? '#0c8a5b' : '#5b6b82', padding: '4px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 700 }}>
                      {CAMPAIGN_STATUS[String(c.status)]}
                    </span>
                  )}
                </div>
                {c.startedAt && <div style={{ fontSize: 13, color: '#8a96a8', marginTop: 4 }}>Started {fmtDate(c.startedAt)}</div>}
                {view.deals.length > 1 && (
                  <select
                    value={choice[c.id] || ''}
                    onChange={(e) => setChoice((p) => ({ ...p, [c.id]: e.target.value }))}
                    style={{ marginTop: 10, width: '100%', border: '1px solid #dfe6ee', borderRadius: 10, padding: '10px 12px', fontSize: 14, fontFamily: dmSans }}
                  >
                    <option value="">Which raise is this for?</option>
                    {view.deals.map((d) => <option key={d.id} value={d.id}>{d.company_name}</option>)}
                  </select>
                )}
              </div>
            ))}

            {saveError && <p style={{ color: '#B4650F', background: '#FDF0E4', padding: '10px 14px', borderRadius: 10, fontSize: 13.5 }}>{saveError}</p>}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginTop: 18 }}>
              <button
                style={{ ...primary, opacity: saving || (view.deals.length > 1 && view.found.some((c) => !choice[c.id])) ? 0.55 : 1 }}
                disabled={saving || (view.deals.length > 1 && view.found.some((c) => !choice[c.id]))}
                onClick={() => confirm(view.deals, view.found)}
              >
                {saving ? 'Connecting…' : view.found.length === 1 ? 'Yes, this is my campaign' : 'Yes, these are my campaigns'}
              </button>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("This isn't my campaign")}`}
                style={{ color: '#5b6b82', fontSize: 13.5, textDecoration: 'underline' }}
              >
                This isn't mine
              </a>
            </div>
          </div>
        </div>
      )}

      {view.kind === 'list' && (
        <div style={wrap}>
          <h1 style={{ ...h1, marginBottom: 20 }}>Your raises</h1>
          {view.deals.map((d) => (
            <Link
              key={d.id}
              href={`/founder/${d.id}`}
              style={{ display: 'block', border: '1px solid #edf1f7', background: '#fff', borderRadius: 18, boxShadow: '0 1px 2px rgba(15,35,70,.04), 0 10px 30px rgba(15,35,70,.07)', padding: '20px 24px', marginBottom: 14, color: '#0b1b33', textDecoration: 'none', fontWeight: 600, fontFamily: sora }}
            >
              {d.company_name}
            </Link>
          ))}
          <p style={{ marginTop: 18 }}>
            <Link href="/founder?check=1" style={{ color: '#1380f0', fontSize: 13.5, fontWeight: 600, textDecoration: 'none' }}>Check for new campaigns</Link>
          </p>
        </div>
      )}
    </div>
  );
}

export default function FounderHomePage() {
  return (
    <Suspense fallback={null}>
      <FounderHome />
    </Suspense>
  );
}
