/**
 * Resource gate for the Creative Collections worker (#2417; thresholds accepted in #1913,
 * 6 December 2026).
 *
 * The worker claims a job only when the Mac Studio has room. Every threshold is passed in by
 * the caller (the worker's private config file). Nothing here carries a default number: a
 * caller with no thresholds cannot open the gate, and a volume with no floor refuses too.
 *
 * Fail closed: safeGate turns any reading that cannot be taken into a refusal, never an error
 * that might be mistaken for permission.
 *
 * evaluateGate is pure. sampleMacResources reads macOS (sysctl, vm_stat, statfs, ps); it only reads.
 */
import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import { promisify } from 'util';

const run = promisify(execFile);

export interface GateThresholds {
  /** macOS kern.memorystatus_vm_pressure_level: 1 normal, 2 warning, 4 critical. Claim at or below. */
  maxPressureLevel: number;
  /** Swap-outs allowed during the sample window. */
  maxSwapOuts: number;
  /** Free-space floor per labelled volume, in bytes. */
  minFreeBytes: Record<string, number>;
  /** Memory available (free + inactive + speculative) required before claiming. */
  minAvailableMemoryBytes?: number;
  /** One-minute load average ceiling (for FFmpeg-heavy steps). */
  maxLoad?: number;
  /** Process command-line patterns (regular expressions) the worker stands aside for. */
  standAside?: string[];
}

export interface GateSample {
  pressureLevel: number;
  swapOuts: number;
  freeBytes: Record<string, number>;
  availableMemoryBytes?: number;
  load1?: number;
  /** Stand-aside patterns that matched a running process. */
  blocking?: string[];
}

export interface GateResult {
  ok: boolean;
  reasons: string[];
}

export function evaluateGate(sample: GateSample, thresholds: GateThresholds | null | undefined): GateResult {
  const reasons: string[] = [];
  if (!thresholds) return { ok: false, reasons: ['no thresholds ruled (#1913)'] };
  const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  if (!num(thresholds.maxPressureLevel) || !num(thresholds.maxSwapOuts)) {
    return { ok: false, reasons: ['thresholds incomplete (#1913)'] };
  }
  if (!num(sample.pressureLevel) || sample.pressureLevel > thresholds.maxPressureLevel) {
    reasons.push(`memory pressure level ${sample.pressureLevel} above ${thresholds.maxPressureLevel}`);
  }
  if (!num(sample.swapOuts) || sample.swapOuts > thresholds.maxSwapOuts) {
    reasons.push(`${sample.swapOuts} swap-outs in the sample, above ${thresholds.maxSwapOuts}`);
  }
  for (const [label, free] of Object.entries(sample.freeBytes)) {
    const floor = thresholds.minFreeBytes[label];
    if (!num(floor)) reasons.push(`no free-space floor ruled for ${label}`);
    else if (!num(free) || free < floor) reasons.push(`${label} has ${free} bytes free, below ${floor}`);
  }
  if (Object.keys(sample.freeBytes).length === 0) reasons.push('no volumes sampled');
  if (thresholds.minAvailableMemoryBytes !== undefined) {
    const a = sample.availableMemoryBytes;
    if (!num(a) || (a as number) < thresholds.minAvailableMemoryBytes) {
      reasons.push(`${a} bytes of memory available, below ${thresholds.minAvailableMemoryBytes}`);
    }
  }
  if (thresholds.maxLoad !== undefined && (!num(sample.load1) || (sample.load1 as number) > thresholds.maxLoad)) {
    reasons.push(`load ${sample.load1} above ${thresholds.maxLoad}`);
  }
  if (thresholds.standAside?.length && sample.blocking === undefined) reasons.push('running processes not checked');
  for (const b of sample.blocking ?? []) reasons.push(`standing aside for ${b}`);
  return { ok: reasons.length === 0, reasons };
}

/** Any failure to take a reading closes the gate, with the reason. */
export async function safeGate(take: () => Promise<GateResult>): Promise<GateResult> {
  try {
    const r = await take();
    if (!r || typeof r.ok !== 'boolean') return { ok: false, reasons: ['gate returned no verdict'] };
    return r;
  } catch (e) {
    return { ok: false, reasons: [`reading failed: ${(e as Error).message}`] };
  }
}

async function vmStat(): Promise<{ swapOuts: number; availablePages: number; pageSize: number }> {
  const { stdout } = await run('vm_stat');
  const pageSize = Number(/page size of (\d+) bytes/.exec(stdout)?.[1]);
  const field = (k: string) => {
    const m = new RegExp(`${k}:\\s+(\\d+)`).exec(stdout);
    if (!m) throw new Error(`vm_stat: no "${k}" line`);
    return Number(m[1]);
  };
  if (!pageSize) throw new Error('vm_stat: no page size');
  return {
    swapOuts: field('Swapouts'),
    availablePages: field('Pages free') + field('Pages inactive') + field('Pages speculative'),
    pageSize,
  };
}

/** Read-only macOS sample. volumes: label → a path on that volume. */
export async function sampleMacResources(
  volumes: Record<string, string>,
  sampleSeconds: number,
  standAside: string[] = [],
): Promise<GateSample> {
  const { stdout } = await run('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']);
  const pressureLevel = Number(stdout.trim());
  const before = await vmStat();
  await new Promise((r) => setTimeout(r, sampleSeconds * 1000));
  const after = await vmStat();
  const freeBytes: Record<string, number> = {};
  for (const [label, p] of Object.entries(volumes)) {
    const s = await fs.statfs(p);
    freeBytes[label] = Number(s.bavail) * Number(s.bsize);
  }
  const { stdout: la } = await run('sysctl', ['-n', 'vm.loadavg']);
  const load1 = Number(la.replace(/[{}]/g, '').trim().split(/\s+/)[0]);
  let blocking: string[] = [];
  if (standAside.length) {
    const { stdout: ps } = await run('ps', ['-axo', 'command='], { maxBuffer: 16 * 1024 * 1024 });
    const lines = ps.split('\n');
    blocking = standAside.filter((p) => {
      const re = new RegExp(p);
      return lines.some((l) => re.test(l) && !l.includes('creative-worker'));
    });
  }
  return {
    pressureLevel,
    swapOuts: after.swapOuts - before.swapOuts,
    freeBytes,
    availableMemoryBytes: after.availablePages * after.pageSize,
    load1,
    blocking,
  };
}
