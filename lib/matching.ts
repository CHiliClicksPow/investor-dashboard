// Server-only: runs investor matching for a deal, applying the advisor's
// free-text "what kind of investors do I want" preference when there is one.

import { callAI, extractJsonObject } from '@/lib/ai';

export interface PreferenceKeywords {
  explicit: string[]; // names / companies the advisor actually mentioned
  related: string[]; // AI-suggested similar investors / portfolio companies
  types: string[]; // angel, vc, family office, hni, corporate, accelerator
  summary: string;
  source: 'ai' | 'basic';
}

export interface MatchResult {
  matchCount: number;
  keywords: PreferenceKeywords | null;
  warning?: string;
}

// What each investor-type word is searched as inside the investors' "type" column.
const TYPE_SYNONYMS: Record<string, string[]> = {
  angel: ['angel'],
  vc: ['venture', 'vc'],
  'family office': ['family office'],
  hni: ['hni', 'high net worth'],
  corporate: ['corporate', 'strategic'],
  accelerator: ['accelerator', 'incubator'],
};

function cleanList(list: any, max: number): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    // Strip characters that have special meaning in search patterns.
    const v = item.replace(/[%_\\"']/g, ' ').replace(/\s+/g, ' ').trim();
    if (v.length < 3 || v.length > 60) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

const STOPWORDS = new Set([
  'i', 'we', 'the', 'a', 'an', 'and', 'or', 'only', 'also', 'show', 'investors', 'investor', 'startups',
  'startup', 'company', 'companies', 'angels', 'angel', 'vc', 'vcs', 'hni', 'family', 'office', 'offices',
  'india', 'indian', 'mujhe', 'chahiye',
]);

// Used only when AI is unavailable: grabs capitalised words/phrases ("Mamaearth",
// "Deepinder Goyal") from the text as names to look for.
function basicKeywords(text: string): PreferenceKeywords {
  const matches = text.match(/[A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*/g) || [];
  const names = matches.filter((m) => !STOPWORDS.has(m.toLowerCase()));
  const lower = text.toLowerCase();
  const types: string[] = [];
  if (/\bangels?\b/.test(lower)) types.push('angel');
  if (/\b(vc|vcs|venture)\b/.test(lower)) types.push('vc');
  if (/family office/.test(lower)) types.push('family office');
  if (/\bhni\b|high net worth/.test(lower)) types.push('hni');
  return { explicit: cleanList(names, 8), related: [], types, summary: text.slice(0, 160), source: 'basic' };
}

export async function parsePreference(text: string, deal: any): Promise<PreferenceKeywords> {
  const prompt = `You help an investor-matching tool for a fundraising advisory firm. An advisor described, in their own words, what kind of investors they want for a startup deal. The text may be in English, Hindi or Hinglish.

Deal: ${deal.company_name || '(unnamed)'}
Sector: ${deal.sector || '(not provided)'}
Stage: ${deal.stage || '(not provided)'}
Geography: ${deal.geography || '(not provided)'}

Advisor's wish:
"""
${text.slice(0, 1500)}
"""

Respond with ONLY a raw JSON object (no markdown, no commentary):
{
  "explicit": ["investor names, fund names or portfolio companies the advisor actually mentioned, written in English letters. Add common spelling variants as separate items (e.g. 'Mamaearth' and 'Mama Earth'). Max 8."],
  "related": ["up to 8 OTHER well-known investors, funds, angels or portfolio companies that are genuinely similar to or co-invested with what the advisor described. Only include names you are confident exist and are relevant. English letters."],
  "types": ["only if the advisor expressed a preference for investor types, any of: angel, vc, family office, hni, corporate, accelerator"],
  "summary": "one short English sentence restating what the advisor wants"
}
Rules: names only (no generic words like 'investors' or 'startups'); empty arrays are fine.`;

  const { text: raw } = await callAI(prompt);
  const parsed = extractJsonObject(raw);

  const explicit = cleanList(parsed.explicit, 8);
  const explicitKeys = new Set(explicit.map((e) => e.toLowerCase()));
  const related = cleanList(parsed.related, 8).filter((r) => !explicitKeys.has(r.toLowerCase()));
  const types = (Array.isArray(parsed.types) ? parsed.types : [])
    .map((t: any) => String(t).toLowerCase().trim())
    .filter((t: string) => t in TYPE_SYNONYMS);

  return {
    explicit,
    related,
    types: Array.from(new Set<string>(types)),
    summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 240) : '',
    source: 'ai',
  };
}

// Re-scores the deal's investors in the database (see add-investor-preference.sql
// for the scoring) and returns how many matches were saved.
export async function runMatching(supabase: any, dealId: string): Promise<MatchResult> {
  const { data: deal, error: dealErr } = await supabase.from('deals').select('*').eq('id', dealId).single();
  if (dealErr || !deal) throw new Error('Deal not found');

  const pref = (deal.investor_preference || '').trim();
  let keywords: PreferenceKeywords | null = null;
  let warning: string | undefined;

  if (pref) {
    const cached = deal.preference_keywords as PreferenceKeywords | null;
    if (cached && Array.isArray(cached.explicit)) {
      keywords = cached;
    } else {
      try {
        keywords = await parsePreference(pref, deal);
        // Remember it so re-runs don't need the AI again.
        await supabase.from('deals').update({ preference_keywords: keywords }).eq('id', dealId);
      } catch {
        keywords = basicKeywords(pref);
        warning = 'AI could not read the investor preference right now, so only the names you typed were used. Try re-running in a minute.';
      }
    }
  }

  const params: Record<string, any> = { p_deal_id: dealId };
  if (keywords) {
    params.p_keywords = keywords.explicit;
    params.p_related = keywords.related;
    params.p_types = keywords.types.flatMap((t) => TYPE_SYNONYMS[t] || [t]);
  }

  const { data: inserted, error } = await supabase.rpc('match_investors_for_deal', params);
  if (error) {
    if (keywords && /could not find the function|does not exist/i.test(error.message || '')) {
      throw new Error('Database update for investor preferences has not been applied yet — run add-investor-preference.sql in Supabase first.');
    }
    throw new Error(error.message);
  }

  return { matchCount: typeof inserted === 'number' ? inserted : 0, keywords, warning };
}
