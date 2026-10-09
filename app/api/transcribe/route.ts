import { NextResponse } from 'next/server';
import { transcribeAudio } from '@/lib/ai';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Turns a short voice note (16 kHz WAV, sent as the raw request body) into text.
export async function POST(req: Request) {
  try {
    const audio = Buffer.from(await req.arrayBuffer());
    if (audio.length < 4000) {
      return NextResponse.json({ error: 'That recording was too short — please try again.' }, { status: 400 });
    }
    if (audio.length > 4_000_000) {
      return NextResponse.json({ error: 'That recording is too long — please keep it under about 2 minutes.' }, { status: 413 });
    }

    const { text, provider } = await transcribeAudio(audio);
    return NextResponse.json({ text, provider });
  } catch (err: any) {
    console.error('transcribe error:', err);
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
