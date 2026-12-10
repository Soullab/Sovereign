// Storage conditions proof.
//
// The founder's question this answers: when the disk is tight, does the screen
// say what to do about it — and when the instruments did not run, does it
// refuse to say anything at all?
//
// The load-bearing guard is the LAST describe(). This module must never
// delete, never schedule, and never present an unobserved machine as healthy.
// The first two are properties of what it emits (proposals, not actions); the
// third is the failure that makes an alert worthless, because an alert trusted
// to be silent when things are fine must not also be silent when it is blind.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = require(path.join(HERE, '..', 'src', 'storage.js'));

const GIB = 1024 ** 3;

// Shaped exactly as jarvis:status emits. Values are the Mac Studio as measured
// on 2026-12-09, so the fixtures stay honest about what this was built for.
const TIGHT = {
  storage: {
    free_bytes: 7.2 * GIB,
    swap_used_bytes: 20.25 * GIB,
    uptime_hours: 50,
    memory_free_fraction: 0.63,
    spotlight_indexing: false,
    reclaimable_bytes: 6.4 * GIB,
    reclaimable_trees: 12,
    volumes: [{ name: 'T7 Shield', free_bytes: 195 * GIB }],
  },
};

const HEALTHY = {
  storage: {
    free_bytes: 60 * GIB,
    swap_used_bytes: 1 * GIB,
    uptime_hours: 3,
    memory_free_fraction: 0.8,
    spotlight_indexing: false,
    reclaimable_bytes: 0,
    volumes: [],
  },
};

describe('a tight machine says what to do', () => {
  const v = S.derive(TIGHT);

  test('reports urgently', () => {
    assert.equal(v.observed, true);
    assert.equal(v.severity, 'urgent');
  });

  test('names the restart, because swap is the answer most of the time', () => {
    const swap = v.conditions.find((c) => c.id === 'swap');
    assert.ok(swap, 'swap condition present');
    assert.match(swap.headline, /restart/i);
    // Stale swap — memory is 63% free, so those pages are merely held.
    assert.match(swap.detail, /nothing is using/);
    assert.match(swap.detail, /2 days/);
  });

  test('states what acting would actually return', () => {
    // 20.25 swap + 6.4 reclaim. The number that decides whether the
    // interruption is worth it.
    assert.equal(v.recoverable, '27 GB');
  });

  test('promises the reclaim is custody-safe', () => {
    const r = v.conditions.find((c) => c.id === 'reclaim');
    assert.match(r.detail, /uncommitted|unpushed/);
  });

  test('shows where the headroom is', () => {
    assert.ok(v.facts.some((f) => f.label === 'T7 Shield' && /195 GB/.test(f.value)));
  });
});

describe('a healthy machine stays quiet', () => {
  const v = S.derive(HEALTHY);
  test('no conditions, nothing to say', () => {
    assert.equal(v.severity, 'ok');
    assert.equal(v.conditions.length, 0);
    assert.equal(v.summary, 'Storage is fine.');
  });
});

describe('thresholds are absolute, not percentages', () => {
  // On a 460 GB volume, 93% full is 31 GiB free and perfectly workable. A
  // percentage alert fires there and teaches people to ignore alerts. This is
  // why storage-health-monitor.sh shouting "CRITICAL: 93%" at 31 GiB free was
  // noise rather than signal.
  test('31 GiB free on a nearly-full volume is not an alert', () => {
    const v = S.derive({ storage: { free_bytes: 31 * GIB, swap_used_bytes: 1 * GIB } });
    assert.equal(v.conditions.filter((c) => c.id === 'free').length, 0);
  });
});

describe('spotlight is reported as a cause, not a fault', () => {
  test('named only while it is both indexing and the disk is tight', () => {
    const tight = S.derive({ storage: { free_bytes: 9 * GIB, swap_used_bytes: 1 * GIB, spotlight_indexing: true } });
    assert.ok(tight.conditions.some((c) => c.id === 'spotlight'));

    const roomy = S.derive({ storage: { free_bytes: 90 * GIB, swap_used_bytes: 1 * GIB, spotlight_indexing: true } });
    assert.equal(roomy.conditions.filter((c) => c.id === 'spotlight').length, 0);
  });
});

// ── the guard ────────────────────────────────────────────────────────────────
describe('GUARD: proposes, never acts; and never calls blindness health', () => {
  test('an unobserved machine is NOT reported as fine', () => {
    for (const blind of [
      {},
      { storage: null },
      { storage: { error: 'probe failed' } },
      { storage: { uptime_hours: 1, memory_free_fraction: 0.9, volumes: [] } },
    ]) {
      const v = S.derive(blind);
      assert.equal(v.observed, false, JSON.stringify(blind));
      assert.notEqual(v.summary, 'Storage is fine.');
      assert.match(v.summary, /not observed/i);
      assert.ok(v.why, 'an unobserved view must say why it did not look');
    }
  });

  test('every condition offers a proposal or nothing — never an executed act', () => {
    for (const c of S.derive(TIGHT).conditions) {
      assert.ok(c.proposes === null || typeof c.proposes === 'string');
      // No shape here can carry execution: no handler, no command object, no
      // "run" verb. A proposal is text the founder sends, per the console's
      // own rule that nothing is decided by clicking.
      for (const forbidden of ['run', 'exec', 'execute', 'apply', 'handler', 'onClick']) {
        assert.equal(forbidden in c, false, `condition must not carry ${forbidden}`);
      }
    }
  });

  test('the module exposes no way to delete anything', () => {
    for (const key of Object.keys(S)) {
      assert.equal(/delete|remove|prune|reclaimNow|apply/i.test(key), false,
        `storage.js must export no destructive verb, found ${key}`);
    }
  });
});
