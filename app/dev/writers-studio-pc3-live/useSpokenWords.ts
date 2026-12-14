'use client';

/** Speaking to MAIA from the notebook's one line. The recording goes only to the Studio's own transcription; the words come back
    into the line for the writer to read, change and send. Nothing is sent to MAIA by speaking alone. */
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/http/apiBase';
import { readTranscript } from '@/lib/voice/transcribeResponse';

export type SpokenState = 'idle' | 'listening' | 'writing';

export function useSpokenWords(onWords: (words: string) => void, quiet = false): {
  state: SpokenState; problem: string | null; toggle: () => void;
} {
  const [state, setState] = useState<SpokenState>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  const hush = useRef(quiet);
  hush.current = quiet;
  const deliver = useRef(onWords);
  deliver.current = onWords;

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      const active = recorder.current;
      if (active && active.state !== 'inactive') active.stop();
      active?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const active = recorder.current;
    if (quiet && active && active.state !== 'inactive') active.stop();
  }, [quiet]);

  const write = async (audio: Blob) => {
    if (gone.current) return;
    if (hush.current) { setState('idle'); return; }
    if (audio.size === 0) { setState('idle'); setProblem('I didn’t hear anything. Try once more.'); return; }
    setState('writing');
    try {
      const form = new FormData();
      form.append('file', audio, 'writers-studio-capture.webm');
      const response = await apiFetch('/api/voice/transcribe-simple', { method: 'POST', body: form });
      const words = response.ok ? readTranscript(await response.json().catch(() => ({}))) : '';
      if (gone.current || hush.current) return;
      if (words) deliver.current(words); else setProblem('I couldn’t make out the words. Try once more, or type them.');
    } catch {
      if (!gone.current) setProblem('I couldn’t make out the words. Try once more, or type them.');
    } finally {
      if (!gone.current) setState('idle');
    }
  };

  const toggle = async () => {
    if (state === 'writing' || hush.current) return;
    if (state === 'listening') { recorder.current?.stop(); return; }
    setProblem(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setProblem('This browser has no microphone for me to use. You can type instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (gone.current || hush.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported?.(t));
      const next = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
      const pieces: Blob[] = [];
      next.ondataavailable = (event) => { if (event.data.size > 0) pieces.push(event.data); };
      next.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        void write(new Blob(pieces, { type: next.mimeType || 'audio/webm' }));
      };
      recorder.current = next;
      next.start();
      setState('listening');
    } catch {
      setProblem('Allow the microphone in your browser to speak, or type instead.');
    }
  };

  return { state, problem, toggle: () => { void toggle(); } };
}
