'use client';

/**
 * The main wheel with its Traditional | Elemental switch (Astrology Studio
 * engagement review F6, founder-approved 2026-12-01). Elemental is the existing
 * Spiralogic house wheel for the same open chart; no second chart is calculated.
 * Switching changes only what is drawn here: the in-hand selection and the MAIA
 * conversation live in the dock, which this component does not touch. The choice
 * is remembered with the open chart (usePanelState).
 */
import type { ComponentProps } from 'react';
import type { BirthChart } from '@/lib/astrology/proEphemerisCalculator';
import type { ProShowItem } from '@/lib/astrology/proAskFocus';
import { CelestialChartWheel } from './CelestialChartWheel';
import ProHouseWheel from './ProHouseWheel';
import { usePanelState } from './panelMemory';
import { hasUndrawableHighlights, singleHighlightedHouse } from './studioActions';
import cockpit from './pro-cockpit.module.css';

export type MainWheelLayout = 'traditional' | 'elemental';

export default function ProMainWheel({ chart, wheel, selectedHouse, highlights, onSelectHouse }: {
  chart: BirthChart;
  /** Everything the Traditional wheel is given, unchanged. */
  wheel: ComponentProps<typeof CelestialChartWheel>;
  /** The house in hand, if any. */
  selectedHouse: number | null;
  /** What MAIA is showing on the wheel. The Elemental wheel can mark a single house only. */
  highlights: readonly ProShowItem[];
  onSelectHouse: (house: number) => void;
}) {
  const [layout, setLayout] = usePanelState<MainWheelLayout>('mainwheel.layout', 'traditional');
  const markedHouse = selectedHouse ?? singleHighlightedHouse(highlights);
  return (
    <>
      <div className={cockpit.wheelSwitch}>
        <div className={cockpit.segment} role="group" aria-label="Wheel order">
          <button type="button" aria-pressed={layout === 'traditional'} onClick={() => setLayout('traditional')}>Traditional</button>
          <button type="button" aria-pressed={layout === 'elemental'} onClick={() => setLayout('elemental')}
            title="The same chart in Spiralogic order, by element">Elemental</button>
        </div>
      </div>
      {layout === 'elemental' ? (
        <>
          <ProHouseWheel chart={chart} fixedLayout="spiralogic" selectedHouse={markedHouse} onSelectHouse={onSelectHouse} />
          {hasUndrawableHighlights(highlights) && (
            <p className={cockpit.wheelNote} role="note">
              MAIA is showing more than one house, a point or an aspect. Those are drawn on the Traditional wheel.
            </p>
          )}
        </>
      ) : <CelestialChartWheel {...wheel} />}
    </>
  );
}
