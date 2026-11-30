/**
 * MKT-CC-03 — the twelve-month view: four phases and the four Studio launch waves,
 * drawn on one December 2026 – November 2027 grid. Planning windows only.
 */
import type { StrategicRoadmap } from '@/lib/marketing/strategicRoadmap2027';

const MONTHS = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
const PHASE_BG = ['bg-amber-400/15', 'bg-sky-400/10', 'bg-emerald-400/10', 'bg-indigo-300/10'];
const WAVE_BG = ['bg-amber-400/80', 'bg-amber-300/65', 'bg-sky-300/60', 'bg-emerald-300/55'];

/** "Jan – Feb" → [1, 2] as indexes into MONTHS. */
export function waveSpan(when: string): [number, number] | null {
  const parts = when.split(/[–-]/).map((s) => MONTHS.indexOf(s.trim().slice(0, 3)));
  if (parts.length !== 2 || parts.some((i) => i < 0) || parts[1] < parts[0]) return null;
  return [parts[0], parts[1]];
}

export function RoadmapYearTimeline({ roadmap }: { roadmap: StrategicRoadmap }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-maia-navy-700/70 bg-maia-navy-850/70" role="region" aria-label="Twelve-month timeline" tabIndex={0}>
      <div className="grid min-w-[680px] text-xs" style={{ gridTemplateColumns: '150px repeat(12, minmax(0, 1fr))' }}>
        <div className="border-b border-maia-navy-700/70 bg-maia-navy-800/60" />
        {MONTHS.map((m) => (
          <div key={m} className="border-b border-maia-navy-700/70 bg-maia-navy-800/60 py-2 text-center font-mono text-[11px] text-white/45">{m}</div>
        ))}

        <div className="flex items-center border-b border-maia-navy-700/70 px-3 text-[11px] font-medium text-white/50">Phase</div>
        {roadmap.phases.map((p, i) => (
          <div key={p.id} className={`col-span-3 border-b border-r-2 border-maia-navy-700/70 border-r-maia-navy-900 p-2.5 ${PHASE_BG[i]}`}>
            <div className="font-medium text-white/90">{p.id} · {p.name}</div>
            <div className="text-[11px] text-white/50">{p.objective}</div>
          </div>
        ))}

        <div className="flex items-center px-3 text-[11px] font-medium text-white/50" style={{ gridRow: `3 / span ${roadmap.waves.length}` }}>
          Studio launch waves
        </div>
        {roadmap.waves.map((w, i) => {
          const span = waveSpan(w.when);
          if (!span) return null;
          return (
            <div
              key={w.n}
              className={`my-1.5 mx-0.5 rounded-md px-2 py-1.5 text-[11px] font-semibold leading-tight text-maia-navy-950 ${WAVE_BG[i] ?? WAVE_BG[0]}`}
              style={{ gridRow: 3 + i, gridColumn: `${span[0] + 2} / span ${span[1] - span[0] + 1}` }}
              title={w.aim}
            >
              Wave {w.n} · {w.studios.join(', ')}
            </div>
          );
        })}
      </div>
    </div>
  );
}
