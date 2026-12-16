'use client';

/**
 * Speak a question to MAIA, and have answers read aloud (founder-authorized
 * 2026-12-01, #1893).
 *
 * Speaking: the browser records (MediaRecorder), the recording goes once to
 * Soullab's own speech service (/api/voice/transcribe-simple, local Whisper) and
 * what comes back is put in the question box. It is never sent to MAIA until the
 * astrologer reviews it and presses Ask. The route holds the recording in memory
 * for that one request only.
 *
 * Reading aloud uses the browser's own speech synthesis only: no network, and
 * off until the astrologer turns it on.
 */
import { Mic, Square, Volume2, VolumeX } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/http/apiBase';
import { micErrorMessage, voiceStatusMessage } from './inHand';
import styles from './pro-ask-maia.module.css';

const NOTE_KEY = 'maia.astroPro.voiceNoteSeen';
const MAX_SECONDS = 120;
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

type Phase = 'idle' | 'listening' | 'transcribing' | 'error';

function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
}
const extFor = (mime: string) => (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm');

/**
 * Whether the server accepts spoken questions. Set once by the page from the server's
 * own switch; defaults to false so an unknown answer hides the microphone.
 */
export const ProVoiceInputContext = createContext<boolean>(false);

export function useVoiceInput(onTranscript: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);
  const discard = useRef(false);
  const deliver = useRef(onTranscript);
  deliver.current = onTranscript;

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');
    mounted.current = true;
    return () => {
      mounted.current = false;
      discard.current = true;
      if (timer.current) clearInterval(timer.current);
      try { if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop(); } catch { /* already stopped */ }
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const release = useCallback(() => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const transcribe = useCallback(async (blob: Blob, mime: string) => {
    try {
      const form = new FormData();
      form.append('file', blob, `recording.${extFor(mime)}`);
      // No Content-Type: the browser sets the multipart boundary.
      const res = await apiFetch('/api/voice/transcribe-simple', { method: 'POST', body: form, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!mounted.current) return;
      if (!res.ok || body?.success === false) {
        setPhase('error'); setMessage(voiceStatusMessage(res.status)); return;
      }
      const text = typeof body?.transcription === 'string' ? body.transcription.trim() : '';
      if (!text) {
        setPhase('error');
        setMessage('I didn’t catch anything. Try again a little closer to the microphone, or type your question.');
        return;
      }
      deliver.current(text);
      setPhase('idle'); setMessage('Your words are in the question box. Check them, then press Ask.');
    } catch {
      if (mounted.current) { setPhase('error'); setMessage(voiceStatusMessage(0)); }
    }
  }, []);

  const start = useCallback(async () => {
    // A second press during the permission prompt must not open a second stream.
    if (startingRef.current || phase === 'listening' || phase === 'transcribing') return;
    startingRef.current = true;
    setStarting(true);
    setMessage(null);
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      startingRef.current = false;
      if (mounted.current) { setStarting(false); setPhase('error'); setMessage(micErrorMessage((e as { name?: string })?.name)); }
      return;
    }
    startingRef.current = false;
    // Unmounted (cancelled) while the prompt was open: never keep the stream.
    if (!mounted.current) { media.getTracks().forEach((t) => t.stop()); return; }
    setStarting(false);
    stream.current = media;
    const mime = pickMime();
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined); }
    catch { release(); setPhase('error'); setMessage(micErrorMessage(undefined)); return; }
    const chunks: Blob[] = [];
    discard.current = false;
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
    rec.onstop = () => {
      release();
      if (discard.current || !mounted.current) return;
      const type = rec.mimeType || mime || 'audio/webm';
      const blob = new Blob(chunks, { type });
      if (blob.size === 0) { setPhase('error'); setMessage('Nothing was recorded. Try again, or type your question.'); return; }
      setPhase('transcribing');
      void transcribe(blob, type);
    };
    recorder.current = rec;
    rec.start();
    let elapsed = 0;
    setSeconds(0);
    setPhase('listening');
    timer.current = setInterval(() => {
      elapsed += 1;
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS && rec.state !== 'inactive') rec.stop();
    }, 1000);
  }, [phase, release, transcribe]);

  const stop = useCallback(() => {
    const rec = recorder.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  // Escape stops the recording.
  useEffect(() => {
    if (phase !== 'listening') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); stop(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, stop]);

  return { supported, phase, starting, seconds, message, start, stop };
}

/** The browser's own speech synthesis. Nothing leaves the device. */
export function useReadAloud() {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined');
    return () => { try { window.speechSynthesis?.cancel(); } catch { /* none */ } };
  }, []);
  const stop = useCallback(() => {
    try { window.speechSynthesis?.cancel(); } catch { /* none */ }
    setSpeaking(false);
  }, []);
  const speak = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch { setSpeaking(false); }
  }, []);
  return { supported, speaking, speak, stop };
}

function noteSeen(): boolean {
  try { return window.localStorage.getItem(NOTE_KEY) === '1'; } catch { return false; }
}
function rememberNote() {
  try { window.localStorage.setItem(NOTE_KEY, '1'); } catch { /* asked again next time */ }
}

export function ProVoiceBar({ onTranscript, disabled, readAloud, setReadAloud, speech }: {
  onTranscript: (text: string) => void;
  disabled: boolean;
  readAloud: boolean;
  setReadAloud: (on: boolean) => void;
  speech: ReturnType<typeof useReadAloud>;
}) {
  const voice = useVoiceInput(onTranscript);
  const voiceOn = useContext(ProVoiceInputContext);
  const [asking, setAsking] = useState(false);
  const showMic = voiceOn && voice.supported;
  if (!showMic && !speech.supported) return null;

  const listening = voice.phase === 'listening';
  const busy = voice.phase === 'transcribing';
  // The live region announces state changes only; the running seconds stay outside it.
  const status = listening ? 'Listening. Press Stop or Escape when you have finished.'
    : busy ? 'Turning your words into text…'
    : voice.message ?? '';

  return (
    <div className={styles.voice}>
      <div className={styles.voiceRow}>
        {showMic && (listening ? (
          <button type="button" className={styles.micOn} aria-pressed="true" onClick={voice.stop}>
            <Square size={14} aria-hidden="true" /> Stop ({voice.seconds}s)
          </button>
        ) : (
          <button type="button" className={styles.mic} aria-pressed="false" disabled={disabled || busy || voice.starting}
            onClick={() => { if (noteSeen()) void voice.start(); else setAsking(true); }}>
            <Mic size={14} aria-hidden="true" /> {busy ? 'Transcribing…' : voice.starting ? 'Waiting for the microphone…' : 'Speak your question'}
          </button>
        ))}
        {speech.supported && (
          <label className={styles.check}>
            <input type="checkbox" checked={readAloud}
              onChange={(e) => { setReadAloud(e.target.checked); if (!e.target.checked) speech.stop(); }} />
            Read answers aloud
          </label>
        )}
        {speech.speaking && (
          <button type="button" className={styles.mic} onClick={speech.stop}>
            <VolumeX size={14} aria-hidden="true" /> Stop reading
          </button>
        )}
        {speech.supported && !speech.speaking && readAloud && <Volume2 size={14} aria-hidden="true" />}
      </div>
      {asking && (
        <div className={styles.voiceNote} role="group" aria-label="Before you speak">
          <span>Your speech is turned into text by Soullab’s own speech service. Soullab does not keep the recording; only the text you choose to send goes to MAIA.</span>
          <button type="button" onClick={() => { rememberNote(); setAsking(false); void voice.start(); }}>Record</button>
          <button type="button" onClick={() => setAsking(false)}>Not now</button>
        </div>
      )}
      <p role="status" aria-live="polite" className={voice.phase === 'error' ? styles.alert : styles.voiceStatus}>{status}</p>
      {listening && <p className={styles.voiceStatus} aria-hidden="true">{voice.seconds}s</p>}
    </div>
  );
}
