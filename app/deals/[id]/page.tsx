'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import NavBar from '@/components/NavBar';
import LoadingLogo from '@/components/LoadingLogo';
import PreferenceInput from '@/components/PreferenceInput';

function classifyInvestorType(type: string | null | undefined): 'VC' | 'Angels' | 'HNI' | 'Others' {
  const t = (type || '').toLowerCase();
  if (t.includes('angel')) return 'Angels';
  if (t.includes('vc') || t.includes('venture')) return 'VC';
  if (t.includes('hni') || t.includes('high net worth') || t.includes('family office')) return 'HNI';
  return 'Others';
}

export default function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const supabase = createClient();

  const [deal, setDeal] = useState<any>(null);
  const [matches, setMatches] = useState<any[]>([]);
  const [matching, setMatching] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analyzeSummary, setAnalyzeSummary] = useState<string | null>(null);
  const [lastMatchedAt, setLastMatchedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const [editingPref, setEditingPref] = useState(false);
  const [prefDraft, setPrefDraft] = useState('');
  const [savingPref, setSavingPref] = useState(false);

  async function loadDeal() {
    const { data } = await supabase.from('deals').select('*').eq('id', id).single();
    setDeal(data);
  }

  async function loadMatches() {
    const { data } = await supabase
      .from('deal_matches')
      .select('*, investors(*)')
      .eq('deal_id', id)
      .order('match_score', { ascending: false });
    setMatches(data || []);
  }

  useEffect(() => {
    Promise.all([loadDeal(), loadMatches()]).then(() => setLoading(false));
  }, [id]);

  async function runMatching() {
    setMatching(true);
    setSelectedCategory(null);
    setMatchNotice(null);
    try {
      // The server applies the deal's investor preference (if any) while matching.
      const res = await fetch('/api/match-deal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dealId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Matching failed.');
      if (data.warning) setMatchNotice(data.warning);
    } catch (e: any) {
      // Fall back to the standard matcher so the button never just does nothing.
      const { error } = await supabase.rpc('match_investors_for_deal', { p_deal_id: id });
      if (error) {
        setMatchNotice('Matching failed: ' + (e?.message || error.message));
      } else if (deal?.investor_preference) {
        setMatchNotice(`Your investor preference could not be applied this time (${e?.message || 'unknown error'}). Showing standard matches.`);
      }
    }
    await Promise.all([loadMatches(), loadDeal()]);
    setLastMatchedAt(new Date());
    setMatching(false);
  }

  async function savePreference() {
    setSavingPref(true);
    setMatchNotice(null);
    // Clearing the saved keywords makes the next run re-read the new wording.
    const { error } = await supabase
      .from('deals')
      .update({ investor_preference: prefDraft.trim() || null, preference_keywords: null })
      .eq('id', id);
    if (error) {
      setMatchNotice('Could not save the preference: ' + error.message);
      setSavingPref(false);
      return;
    }
    await loadDeal();
    setEditingPref(false);
    setSavingPref(false);
    await runMatching();
  }

  async function analyzeWithAI() {
    setAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeSummary(null);
    try {
      const res = await fetch('/api/analyze-deal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dealId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setAnalyzeSummary(
        `AI (${data.provider}) read the deck/model and wrote the brief below. ${data.matchCount} investors matched using sector/stage/geography/ticket size.`
      );
      await Promise.all([loadDeal(), loadMatches()]);
      setLastMatchedAt(new Date());
    } catch {
      setAnalyzeError('AI brief — coming soon. This part is still being fine-tuned; the investor matches below still work normally.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function deleteDeal() {
    if (!confirm(`Delete "${deal.company_name}"? This can't be undone.`)) return;
    setDeleting(true);
    if (deal.pitch_deck_path) await supabase.storage.from('pitch-decks').remove([deal.pitch_deck_path]);
    if (deal.financial_model_path) await supabase.storage.from('financial-models').remove([deal.financial_model_path]);
    const { error } = await supabase.from('deals').delete().eq('id', id);
    if (error) {
      alert('Could not delete: ' + error.message);
      setDeleting(false);
      return;
    }
    router.push('/deals');
  }

  function downloadCsv() {
    const cols = ['category', 'match_score', 'investor_name', 'type', 'contact_name', 'email', 'phone', 'website', 'linkedin', 'country', 'industry_focus', 'stages', 'min_investment', 'max_investment', 'rationale'];
    const header = cols.join(',');
    const escape = (v: any) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = matches.map((m) =>
      [m.category, m.match_score, m.investors.investor_name, m.investors.type, m.investors.contact_name,
       m.investors.email, m.investors.phone, m.investors.website, m.investors.linkedin, m.investors.country,
       m.investors.industry_focus, m.investors.stages, m.investors.min_investment, m.investors.max_investment,
       m.rationale].map(escape).join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deal.company_name.replace(/[^a-z0-9]/gi, '_')}_matched_investors.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <div><NavBar /><LoadingLogo label="Loading…" /></div>;
  if (!deal) return <div><NavBar /><p style={{ padding: 24 }}>Deal not found.</p></div>;

  const groups = ['Strong Match', 'Good Match', 'Possible Match'].map((cat) => ({
    cat,
    items: matches.filter((m) => m.category === cat),
  }));

  const badgeColor: Record<string, { bg: string; fg: string }> = {
    'Strong Match': { bg: '#EDEBFC', fg: '#4F3FE0' },
    'Good Match': { bg: '#FDF0E4', fg: '#B4650F' },
    'Possible Match': { bg: '#F1F0F5', fg: '#6B6980' },
  };

  const typeCounts = matches.reduce((acc: Record<string, number>, m) => {
    const bucket = classifyInvestorType(m.investors.type);
    acc[bucket] = (acc[bucket] || 0) + 1;
    return acc;
  }, {});

  const sora = "'Sora', system-ui, sans-serif";
  const dmSans = "'DM Sans', system-ui, sans-serif";

  return (
    <div>
      <NavBar />

      {/* Gradient hero */}
      <div style={{ background: 'linear-gradient(120deg, #241454 0%, #4F3FE0 100%)', padding: '40px 24px 48px', color: '#fff' }}>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ fontFamily: sora, fontSize: 36, fontWeight: 700 }}>{deal.company_name}</div>
              {deal.one_liner && <p style={{ color: '#D8D3F8', fontSize: 15, marginTop: 8, maxWidth: 520 }}>{deal.one_liner}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
                {[deal.sector, deal.stage, deal.geography].filter(Boolean).map((t, i) => (
                  <span key={i} style={{ background: 'rgba(255,255,255,0.14)', padding: '7px 14px', borderRadius: 20, fontSize: 13, fontWeight: 600 }}>{t}</span>
                ))}
                {deal.funding_ask && (
                  <span style={{ background: 'rgba(255,255,255,0.14)', padding: '7px 14px', borderRadius: 20, fontSize: 13, fontWeight: 600 }}>
                    Asking ${Number(deal.funding_ask).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={deleteDeal}
              disabled={deleting}
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 8, padding: '9px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: dmSans }}
            >
              {deleting ? 'Deleting…' : 'Delete deal'}
            </button>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: '0 auto', fontFamily: dmSans, padding: '32px 24px', color: '#23223A' }}>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
          <button
            onClick={runMatching}
            disabled={matching}
            style={{ background: '#4F3FE0', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 20px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
          >
            {matching ? 'Matching…' : matches.length ? 'Re-run matching' : 'Find matching investors'}
          </button>
          {matches.length > 0 && (
            <button
              onClick={downloadCsv}
              style={{ background: '#fff', color: '#4F3FE0', border: '1px solid #E4E2F2', borderRadius: 10, padding: '11px 20px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
            >
              Download {matches.length} matches (CSV)
            </button>
          )}
          {(deal.pitch_deck_path || deal.financial_model_path || matches.length > 0) && (
            <button
              onClick={analyzeWithAI}
              disabled={analyzing}
              style={{ background: '#23223A', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 20px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
            >
              {analyzing ? 'AI is reading…' : 'Analyze with AI'}
            </button>
          )}
          <button
            onClick={() => router.push(`/deals/${id}/outreach`)}
            style={{ background: '#fff', color: '#4F3FE0', border: '1px solid #E4E2F2', borderRadius: 10, padding: '11px 20px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
          >
            Outreach &amp; founder access
          </button>
        </div>

        {lastMatchedAt && (
          <p style={{ fontSize: 12, color: '#9997AC', marginBottom: 20 }}>
            Matches last updated {lastMatchedAt.toLocaleTimeString()}
          </p>
        )}

        {analyzing && <LoadingLogo label="Reading pitch deck & financial model…" />}
        {analyzeSummary && <p style={{ color: '#1E8A4C', fontSize: 13, marginBottom: 16 }}>{analyzeSummary}</p>}
        {analyzeError && <p style={{ color: '#B4650F', background: '#FDF0E4', padding: '10px 14px', borderRadius: 10, fontSize: 13, marginBottom: 16 }}>{analyzeError}</p>}

        {matchNotice && (
          <p style={{ color: '#B4650F', background: '#FDF0E4', padding: '10px 14px', borderRadius: 10, fontSize: 13, marginBottom: 16 }}>{matchNotice}</p>
        )}

        <div style={{ border: '1px solid #ECEBF5', background: '#fff', borderRadius: 16, padding: 22, marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: editingPref || deal.investor_preference ? 12 : 4 }}>
            <h2 style={{ fontSize: 15, margin: 0, color: '#4F3FE0', fontFamily: sora }}>Investor preference</h2>
            {!editingPref && (
              <button
                onClick={() => { setPrefDraft(deal.investor_preference || ''); setEditingPref(true); }}
                style={{ background: '#fff', color: '#4F3FE0', border: '1px solid #E4E2F2', borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
              >
                {deal.investor_preference ? 'Edit' : '+ Add'}
              </button>
            )}
          </div>

          {editingPref ? (
            <div>
              <PreferenceInput
                value={prefDraft}
                onChange={setPrefDraft}
                placeholder={'Type it, or record a voice note. For example: "Deepinder Goyal (Zomato) has already invested in this company — show investors like him, plus investors who backed companies like Mamaearth."'}
              />
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button
                  onClick={savePreference}
                  disabled={savingPref || matching}
                  style={{ background: '#4F3FE0', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: sora }}
                >
                  {savingPref || matching ? 'Saving & matching…' : 'Save & re-run matching'}
                </button>
                <button
                  onClick={() => setEditingPref(false)}
                  disabled={savingPref}
                  style={{ background: '#fff', color: '#6B6980', border: '1px solid #E4E2F2', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: sora }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : deal.investor_preference ? (
            <div>
              <p style={{ fontSize: 14, color: '#23223A', margin: '0 0 12px', whiteSpace: 'pre-wrap' }}>{deal.investor_preference}</p>
              {deal.preference_keywords && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 8px', alignItems: 'center' }}>
                  {(deal.preference_keywords.explicit || []).map((k: string) => (
                    <span key={'e' + k} style={{ background: '#EDEBFC', color: '#4F3FE0', padding: '4px 12px', borderRadius: 14, fontSize: 12, fontWeight: 600 }}>{k}</span>
                  ))}
                  {(deal.preference_keywords.types || []).map((k: string) => (
                    <span key={'t' + k} style={{ background: '#FDF0E4', color: '#B4650F', padding: '4px 12px', borderRadius: 14, fontSize: 12, fontWeight: 600 }}>{k}</span>
                  ))}
                  {(deal.preference_keywords.related || []).length > 0 && (
                    <span style={{ fontSize: 12, color: '#9997AC', marginLeft: 4 }}>AI also looked at:</span>
                  )}
                  {(deal.preference_keywords.related || []).map((k: string) => (
                    <span key={'r' + k} style={{ background: '#F1F0F5', color: '#6B6980', padding: '4px 12px', borderRadius: 14, fontSize: 12, fontWeight: 600 }}>{k}</span>
                  ))}
                </div>
              )}
              {!deal.preference_keywords && (
                <p style={{ fontSize: 12, color: '#9997AC', margin: 0 }}>Applied the next time you run matching.</p>
              )}
            </div>
          ) : (
            <p style={{ fontSize: 13, color: '#9997AC', margin: 0 }}>
              Optional — tell the matcher what kind of investors you want (for example &quot;investors like Deepinder Goyal, or who backed Mamaearth&quot;), by typing or a voice note.
            </p>
          )}
        </div>

        {deal.extracted_data && (
          <div style={{ border: '1px solid #ECEBF5', background: '#FAF9FE', borderRadius: 16, padding: 22, marginBottom: 20 }}>
            <h2 style={{ fontSize: 15, marginBottom: 10, color: '#4F3FE0', fontFamily: sora }}>AI Company Brief</h2>
            {deal.extracted_data.one_liner && (
              <p style={{ fontSize: 14, color: '#23223A', marginBottom: 10 }}>{deal.extracted_data.one_liner}</p>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', fontSize: 13, color: '#4B4860', marginBottom: 10 }}>
              {deal.extracted_data.sector && <span><strong>Sector:</strong> {deal.extracted_data.sector}</span>}
              {deal.extracted_data.stage && <span><strong>Stage:</strong> {deal.extracted_data.stage}</span>}
              {deal.extracted_data.geography && <span><strong>Geography:</strong> {deal.extracted_data.geography}</span>}
              {deal.extracted_data.funding_ask && (
                <span><strong>Ask:</strong> ${Number(deal.extracted_data.funding_ask).toLocaleString()}</span>
              )}
            </div>
            {Array.isArray(deal.extracted_data.key_highlights) && deal.extracted_data.key_highlights.length > 0 && (
              <div style={{ marginBottom: 10 }}>
                <strong style={{ fontSize: 13, color: '#4F3FE0', fontFamily: sora }}>Traction / highlights:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, color: '#4B4860' }}>
                  {deal.extracted_data.key_highlights.map((h: string, i: number) => (
                    <li key={i} style={{ marginBottom: 3 }}>{h}</li>
                  ))}
                </ul>
              </div>
            )}
            {deal.extracted_data.thesis_summary && (
              <p style={{ fontSize: 13, color: '#6B6980', fontStyle: 'italic', marginTop: 8 }}>
                {deal.extracted_data.thesis_summary}
              </p>
            )}
          </div>
        )}

        {matches.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 12px', marginBottom: 28, alignItems: 'center' }}>
            <strong style={{ color: '#23223A', fontSize: 13, fontFamily: sora, marginRight: 4 }}>By type:</strong>
            {['VC', 'Angels', 'HNI', 'Others'].map((k) =>
              typeCounts[k] ? (
                <span key={k} style={{ background: '#F1F0F5', color: '#4B4860', padding: '5px 12px', borderRadius: 14, fontSize: 12, fontWeight: 600 }}>
                  {k}: {typeCounts[k]}
                </span>
              ) : null
            )}
          </div>
        )}

        {matches.length === 0 && !matching && (
          <p style={{ color: '#9997AC', fontSize: 14 }}>
            No matches yet — click the button above. This checks sector (most important),
            geography, ticket size, then stage against your investor database
            {deal.investor_preference ? ', and your investor preference' : ''}.
          </p>
        )}

        {matches.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
            {(['All', 'Strong Match', 'Good Match', 'Possible Match'] as const)
              .filter((cat) => cat === 'All' || (groups.find((g) => g.cat === cat)?.items.length || 0) > 0)
              .map((cat) => {
              const isAll = cat === 'All';
              const count = isAll ? matches.length : groups.find((g) => g.cat === cat)?.items.length || 0;
              const active = isAll ? selectedCategory === null : selectedCategory === cat;
              const colors = isAll ? { bg: '#23223A', fg: '#fff' } : badgeColor[cat];
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(isAll ? null : cat)}
                  style={{
                    background: active ? colors.bg : '#fff',
                    color: active ? colors.fg : '#6B6980',
                    border: active ? 'none' : '1px solid #E4E2F2',
                    padding: '9px 18px',
                    borderRadius: 20,
                    fontSize: 13,
                    fontWeight: 700,
                    fontFamily: sora,
                    cursor: 'pointer',
                  }}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        )}

        {groups.filter(({ cat }) => selectedCategory === null || cat === selectedCategory).map(({ cat, items }) =>
          items.length ? (
            <div key={cat} style={{ marginBottom: 32 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <span style={{ background: badgeColor[cat].bg, color: badgeColor[cat].fg, padding: '6px 16px', borderRadius: 20, fontSize: 13, fontWeight: 700, fontFamily: sora }}>
                  {cat}
                </span>
                <span style={{ color: '#9997AC', fontSize: 13 }}>{items.length}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                {items.map((m) => (
                  <div key={m.id} style={{ background: '#fff', border: '1px solid #ECEBF5', borderRadius: 16, padding: 20 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#EDEBFC', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#4F3FE0" strokeWidth="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 15, fontFamily: sora }}>{m.investors.investor_name}</div>
                      </div>
                      {m.investors.linkedin && (
                        <a
                          href={m.investors.linkedin}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="View LinkedIn profile"
                          style={{ width: 30, height: 30, borderRadius: 8, background: '#EDEBFC', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="#4F3FE0"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.03-1.85-3.03-1.85 0-2.14 1.45-2.14 2.94v5.66H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29zM5.34 7.43a2.07 2.07 0 1 1 0-4.13 2.07 2.07 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45z"/></svg>
                        </a>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: '#6B6980', marginBottom: 8 }}>
                      {[m.investors.type, m.investors.country].filter(Boolean).join(' · ')}
                      {m.investors.email ? ` · ${m.investors.email}` : ''}
                    </div>
                    <div style={{ fontSize: 12, color: '#4F3FE0', marginBottom: 8, fontWeight: 600 }}>{m.rationale}</div>
                    {m.investors.description && (
                      <div style={{ fontSize: 12, color: '#6B6980', lineHeight: 1.5 }}>
                        {m.investors.description.slice(0, 220)}
                        {m.investors.description.length > 220 ? '…' : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}
