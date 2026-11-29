/**
 * Browser side of Soul Portrait draft generation: starts a background job on
 * /api/soul-portrait/generate and asks for its outcome until it is ready, so a
 * long Year Ahead never depends on one request staying open
 * (lib/soulPortrait/generateJobs.ts says why).
 */

export type DraftResult =
  | { kind: 'done'; previewUrl: string }
  | { kind: 'unauthorized' }
  | { kind: 'error'; message: string };

const POLL_MS = 4000;
/** Longest the page keeps asking before it says so. */
const GIVE_UP_MS = 20 * 60 * 1000;
/** Consecutive failed status reads tolerated (a dropped connection, a sleeping laptop). */
const MAX_POLL_FAILURES = 5;

export const LOST_MESSAGE =
  'We lost track of this draft while it was being written. It may still have been saved — check the portraits for this chart before writing it again.';
export const START_FAILED_MESSAGE = 'The draft could not be started. Please try again.';

type Deps = { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; now: () => number };
const defaultDeps: Deps = {
  fetch: (input, init) => fetch(input, init),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
};

function outcomeOf(status: number, data: any): DraftResult {
  if (status === 401) return { kind: 'unauthorized' };
  if (status >= 200 && status < 300 && typeof data?.previewUrl === 'string') {
    return { kind: 'done', previewUrl: data.previewUrl };
  }
  return { kind: 'error', message: typeof data?.error === 'string' && data.error ? data.error : 'Generation failed — please try again.' };
}

export async function requestPortraitDraft(payload: Record<string, unknown>, deps: Deps = defaultDeps): Promise<DraftResult> {
  let res: Response;
  try {
    res = await deps.fetch('/api/soul-portrait/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ...payload, background: true }),
    });
  } catch {
    return { kind: 'error', message: START_FAILED_MESSAGE };
  }
  const started = await res.json().catch(() => null);
  if (res.status !== 202 || typeof started?.statusUrl !== 'string') {
    // A refusal (sign-in, access, bad input) answers directly, before any job.
    return started ? outcomeOf(res.status, started) : res.status === 401 ? { kind: 'unauthorized' } : { kind: 'error', message: START_FAILED_MESSAGE };
  }

  const statusUrl: string = started.statusUrl;
  const deadline = deps.now() + GIVE_UP_MS;
  let failures = 0;
  while (deps.now() < deadline) {
    await deps.sleep(POLL_MS);
    let poll: Response;
    let data: any;
    try {
      poll = await deps.fetch(statusUrl, { credentials: 'include', cache: 'no-store' });
      data = await poll.json();
    } catch {
      if (++failures >= MAX_POLL_FAILURES) return { kind: 'error', message: LOST_MESSAGE };
      continue;
    }
    failures = 0;
    if (poll.status === 401) return { kind: 'unauthorized' };
    if (poll.status === 404 || data?.state === 'unknown') return { kind: 'error', message: LOST_MESSAGE };
    if (data?.state === 'done') return outcomeOf(Number(data.status), data);
    // pending: keep asking
  }
  return { kind: 'error', message: LOST_MESSAGE };
}
