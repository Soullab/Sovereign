'use client';

/**
 * ASTRO-PRO-TRANSITS-01 — choose a moment, see that sky around the chart.
 *
 * The browser sends only the moment; the natal chart never leaves the page.
 * Aspects are measured here and listed as geometry, without interpretation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePanelState } from './panelMemory';
import ProAskMaiaPanel from './ProAskMaiaPanel';
import { apiFetch } from '@/lib/http/apiBase';
import { aspectReading } from '@/lib/astrology/proTraditionText';
import type { WheelBody } from '@/lib/astrology/proChartGeometry';
import { transitBodies, transitToNatalAspects, type TransitBody } from '@/lib/astrology/proTransits';
import styles from './pro-transit-panel.module.css';

function localNowInputValue(): string {
  const now = new Date();
  now.setSeconds(0, 0);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

type StepUnit = 'hour' | 'day' | 'week' | 'month' | 'year';

/** Moves a datetime-local value by n units, in the viewer's local time. */
function shiftMoment(value: string, unit: StepUnit, n: number): string {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return value;
  if (unit === 'hour') d.setHours(d.getHours() + n);
  else if (unit === 'day') d.setDate(d.getDate() + n);
  else if (unit === 'week') d.setDate(d.getDate() + 7 * n);
  else if (unit === 'month') d.setMonth(d.getMonth() + n);
  else d.setFullYear(d.getFullYear() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function proSkyUrl(isoInstant: string): string {
  return '/api/astrology/pro/sky?at=' + encodeURIComponent(isoInstant);
}

export default function ProTransitPanel({
  natalBodies, transits, onTransits, showNowRequest = 0, skyUrl = proSkyUrl, ask, onAskAspect,
}: {
  /** Ask MAIA about one transit row: the natal body goes in hand and a question is offered (M2). Pro only. */
  onAskAspect?: (aspect: { transit: string; natal: string; type: string }) => void;
  /** Pro only: Ask MAIA about these transits. A shared client page passes none. */
  ask?: { subject: string; houseSystem: string; readsWhose: string };
  /** Where to read the sky; a shared chart reads it through its own link. */
  skyUrl?: (isoInstant: string) => string;
  natalBodies: readonly WheelBody[];
  transits: readonly TransitBody[];
  /** Increments when a "Transits" link asks for the sky now against this chart. */
  showNowRequest?: number;
  onTransits: (bodies: TransitBody[], at: string | null) => void;
}) {
  const [moment, setMoment] = usePanelState('transit.moment', localNowInputValue);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [shownAt, setShownAt] = usePanelState<string | null>('transit.shownAt', null);
  const [orb, setOrb] = usePanelState('transit.orb', 3);
  const [unit, setUnit] = usePanelState<StepUnit>('transit.unit', 'day');
  const [playing, setPlaying] = useState<0 | 1 | -1>(0);
  const [live, setLive] = usePanelState('transit.live', false);
  const momentRef = useRef(moment);
  momentRef.current = moment;
  const busy = useRef(false);

  const aspects = useMemo(
    () => transitToNatalAspects(transits, natalBodies, orb),
    [transits, natalBodies, orb],
  );

  async function show(value: string) {
    // datetime-local is wall time in the viewer's own timezone.
    const at = new Date(value);
    if (!Number.isFinite(at.getTime())) { setStatus('error'); return; }
    if (busy.current) return;
    busy.current = true;
    setStatus('loading');
    try {
      const reply = await apiFetch(skyUrl(at.toISOString()), {
        method: 'GET', cache: 'no-store',
      });
      if (!reply.ok) throw new Error('sky_unavailable');
      const body = await reply.json();
      const bodies = transitBodies(body?.positions);
      if (bodies.length === 0) throw new Error('sky_empty');
      setShownAt(body.at);
      onTransits(bodies, body.at);
      setStatus('idle');
    } catch {
      setStatus('error');
      setPlaying(0);
      setLive(false);
    } finally {
      busy.current = false;
    }
  }

  function step(n: number) {
    const next = shiftMoment(momentRef.current, unit, n);
    setMoment(next);
    void show(next);
  }

  // Animation: one step every 1.2 s while playing (forwards or backwards).
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => step(playing), 1200);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, unit]);

  // Astro clock: follow the present, refreshed every minute.
  useEffect(() => {
    if (!live) return;
    const tick = () => { const now = localNowInputValue(); setMoment(now); void show(now); };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  // A "Transits" link: show the present sky, unless transits are already shown.
  useEffect(() => {
    if (!showNowRequest || transits.length > 0) return;
    const now = localNowInputValue();
    setMoment(now);
    void show(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNowRequest]);

  return (
    <div id="pro-transits" className={styles.panel} aria-labelledby="pro-transits-title">
      <div className={styles.controls}>
        <h3 id="pro-transits-title">Transits</h3>
        <label>
          Moment (your local time)
          <input type="datetime-local" value={moment} min="1800-01-01T00:00" max="2200-12-31T23:59"
            onChange={(e) => setMoment(e.target.value)} />
        </label>
        <button onClick={() => void show(moment)} disabled={status === 'loading'}>
          {status === 'loading' ? 'Calculating…' : 'Show transits'}
        </button>
        <button onClick={() => { const now = localNowInputValue(); setMoment(now); void show(now); }}
          disabled={status === 'loading'}>Now</button>
        {transits.length > 0 && (
          <button onClick={() => { setPlaying(0); setLive(false); setShownAt(null); onTransits([], null); }}>Hide</button>
        )}
      </div>
      <div className={styles.controls} style={{ marginTop: 10 }} aria-label="Animate transits">
        <label>
          Step
          <select value={unit} onChange={(e) => setUnit(e.target.value as StepUnit)}>
            <option value="hour">1 hour</option>
            <option value="day">1 day</option>
            <option value="week">1 week</option>
            <option value="month">1 month</option>
            <option value="year">1 year</option>
          </select>
        </label>
        <button onClick={() => { setLive(false); step(-1); }} aria-label="Step backwards">◀</button>
        <button onClick={() => { setLive(false); step(1); }} aria-label="Step forwards">▶</button>
        <button aria-pressed={playing === -1} onClick={() => { setLive(false); setPlaying(playing === -1 ? 0 : -1); }}>◀◀ Play back</button>
        <button aria-pressed={playing === 1} onClick={() => { setLive(false); setPlaying(playing === 1 ? 0 : 1); }}>Play ▶▶</button>
        {playing !== 0 && <button onClick={() => setPlaying(0)}>Stop</button>}
        <button aria-pressed={live} onClick={() => { setPlaying(0); setLive(!live); }}>
          {live ? 'Live clock on' : 'Live clock'}
        </button>
      </div>
      {status === 'error' && <p role="alert" className={styles.alert}>The sky for that moment could not be calculated. Choose a date between 1800 and 2200.</p>}
      {transits.length > 0 && shownAt && (
        <>
          <p className={styles.note}>
            Outer ring: the sky on {new Date(shownAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.
            Geocentric positions; the Moon moves about 13° a day.
          </p>
          <div className={styles.listHead}>
            <strong>Transit aspects to this chart</strong>
            <label>
              Orb
              <select value={orb} onChange={(e) => setOrb(Number(e.target.value))}>
                {[1, 2, 3, 5, 8].map((value) => <option key={value} value={value}>{value}°</option>)}
              </select>
            </label>
          </div>
          {aspects.length === 0 ? (
            <p className={styles.note}>No major aspects within {orb}°.</p>
          ) : (
            <ul className={styles.list}>
              {aspects.map((a) => (
                <li key={`${a.transit}-${a.natal}`}>
                  <span>Transit {a.transit}</span>
                  <span className={styles.type}>{a.type}</span>
                  <span>natal {a.natal}</span>
                  <span className={styles.orb}>{a.orb.toFixed(2)}°</span>
                  <small className={styles.tradition}>{aspectReading('transiting ' + a.transit, 'natal ' + a.natal, a.type)}</small>
                  {onAskAspect && (
                    <button type="button" className={styles.ask}
                      aria-label={`Ask MAIA about transiting ${a.transit} ${a.type} natal ${a.natal}`}
                      onClick={() => onAskAspect({ transit: a.transit, natal: a.natal, type: a.type })}>
                      Ask MAIA
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {ask && (
            <ProAskMaiaPanel subjectLabel="these transits" readsWhose={ask.readsWhose}
              request={{ section: 'transits', subject: ask.subject, houseSystem: ask.houseSystem, at: shownAt ?? undefined }} />
          )}
        </>
      )}
    </div>
  );
}
