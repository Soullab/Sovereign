// lib/ai/turnContext.ts
//
// LC-5 overload protection (#1913), pieces D1 and D3.
//
// A MAIA turn runs inside an AsyncLocalStorage context that carries one
// AbortSignal. The route aborts it when its timeout fires or the client goes
// away. Provider clients read the signal from here, so the many generateText
// call sites inside maiaService do not each need a new parameter.
//
// Each behaviour has its own flag and is OFF by default. With both flags off,
// running inside the context changes nothing.
//
//   MAIA_ABORT_PROPAGATION=true   D1: cancel provider calls when the turn is released
//   MAIA_FALLBACK_ADMISSION=true  D3: Claude-to-local fallback only if a local slot is free
//
// Content-free by design: nothing here sees or logs member ids or text.

import { AsyncLocalStorage } from 'node:async_hooks';

export const ABORT_PROPAGATION_ENABLED = () => process.env.MAIA_ABORT_PROPAGATION === 'true';
export const FALLBACK_ADMISSION_ENABLED = () => process.env.MAIA_FALLBACK_ADMISSION === 'true';

const envInt = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
};

/** Per-request Claude timeout when D1 is on: kept below the route's 25 s budget. */
export const claudeTurnTimeoutMs = () =>
  Math.min(24000, Math.max(1000, envInt('MAIA_CLAUDE_TURN_TIMEOUT_MS', 20000)));
/** Claude retries inside a turn when D1 is on (SDK default is 2; LC-5 allows 0 or 1). */
export const claudeTurnMaxRetries = () =>
  Math.min(1, Math.max(0, envInt('MAIA_CLAUDE_TURN_MAX_RETRIES', 1)));
/** Local in-flight ceiling for D3 (LC-3a measured ceiling: 4). */
export const localMaxInFlight = () => Math.max(1, envInt('MAIA_LOCAL_MAX_INFLIGHT', 4));

interface TurnContext {
  signal: AbortSignal;
}

const storage = new AsyncLocalStorage<TurnContext>();

export function runInTurnContext<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  return storage.run({ signal }, fn);
}

/** True when the caller is inside a MAIA turn (route-scoped). */
export function inTurnContext(): boolean {
  return storage.getStore() !== undefined;
}

/** The turn's signal, only when D1 is on. Undefined means: behave as before. */
export function turnSignal(): AbortSignal | undefined {
  if (!ABORT_PROPAGATION_ENABLED()) return undefined;
  return storage.getStore()?.signal;
}

export class TurnAbortedError extends Error {
  readonly code = 'MAIA_TURN_ABORTED';
  readonly noFallback = true;
  constructor() {
    super('MAIA_TURN_ABORTED');
    this.name = 'TurnAbortedError';
  }
}

export class CapacityBusyError extends Error {
  readonly code = 'MAIA_CAPACITY_BUSY';
  readonly noFallback = true;
  constructor() {
    super('MAIA_CAPACITY_BUSY');
    this.name = 'CapacityBusyError';
  }
}

/** Throw before starting any new provider work for a turn already released. */
export function throwIfTurnAborted(): void {
  const s = turnSignal();
  if (s?.aborted) {
    // Not counted here: one abort can pass several checks. Counted once in modelService.
    throw new TurnAbortedError();
  }
}

/** Was this error caused by the turn being released (D1)? */
export function isTurnAbort(err: unknown): boolean {
  const s = turnSignal();
  if (s?.aborted) return true;
  const e = err as { code?: string; name?: string } | null;
  return e?.code === 'MAIA_TURN_ABORTED';
}

// ── Local in-flight count (D3) ──────────────────────────────────────────────
// Counted for every local generation, whatever the flags, so the number is
// always truthful. Only D3 acts on it. One app instance today, so in-process.

let localInFlight = 0;

export function enterLocal(): () => void {
  localInFlight += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    localInFlight -= 1;
  };
}

export function localSlotFree(): boolean {
  return localInFlight < localMaxInFlight();
}

// ── Counters (content-free; basis for D7) ───────────────────────────────────

export const counters = {
  aborted: 0,
  fallbackRefusedBusy: 0,
};

export function turnCounters() {
  return { ...counters, localInFlight, localMaxInFlight: localMaxInFlight() };
}

/** Test-only reset. */
export function __resetTurnStateForTests(): void {
  localInFlight = 0;
  counters.aborted = 0;
  counters.fallbackRefusedBusy = 0;
}
