import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { callAI, extractJsonObject } from '@/lib/ai';
import { runMatching } from '@/lib/matching';
import * as XLSX from 'xlsx';

export const runtime = 'nodejs';
export const maxDuration = 60;

// PPTX files are ZIP archives of XML slides — pull the visible text out of
// each slide's XML without needing a heavy/unreliable PPTX-specific library.
async function extractPptxText(buf: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const slideFiles = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)/)![1], 10);
      const nb = parseInt(b.match(/slide(\d+)/)![1], 10);
      return na - nb;
    });

  let text = '';
  for (const f of slideFiles) {
    const xml = await zip.files[f].async('text');
    const matches = xml.match(/<a:t>([^<]*)<\/a:t>/g) || [];
    const slideText = matches.map((m) => m.replace(/<a:t>|<\/a:t>/g, '')).join(' ');
    if (slideText.trim()) text += slideText + '\n\n';
  }
  return text;
}

export async function POST(req: Request) {
  try {
    const { dealId } = await req.json();
    if (!dealId) return NextResponse.json({ error: 'dealId is required' }, { status: 400 });

    const supabase = createAdminClient();

    const { data: deal, error: dealErr } = await supabase.from('deals').select('*').eq('id', dealId).single();
    if (dealErr || !deal) return NextResponse.json({ error: 'Deal not found' }, { status: 404 });

    // --- 1. Extract text from the pitch deck (PDF and PPTX supported) ---
    let deckText = '';
    let deckNote = '';
    if (deal.pitch_deck_path) {
      const isPdf = /\.pdf$/i.test(deal.pitch_deck_path);
      const isPptx = /\.pptx$/i.test(deal.pitch_deck_path);
      if (isPdf || isPptx) {
        const { data: file, error: dlErr } = await supabase.storage.from('pitch-decks').download(deal.pitch_deck_path);
        if (!dlErr && file) {
          try {
            const buf = Buffer.from(await file.arrayBuffer());
            if (isPdf) {
              // @ts-ignore - loaded dynamically at runtime to avoid a known
              // build-time issue with this package's top-level debug code.
              const { default: pdfParse } = await import('pdf-parse');
              const parsed = await pdfParse(buf);
              deckText = parsed.text.slice(0, 8000);
            } else {
              deckText = (await extractPptxText(buf)).slice(0, 8000);
            }
          } catch {
            deckNote = 'Pitch deck was attached but could not be read.';
          }
        }
      } else {
        deckNote = 'Pitch deck is attached but only PDF and PPTX files can be read automatically right now (older .ppt files are stored but not yet parsed).';
      }
    }

    // --- 2. Extract data from the financial model (xlsx/xls/csv supported) ---
    let financialText = '';
    if (deal.financial_model_path && /\.(xlsx|xls|csv)$/i.test(deal.financial_model_path)) {
      const { data: file, error: dlErr } = await supabase.storage.from('financial-models').download(deal.financial_model_path);
      if (!dlErr && file) {
        try {
          const buf = Buffer.from(await file.arrayBuffer());
          const wb = XLSX.read(buf, { type: 'buffer' });
          const parts: string[] = [];
          for (const sheetName of wb.SheetNames.slice(0, 3)) {
            const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]);
            parts.push(`--- Sheet: ${sheetName} ---\n${csv.slice(0, 2000)}`);
          }
          financialText = parts.join('\n\n').slice(0, 5000);
        } catch {
          // ignore — proceed without financial data
        }
      }
    }

    // --- 3. Ask Gemini to extract structured deal info ---
    const extractionPrompt = `You are helping a fundraising advisory firm analyze a startup's deal materials.

Company name: ${deal.company_name}
Typed one-liner: ${deal.one_liner || '(not provided)'}
Typed sector: ${deal.sector || '(not provided)'}
Typed stage: ${deal.stage || '(not provided)'}
Typed geography: ${deal.geography || '(not provided)'}
Typed funding ask: ${deal.funding_ask || '(not provided)'}
Notes from the advisor: ${deal.info_notes || '(none)'}
${deckNote ? `Note: ${deckNote}` : ''}

${deckText ? `--- Pitch deck text (extracted) ---\n${deckText}\n` : '(No pitch deck text available.)'}
${financialText ? `--- Financial model data (extracted) ---\n${financialText}\n` : '(No financial model data available.)'}

Based on everything above, respond with ONLY a raw JSON object (no markdown, no commentary) with these exact keys:
{
  "sector": "best guess at the company's sector/industry, short phrase",
  "stage": "best guess at funding stage (e.g. Pre-seed, Seed, Series A)",
  "geography": "best guess at the company's primary country/market",
  "funding_ask": <number, the funding amount being raised in USD, or null if unknown>,
  "one_liner": "a punchy one-sentence description of what the company does",
  "key_highlights": ["3-5 short bullet points of the most investor-relevant facts: traction, revenue, team, market size, etc."],
  "thesis_summary": "a 2-3 sentence summary of why an investor might find this compelling, written the way an investor's own thesis note would read"
}`;

    const { text: extractionRaw, provider: extractionProvider } = await callAI(extractionPrompt);
    const extracted = extractJsonObject(extractionRaw);

    const updates: Record<string, any> = { extracted_data: extracted };
    if (!deal.sector && extracted.sector) updates.sector = extracted.sector;
    if (!deal.stage && extracted.stage) updates.stage = extracted.stage;
    if (!deal.geography && extracted.geography) updates.geography = extracted.geography;
    if (!deal.funding_ask && extracted.funding_ask) updates.funding_ask = extracted.funding_ask;
    if (!deal.one_liner && extracted.one_liner) updates.one_liner = extracted.one_liner;

    await supabase.from('deals').update(updates).eq('id', dealId);
    const finalDeal = { ...deal, ...updates };

    // --- 4. Populate matches using the rule-based SQL matcher (sector/stage/
    // geography/ticket size, plus the advisor's investor preference if any).
    const match = await runMatching(supabase, dealId);

    return NextResponse.json({
      success: true,
      extracted,
      matchCount: match.matchCount,
      warning: match.warning,
      provider: extractionProvider,
    });
  } catch (err: any) {
    console.error('analyze-deal error:', err);
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
