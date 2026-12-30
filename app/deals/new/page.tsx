'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import NavBar from '@/components/NavBar';
import LoadingLogo from '@/components/LoadingLogo';
import PreferenceInput from '@/components/PreferenceInput';

export default function NewDealPage() {
  const router = useRouter();
  const supabase = createClient();

  const [role, setRole] = useState<'startup_consultant' | 'investment_analyst' | ''>('');
  const [companyName, setCompanyName] = useState('');
  const [oneLiner, setOneLiner] = useState('');
  const [sector, setSector] = useState('');
  const [stage, setStage] = useState('');
  const [geography, setGeography] = useState('');
  const [fundingAsk, setFundingAsk] = useState('');
  const [notes, setNotes] = useState('');
  const [investorPreference, setInvestorPreference] = useState('');
  const [deckFile, setDeckFile] = useState<File | null>(null);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!role) {
      setError('Please choose who you are: Startup consultant or Investment analyst.');
      return;
    }
    setSaving(true);
    setError(null);

    try {
      const { data: userData } = await supabase.auth.getUser();

      const { data: deal, error: insertError } = await supabase
        .from('deals')
        .insert({
          company_name: companyName,
          one_liner: oneLiner || null,
          sector: sector || null,
          stage: stage || null,
          geography: geography || null,
          funding_ask: fundingAsk ? parseFloat(fundingAsk) : null,
          info_notes: notes || null,
          investor_preference: investorPreference.trim() || null,
          status: 'active',
          created_by_role: role,
          created_by: userData.user?.id,
        })
        .select()
        .single();

      if (insertError) throw insertError;

      let analyzed = false;
      if (deckFile) {
        const path = `${deal.id}/${deckFile.name}`;
        const { error: upErr } = await supabase.storage.from('pitch-decks').upload(path, deckFile);
        if (!upErr) await supabase.from('deals').update({ pitch_deck_path: path }).eq('id', deal.id);
      }
      if (modelFile) {
        const path = `${deal.id}/${modelFile.name}`;
        const { error: upErr } = await supabase.storage.from('financial-models').upload(path, modelFile);
        if (!upErr) await supabase.from('deals').update({ financial_model_path: path }).eq('id', deal.id);
      }

      if (deckFile || modelFile) {
        setSaving(false);
        setAnalyzing(true);
        try {
          await fetch('/api/analyze-deal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dealId: deal.id }),
          });
          analyzed = true;
        } catch {
          // Non-fatal — they can click "Analyze with AI" again from the deal page.
        }
        setAnalyzing(false);
      }

      router.push(`/deals/${deal.id}`);
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div>
      <NavBar />
      <div style={{ maxWidth: 720, margin: '48px auto', fontFamily: "Inter, system-ui, sans-serif", padding: 24 }}>
        <h1 style={{ fontSize: 26, marginBottom: 6, fontFamily: "Inter, sans-serif", color: '#0b1b33' }}>New Deal</h1>
        <p style={{ color: '#5b6b82', fontSize: 14, marginBottom: 28 }}>
          Fill in what you know. If you attach a pitch deck (PDF) or financial model
          (Excel), AI reads it automatically and writes a brief — sector, stage, traction,
          funding ask — right on the deal page, filling in anything you left blank.
        </p>

        <form onSubmit={handleSubmit} style={{ background: '#fff', border: '1px solid #e4ecf5', borderRadius: 16, padding: 32, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Field label="Who are you?" required>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {([['startup_consultant', 'Startup consultant'], ['investment_analyst', 'Investment analyst']] as const).map(([val, label]) => {
                const on = role === val;
                return (
                  <button
                    type="button"
                    key={val}
                    onClick={() => { setRole(val); setError(null); }}
                    aria-pressed={on}
                    style={{
                      flex: '1 1 220px',
                      textAlign: 'left',
                      padding: '14px 18px',
                      borderRadius: 12,
                      cursor: 'pointer',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 15,
                      fontWeight: 700,
                      color: on ? '#0b1b33' : '#5b6b82',
                      background: on ? '#e7f1fd' : '#fff',
                      border: on ? '2px solid #1380f0' : '1px solid #dfe6ee',
                    }}
                  >
                    {on ? '● ' : '○ '}{label}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Company name" required>
            <input style={inputStyle} value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
          </Field>

          <Field label="One-liner">
            <input style={inputStyle} value={oneLiner} onChange={(e) => setOneLiner(e.target.value)} placeholder="What the company does, in one sentence" />
          </Field>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <Field label="Sector" style={{ flex: '1 1 200px' }}>
              <input style={inputStyle} value={sector} onChange={(e) => setSector(e.target.value)} placeholder="e.g. Fintech" />
            </Field>
            <Field label="Stage" style={{ flex: '1 1 200px' }}>
              <input style={inputStyle} value={stage} onChange={(e) => setStage(e.target.value)} placeholder="e.g. Seed, Series A" />
            </Field>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <Field label="Geography" style={{ flex: '1 1 200px' }}>
              <input style={inputStyle} value={geography} onChange={(e) => setGeography(e.target.value)} placeholder="e.g. India, UAE" />
            </Field>
            <Field label="Funding ask (USD)" style={{ flex: '1 1 200px' }}>
              <input style={inputStyle} type="number" value={fundingAsk} onChange={(e) => setFundingAsk(e.target.value)} placeholder="e.g. 500000" />
            </Field>
          </div>

          <Field label="Notes">
            <textarea style={{ ...inputStyle, minHeight: 90 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          <Field label="What kind of investors do you want? (optional)">
            <PreferenceInput
              value={investorPreference}
              onChange={setInvestorPreference}
              placeholder={'Type it, or record a voice note. For example: "Deepinder Goyal (Zomato) has already invested in this company — show investors like him, plus investors who backed companies like Mamaearth." or "Only angels and family offices who back consumer brands."'}
            />
          </Field>

          <Field label="Pitch deck (PDF and PPTX read automatically)">
            <div style={dropZoneStyle}>
              <input type="file" accept=".pdf,.ppt,.pptx" onChange={(e) => setDeckFile(e.target.files?.[0] || null)} style={{ fontSize: 13 }} />
            </div>
          </Field>

          <Field label="Financial model (Excel/CSV, read automatically)">
            <div style={dropZoneStyle}>
              <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => setModelFile(e.target.files?.[0] || null)} style={{ fontSize: 13 }} />
            </div>
          </Field>

          {error && <p style={{ color: '#C0392B', fontSize: 13 }}>{error}</p>}

          {analyzing && <LoadingLogo label="Reading pitch deck & writing brief…" />}

          <button type="submit" disabled={saving || analyzing} style={buttonStyle}>
            {saving ? 'Saving…' : analyzing ? 'Please wait…' : 'Create deal & find matches'}
          </button>
        </form>
      </div>
    </div>
  );
}

function Field({ label, required, children, style }: any) {
  return (
    <div style={style}>
      <label style={{ fontSize: 12, fontWeight: 600, color: '#5b6b82', display: 'block', marginBottom: 8, fontFamily: "Inter, sans-serif", letterSpacing: '0.02em' }}>
        {label}{required && ' *'}
      </label>
      {children}
    </div>
  );
}

const dropZoneStyle: React.CSSProperties = {
  border: '2px dashed #cfe2f9',
  background: '#f5f9fd',
  borderRadius: 12,
  padding: '16px 18px',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid #dfe6ee',
  borderRadius: 10,
  padding: '12px 16px',
  fontSize: 14,
  boxSizing: 'border-box',
  fontFamily: "Inter, sans-serif",
  color: '#0b1b33',
};

const buttonStyle: React.CSSProperties = {
  background: '#1380f0',
  color: '#fff',
  border: 'none',
  borderRadius: 10,
  padding: '14px',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: "Inter, sans-serif",
};
