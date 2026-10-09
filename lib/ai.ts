// Shared AI helpers (server-only). Used by the deal-analysis, matching and
// voice-transcription API routes.

const GEMINI_MODEL = 'gemini-3.1-flash-lite';
const GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';

async function callGeminiParts(parts: any[], attempt = 1): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured on the server.');

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ parts }] }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    // Gemini's free tier occasionally returns 503 (overloaded) or 429 (rate
    // limited) — these are transient, so retry a couple of times with a
    // short delay before giving up.
    if ((res.status === 503 || res.status === 429) && attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 2000));
      return callGeminiParts(parts, attempt + 1);
    }
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
}

async function callGemini(prompt: string): Promise<string> {
  return callGeminiParts([{ text: prompt }]);
}

async function callGroq(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured on the server.');

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

// Tries each configured AI provider in order, falling back to the next one
// if the previous fails (e.g. temporary overload) — so a single provider
// having a bad day never blocks the whole feature.
export async function callAI(prompt: string): Promise<{ text: string; provider: string }> {
  const errors: string[] = [];

  if (process.env.GEMINI_API_KEY) {
    try {
      return { text: await callGemini(prompt), provider: 'Gemini' };
    } catch (e: any) {
      errors.push(e.message);
    }
  }

  if (process.env.GROQ_API_KEY) {
    try {
      return { text: await callGroq(prompt), provider: 'Groq' };
    } catch (e: any) {
      errors.push(e.message);
    }
  }

  throw new Error(`All AI providers failed. ${errors.join(' | ')}`);
}

export function extractJsonObject(text: string): any {
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON object found in AI response.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

// A short romanized-Hinglish sample nudges Whisper to write Hindi speech in
// English letters (instead of Devanagari) and keeps names readable.
const WHISPER_HINT =
  'Mujhe aise investors chahiye jo fintech aur consumer startups me invest karte hain. Angel investors, VC fund, family office.';

async function transcribeWithGroq(audio: Buffer): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured on the server.');

  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'voice-note.wav');
  form.append('model', GROQ_WHISPER_MODEL);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  form.append('prompt', WHISPER_HINT);

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq transcription error (${res.status}): ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  return (data?.text || '').trim();
}

async function transcribeWithGemini(audio: Buffer): Promise<string> {
  const text = await callGeminiParts([
    {
      text:
        'Transcribe this voice note exactly as spoken. The speaker may mix Hindi and English (Hinglish). ' +
        'Write everything in English letters (Roman script), spell company, fund and investor names properly, ' +
        'and output ONLY the transcript — no quotes, no commentary. If there is no speech, output nothing.',
    },
    { inline_data: { mime_type: 'audio/wav', data: audio.toString('base64') } },
  ]);
  return text.trim();
}

// Converts a short voice note (WAV) to text. Whisper (Groq) first, Gemini as
// the fallback.
export async function transcribeAudio(audio: Buffer): Promise<{ text: string; provider: string }> {
  const errors: string[] = [];

  const clean = (t: string) => (t.includes('Mujhe aise investors chahiye jo fintech aur consumer') ? '' : t);

  if (process.env.GROQ_API_KEY) {
    try {
      return { text: clean(await transcribeWithGroq(audio)), provider: 'Groq' };
    } catch (e: any) {
      errors.push(e.message);
    }
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      return { text: await transcribeWithGemini(audio), provider: 'Gemini' };
    } catch (e: any) {
      errors.push(e.message);
    }
  }

  throw new Error(`Voice transcription failed. ${errors.join(' | ') || 'No AI key configured.'}`);
}
