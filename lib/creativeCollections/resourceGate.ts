/**
 * Resource gate for the Creative Collections worker (#2417 slice 2B; thresholds belong to #1913).
 *
 * The worker claims a job only when the Mac Studio has room. Every threshold is passed in by
 * the caller. Nothing here carries a default number: until #1913 rules the preparation
 * thresholds, a caller that has none cannot open the gate. A volume the caller asks about with
 * no threshold for it refuses too.
 *
 * evaluateGate is pure. sampleMacResources reads macOS (sysctl, vm_stat, statfs); it only reads.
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
}

export interface GateSample {
  pressureLevel: number;
  swapOuts: number;
  freeBytes: Record<string, number>;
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
  return { ok: reasons.length === 0, reasons };
}

async function swapOutsTotal(): Promise<number> {
  const { stdout } = await run('vm_stat');
  const m = /Swapouts:\s+(\d+)/.exec(stdout);
  if (!m) throw new Error('vm_stat: no Swapouts line');
  return Number(m[1]);
}

/** Read-only macOS sample. volumes: label → a path on that volume. */
export async function sampleMacResources(
  volumes: Record<string, string>,
  sampleSeconds: number,
): Promise<GateSample> {
  const { stdout } = await run('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']);
  const pressureLevel = Number(stdout.trim());
  const before = await swapOutsTotal();
  await new Promise((r) => setTimeout(r, sampleSeconds * 1000));
  const swapOuts = (await swapOutsTotal()) - before;
  const freeBytes: Record<string, number> = {};
  for (const [label, p] of Object.entries(volumes)) {
    const s = await fs.statfs(p);
    freeBytes[label] = Number(s.bavail) * Number(s.bsize);
  }
  return { pressureLevel, swapOuts, freeBytes };
}
