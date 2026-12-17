/**
 * Background Soul Portrait generation jobs — in memory, one process.
 *
 * Why: a portrait with a Year Ahead is two long model calls and can run past
 * five minutes. Node's HTTP server closes any request still open at five
 * minutes (http.Server requestTimeout default, Node 18+), so the browser got
 * no answer and showed a generic failure while the server could still finish
 * and save the draft. A job lets the request return at once; the page asks for
 * the outcome until it is ready.
 *
 * Holds only the outcome the route would have returned (a preview URL or an
 * error message) and the owning member's id. No birth data, no transit text,
 * no portrait prose. A job is visible only to the member who started it.
 * Jobs are lost on restart; the draft itself, if saved, stays in Postgres.
 */
import { randomUUID } from 'crypto';

export type GenerateOutcome = { status: number; body: Record<string, unknown> };

type Job = {
  ownerMemberId: string;
  createdAt: number;
  outcome: GenerateOutcome | null;
};

/** How long a finished or abandoned job is kept for the page to read. */
export const JOB_TTL_MS = 60 * 60 * 1000;

const g = globalThis as typeof globalThis & { __soulPortraitJobs?: Map<string, Job> };
const jobs: Map<string, Job> = g.__soulPortraitJobs ?? (g.__soulPortraitJobs = new Map());

function prune(now = Date.now()) {
  for (const [id, job] of jobs) if (now - job.createdAt > JOB_TTL_MS) jobs.delete(id);
}

/**
 * Starts `work` without waiting for it and returns the job id. `work` must
 * resolve to the outcome the synchronous route would have sent; a rejection is
 * recorded as a generic failure.
 */
export function startGenerateJob(ownerMemberId: string, work: () => Promise<GenerateOutcome>): string {
  prune();
  const id = randomUUID();
  const job: Job = { ownerMemberId, createdAt: Date.now(), outcome: null };
  jobs.set(id, job);
  void work()
    .then((outcome) => { job.outcome = outcome; })
    .catch((err) => {
      console.error('[soul-portrait/generate] background job error', err);
      job.outcome = { status: 500, body: { error: 'Generation failed' } };
    });
  return id;
}

export type JobView =
  | { state: 'pending' }
  | { state: 'done'; outcome: GenerateOutcome }
  | { state: 'unknown' };

/** A job another member started reads exactly like one that does not exist. */
export function readGenerateJob(id: string, memberId: string): JobView {
  prune();
  const job = jobs.get(id);
  if (!job || job.ownerMemberId !== memberId) return { state: 'unknown' };
  return job.outcome ? { state: 'done', outcome: job.outcome } : { state: 'pending' };
}

/** Test seam. */
export function _resetGenerateJobs() {
  jobs.clear();
}
