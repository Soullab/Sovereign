'use client';

/**
 * Spiralogic house wheel inside Pro — the same instrument the Free chart page
 * shows, fed from the chart already open in Pro. It is a reading layer over
 * the calculated placements: house meanings and element families come from the
 * Spiralogic map, not from the calculator, and nothing is sent anywhere.
 * Bodies are the ones the calculator plots (withheld bodies stay withheld).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePanelState } from './panelMemory';
import type { BirthChart } from '@/lib/astrology/proEphemerisCalculator';
import { wheelPlanets, wheelAspects } from '@/lib/astrology/proHouseWheel';
import styles from './pro-transit-panel.module.css';

// The wheel is large and animated; load it only when this panel is on screen.
const SacredHouseWheel = dynamic(
  () => import('@/components/astrology/SacredHouseWheel').then((m) => m.SacredHouseWheel),
  { ssr: false, loading: () => <p className={styles.note}>Loading the house wheel…</p> },
);

/** The width the wheel with its house card needs to show whole. */
const WHEEL_DESIGN_WIDTH = 900;

export default function ProHouseWheel({ chart, selectedHouse = null, onSelectHouse, fixedLayout, maiaHouses = [] }: {
  /** The main wheel's Elemental view: this order is used and the panel's own order buttons are not shown. */
  fixedLayout?: 'traditional' | 'spiralogic';
  chart: BirthChart;
  /** The house the astrologer has in hand, and the way to select one (talks with MAIA about it). */
  selectedHouse?: number | null;
  onSelectHouse?: (house: number) => void;
  /** The houses MAIA is showing, drawn in her colour. */
  maiaHouses?: readonly number[];
}) {
  const [ownLayout, setLayout] = usePanelState<'traditional' | 'spiralogic'>('housewheel.layout', 'traditional');
  const titleId = `pro-housewheel-title-${useId()}`;
  const layout = fixedLayout ?? ownLayout;
  const planets = useMemo(() => wheelPlanets(chart), [chart]);
  const aspects = useMemo(() => wheelAspects(chart), [chart]);
  // The wheel and its house card were laid out for a full page. In a narrower
  // panel they are drawn at that width and scaled down to fit, whole.
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => setScale(Math.min(1, el.clientWidth / WHEEL_DESIGN_WIDTH));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.panel} aria-labelledby={titleId}>
      {fixedLayout ? <h3 id={titleId} hidden>Spiralogic house wheel</h3> : (
        <div className={styles.controls}>
          <h3 id={titleId}>Spiralogic house wheel</h3>
          <button aria-pressed={layout === 'traditional'} onClick={() => setLayout('traditional')}>Traditional order</button>
          <button aria-pressed={layout === 'spiralogic'} onClick={() => setLayout('spiralogic')}>Spiralogic order</button>
        </div>
      )}
      <div ref={frame} style={{ width: '100%', overflow: 'hidden' }}>
        <div style={{ width: WHEEL_DESIGN_WIDTH, zoom: scale }}>
          <SacredHouseWheel planets={planets} aspects={aspects} isDayMode={false} layoutMode={layout} showAspects
            onHouseSelect={onSelectHouse} selectedHouse={selectedHouse} maiaHouses={maiaHouses} fitToWidth />
        </div>
      </div>
      <p className={styles.note}>
        Placements and aspects are the calculated ones above. House meanings and element families are the Spiralogic map, a way of reading the chart, not a calculation.
      </p>
    </div>
  );
}
