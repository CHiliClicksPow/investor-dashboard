'use client';

import { useEffect, useRef, useState } from 'react';

const MAX_SECONDS = 90;

// Text box where the advisor describes the kind of investors they want —
// by typing, by recording a voice note (turned into text for them to edit), or both.
export default function PreferenceInput({
  value,
  onChange,
  placeholder,
  minHeight = 110,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  minHeight?: number;
}) {
  const [state, setState] = useState<'idle' | 'recording' | 'converting'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const secondsRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function startRecording() {
    setError(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Voice recording is not supported in this browser — please type instead (Chrome works best).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = handleStopped;
      recorderRef.current = recorder;
      recorder.start();
      secondsRef.current = 0;
      setSeconds(0);
      setState('recording');
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= MAX_SECONDS) stopRecording();
      }, 1000);
    } catch {
      setError('Could not access the microphone. Allow microphone permission for this site in your browser and try again.');
    }
  }

  function stopRecording() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  }

  async function handleStopped() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunksRef.current, { type: recorderRef.current?.mimeType || 'audio/webm' });
    if (blob.size < 2000) {
      setState('idle');
      setError('That recording was too short — please try again.');
      return;
    }
    setState('converting');
    try {
      const wav = await toWav16k(blob);
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: wav,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not convert the voice note.');
      const text = (data.text || '').trim();
      if (!text) {
        setError('No speech was picked up — please try again a little closer to the microphone.');
      } else {
        const current = valueRef.current.trim();
        onChangeRef.current(current ? `${current} ${text}` : text);
      }
    } catch (e: any) {
      setError(e.message || 'Could not convert the voice note.');
    }
    setState('idle');
  }

  const mm = String(Math.floor(seconds / 60));
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%',
          border: '1px solid #E4E2F2',
          borderRadius: 10,
          padding: '12px 16px',
          fontSize: 14,
          boxSizing: 'border-box',
          fontFamily: "'DM Sans', sans-serif",
          color: '#23223A',
          minHeight,
          resize: 'vertical',
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
        {state === 'idle' && (
          <button type="button" onClick={startRecording} style={pillButton('#4F3FE0', '#EDEBFC')}>
            <MicIcon /> Record voice note
          </button>
        )}
        {state === 'recording' && (
          <button type="button" onClick={stopRecording} style={pillButton('#fff', '#D6336C')}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: '#fff', display: 'inline-block' }} />
            Stop &amp; convert to text · {mm}:{ss}
          </button>
        )}
        {state === 'converting' && (
          <span style={{ fontSize: 13, color: '#6B6980' }}>Converting your voice note to text…</span>
        )}
        <span style={{ fontSize: 12, color: '#9997AC' }}>
          Hindi, English or Hinglish — the text appears above and you can edit it. Max {MAX_SECONDS} sec.
        </span>
      </div>

      {error && <p style={{ color: '#C0392B', fontSize: 13, marginTop: 8 }}>{error}</p>}
    </div>
  );
}

function pillButton(color: string, background: string): React.CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    background,
    color,
    border: 'none',
    borderRadius: 20,
    padding: '9px 16px',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: "'Sora', sans-serif",
  };
}

function MicIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v4" />
    </svg>
  );
}

// Browsers record in different formats (webm/mp4); the transcription service is
// happiest with plain 16 kHz mono WAV, so convert here.
async function toWav16k(blob: Blob): Promise<Blob> {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new Ctx();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();

  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);

  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 16000, true);
  view.setUint32(28, 16000 * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}
