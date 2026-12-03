'use client';

/**
 * ASTRO-PRO-GRID-01 — aspect grid and declinations for the open chart.
 * Shows only aspects the calculator reported and declinations the server
 * calculated; nothing is inferred or interpreted here.
 */
import { useMemo } from 'react';
import { usePanelState } from './panelMemory';
import type { BirthChart } from '@/lib/astrology/proEphemerisCalculator';
import { chartBodies, ASPECT_COLOR, ANGLE_DEFINITIONS } from '@/lib/astrology/proChartGeometry';
import { declinationPairs, type Declination } from '@/lib/astrology/proDeclinations';
import type { ProShowItem } from '@/lib/astrology/proAskFocus';
import { aspectHighlighted, buildHighlightModel, pairMatches, type InHand } from './inHand';
import styles from './pro-aspect-grid.module.css';

const ASPECT_GLYPH: Record<string, string> = {
  conjunction: '☌', opposition: '☍', trine: '△', square: '□', sextile: '⚹', quincunx: '⚻',
  semisextile: '⚺', semisquare: '∠', sesquiquadrate: '⚼', quintile: 'Q', biquintile: 'bQ',
};

function formatDeclination(value: number): string {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const min = Math.round((abs - deg) * 60);
  return `${deg}°${String(min === 60 ? 59 : min).padStart(2, '0')}′ ${value >= 0 ? 'N' : 'S'}`;
}

export default function ProAspectGrid({
  chart, declinations, onSelectBody, onSelectAspect, onSelectParallel, showDeclinations = true,
  selection = null, highlights = [],
}: {
  /** What the astrologer has in hand, marked in gold as on the wheel (M2). */
  selection?: InHand | null;
  /** What MAIA is showing, marked in her colour as on the wheel (M2). */
  highlights?: readonly ProShowItem[];
  chart: BirthChart;
  /** False where declinations are never available, such as a shared client chart. */
  showDeclinations?: boolean;
  declinations: readonly Declination[] | null;
  onSelectBody: (name: string) => void;
  /** Select an aspect (and take it to MAIA). Absent where there is no conversation, such as a shared chart. */
  onSelectAspect?: (a: string, b: string, type: string) => void;
  onSelectParallel?: (a: string, b: string, type: string) => void;
}) {
  const [tab, setTab] = usePanelState<'grid' | 'declinations'>('aspectgrid.tab', 'grid');
  // Bodies, then the Ascendant and Midheaven as the last two rows.
  const bodies = useMemo(() => [
    ...chartBodies(chart).map((body) => ({ name: body.name as string, glyph: body.glyph, angle: false })),
    ...ANGLE_DEFINITIONS.filter(([key]) => chart[key]).map(([, name, glyph]) => ({ name, glyph, angle: true })),
  ], [chart]);
  const byPair = useMemo(() => {
    const map = new Map<string, BirthChart['aspects'][number]>();
    for (const aspect of chart.aspects || []) {
      if (!Number.isFinite(aspect.orb) || aspect.orb < 0) continue;
      map.set(`${aspect.planet1}|${aspect.planet2}`, aspect);
      map.set(`${aspect.planet2}|${aspect.planet1}`, aspect);
    }
    return map;
  }, [chart]);
  const pairs = useMemo(() => declinations ? declinationPairs(declinations, 1) : [], [declinations]);
  const model = useMemo(() => buildHighlightModel(highlights), [highlights]);
  const mark = (maia: boolean, mine: boolean) => [maia ? styles.maia : '', mine ? styles.inHand : ''].filter(Boolean).join(' ') || undefined;

  return (
    <section className={styles.panel} aria-labelledby="pro-grid-title">
      <div className={styles.head}>
        <h3 id="pro-grid-title">{showDeclinations ? <>Aspect grid &amp; declinations</> : "Aspect grid"}</h3>
        <div role="tablist" className={styles.tabs}>
          <button role="tab" aria-selected={tab === 'grid'} onClick={() => setTab('grid')}>Aspect grid</button>
          {showDeclinations && (
            <button role="tab" aria-selected={tab === 'declinations'} onClick={() => setTab('declinations')}>Declinations</button>
          )}
        </div>
      </div>

      {tab === 'grid' && (
        <div className={styles.scroll}>
          <table className={styles.grid} aria-label="Aspects between every pair of bodies">
            <tbody>
              {bodies.map((row, r) => (
                <tr key={row.name}>
                  {bodies.slice(0, r).map((col) => {
                    const aspect = byPair.get(`${row.name}|${col.name}`);
                    const title = aspect ? `${row.name} ${aspect.type} ${col.name} · orb ${aspect.orb.toFixed(2)}°` : `${row.name} – ${col.name}: no reported aspect`;
                    const glyph = aspect && (
                      <>
                        {ASPECT_GLYPH[aspect.type] || '•'}
                        <small>{aspect.orb.toFixed(0)}°</small>
                      </>
                    );
                    const maia = !!aspect && aspectHighlighted(model, aspect.planet1, aspect.planet2, aspect.type);
                    const mine = !!aspect && selection?.kind === 'aspect' && pairMatches(selection.a, selection.b, aspect.planet1, aspect.planet2);
                    return (
                      <td key={col.name} title={title} className={mark(maia, mine)}
                        data-maia-highlight={maia || undefined} data-selected={mine || undefined}>
                        {aspect && (onSelectAspect ? (
                          <button type="button" className={styles.cell} style={{ color: ASPECT_COLOR[aspect.type] || '#cfd8db' }}
                            aria-label={`${title}${maia ? '. MAIA is showing this' : ''}. Select and talk with MAIA about it`}
                            aria-pressed={mine}
                            onClick={() => onSelectAspect(aspect.planet1, aspect.planet2, aspect.type)}>
                            {glyph}
                          </button>
                        ) : (
                          <span style={{ color: ASPECT_COLOR[aspect.type] || '#cfd8db' }}>{glyph}</span>
                        ))}
                      </td>
                    );
                  })}
                  <th scope="row" className={mark(model.bodies.has(row.name), selection?.kind === 'body' && selection.name === row.name)}>
                    {row.angle
                      ? <span className={styles.angle} title={row.name}>{row.glyph}</span>
                      : <button onClick={() => onSelectBody(row.name)} title={`Select ${row.name}`}>{row.glyph}</button>}
                  </th>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>Hover a cell for the exact orb. Click a glyph to focus that body on the wheel{onSelectAspect ? ', or an aspect to talk with MAIA about it' : ''}.</p>
        </div>
      )}

      {tab === 'declinations' && (
        declinations === null ? (
          <p className={styles.note}>Declinations are not available for this chart.</p>
        ) : (
          <>
            <table className={styles.decl}>
              <thead><tr><th>Body</th><th>Declination</th><th /></tr></thead>
              <tbody>
                {declinations.map((d) => (
                  <tr key={d.body}>
                    <td>{d.body}</td>
                    <td className={styles.num}>{formatDeclination(d.declination)}</td>
                    <td>{d.outOfBounds ? <span className={styles.oob}>Out of bounds</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h4>Parallels within 1°</h4>
            {pairs.length === 0 ? <p className={styles.note}>None.</p> : (
              <ul className={styles.pairs}>
                {pairs.map((p) => (
                  <li key={`${p.a}-${p.b}`} className={mark(false, selection?.kind === 'parallel' && pairMatches(selection.a, selection.b, p.a, p.b))}>
                    {onSelectParallel ? (
                      <button type="button" className={styles.pairButton}
                        aria-label={`${p.a} ${p.type} ${p.b}, orb ${p.orb.toFixed(2)}°. Select and talk with MAIA about it`}
                        onClick={() => onSelectParallel(p.a, p.b, p.type)}>
                        {p.a} {p.type} {p.b} <span className={styles.num}>{p.orb.toFixed(2)}°</span>
                      </button>
                    ) : <>{p.a} {p.type} {p.b} <span className={styles.num}>{p.orb.toFixed(2)}°</span></>}
                  </li>
                ))}
              </ul>
            )}
            <p className={styles.note}>Geocentric, true equator of date. Out of bounds means beyond the Sun’s greatest declination that year.</p>
          </>
        )
      )}
    </section>
  );
}
