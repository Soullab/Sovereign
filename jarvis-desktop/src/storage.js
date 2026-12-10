// Storage conditions — what the machine needs from you, in plain words.
//
// PURE DERIVATION. Like legibility.js, this computes nothing about the world:
// every fact is promoted from the `storage` block that `jarvis:status` already
// gathers. Deliberately NOT a new IPC channel — the preload surface is guarded
// at an exact list, and a pure derivation needs no privilege.
//
// WHY THIS EXISTS, measured rather than assumed. Between 2026-10-22 and
// 2026-12-09 the Mac Studio hit single-digit GiB free more than a dozen times.
// Every investigation ran the same four commands by hand and, nine times out of
// ten, reached the same answer: 20+ GB was sitting in swapfiles that only a
// restart returns. The facts were always available; nobody was looking. This
// turns that recurring investigation into a sentence on the morning screen.
//
// WHAT IT WILL NEVER DO
//   - delete anything, or schedule a deletion
//   - report a condition it did not observe (absence is UNOBSERVED, not fine)
//   - decide. Per the console's own convention, a choice goes into the message
//     box for the founder to send. Clicking proposes; it does not execute.
//
// The third is the load-bearing one. docs/ops/JARVIS_RESOURCE_CUSTODIAN_SPEC.md
// §9 orders the build so that scheduled deletion comes LAST, after a baseline
// exists, and §10 declines to authorize it at all. This module is step 4 of
// that order — tiered findings, proposal only — and it stays there.

'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JarvisStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const GIB = 1024 * 1024 * 1024;

  // Thresholds, from JARVIS_RESOURCE_CUSTODIAN_SPEC.md §5. They are absolute,
  // not percentages: on a 460 GB volume 93% full is 31 GiB free, which is
  // workable, and an alert that fires on it teaches people to ignore alerts.
  const FLOOR_URGENT = 10 * GIB;   // builds fail, writes truncate
  const FLOOR_LOW    = 20 * GIB;   // below a comfortable build
  const FLOOR_OK     = 35 * GIB;   // the project's own build threshold

  // Swap worth reporting. Below this it is ordinary paging, not a condition.
  const SWAP_WORTH_SAYING = 8 * GIB;

  const SEVERITY = ['ok', 'notice', 'low', 'urgent'];
  const worst = (a, b) => (SEVERITY.indexOf(b) > SEVERITY.indexOf(a) ? b : a);

  function human(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) return null;
    if (bytes >= GIB) {
      const g = bytes / GIB;
      return `${g >= 10 ? Math.round(g) : g.toFixed(1)} GB`;
    }
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }

  function days(hours) {
    if (typeof hours !== 'number' || !isFinite(hours)) return null;
    if (hours < 36) return `${Math.round(hours)} hours`;
    return `${Math.round(hours / 24)} days`;
  }

  // ── conditions ───────────────────────────────────────────────────────────
  //
  // Each returns null when there is nothing to say. Silence is the normal
  // state: this panel earns its place by being empty most mornings.

  // Swap first, because it has been the answer nine times out of ten AND
  // because it is invisible — it looks like a leak until someone runs sysctl.
  function swapCondition(s) {
    const used = s.swap_used_bytes;
    if (typeof used !== 'number') return null;
    if (used < SWAP_WORTH_SAYING) return null;

    const up = days(s.uptime_hours);
    const amount = human(used);

    // Stale swap is the specific, actionable case: macOS wrote these pages
    // under earlier pressure and does not release the files afterwards. If
    // memory is free NOW, the space is simply being held.
    const stale = typeof s.memory_free_fraction === 'number' && s.memory_free_fraction > 0.4;

    return {
      id: 'swap',
      severity: used >= 16 * GIB ? 'urgent' : 'low',
      headline: 'The Mac needs a restart.',
      detail: stale
        ? `${amount} is sitting in swap that nothing is using${up ? `, after ${up} up` : ''}. Only a restart returns it.`
        : `${amount} is in swap${up ? `, after ${up} up` : ''}. A restart returns it.`,
      // Proposal, not an action. The console's rule: nothing is decided by
      // clicking. Quitting browsers first is what makes the tabs come back.
      proposes: 'Quit Safari and Chrome, then restart the Mac.',
      returns_bytes: used,
    };
  }

  function reclaimCondition(s) {
    const bytes = s.reclaimable_bytes;
    const trees = s.reclaimable_trees;
    if (typeof bytes !== 'number' || bytes <= 0) return null;
    if (bytes < 1 * GIB) return null;

    return {
      id: 'reclaim',
      severity: 'notice',
      headline: `${trees ? `${trees} finished checkouts` : 'Finished checkouts'} can be reclaimed.`,
      detail: `${human(bytes)}. Nothing with uncommitted changes or unpushed commits is touched.`,
      proposes: '~/bin/checkout-lifecycle.sh --apply',
      returns_bytes: bytes,
    };
  }

  // Spotlight has twice taken double-digit GB on its own after an index erase,
  // and looks exactly like a leak while it runs. Report it as a cause, not a
  // fault — a rebuild is correct behaviour at the wrong moment.
  function spotlightCondition(s) {
    if (s.spotlight_indexing !== true) return null;
    if (typeof s.free_bytes === 'number' && s.free_bytes >= FLOOR_OK) return null;
    return {
      id: 'spotlight',
      severity: 'notice',
      headline: 'Spotlight is rebuilding its index.',
      detail: 'That writes several GB while it runs, and it is running while the disk is tight.',
      proposes: 'sudo mdutil -i off /',
      returns_bytes: null,
    };
  }

  function freeSpaceCondition(s) {
    const free = s.free_bytes;
    if (typeof free !== 'number') return null;
    if (free >= FLOOR_LOW) return null;
    const urgent = free < FLOOR_URGENT;
    return {
      id: 'free',
      severity: urgent ? 'urgent' : 'low',
      headline: urgent ? 'The disk is nearly full.' : 'The disk is low.',
      detail: urgent
        ? `${human(free)} free. Builds will fail and files can be written half-finished.`
        : `${human(free)} free. Below what a build wants.`,
      proposes: null,
      returns_bytes: null,
    };
  }

  /**
   * derive(status) -> founder-facing storage view.
   *
   * Takes the whole status object, reads only `status.storage`, and never
   * invents a fact. An absent or unreadable block is UNOBSERVED — which is a
   * different claim from "nothing is wrong", and is why it has its own state.
   */
  function derive(status) {
    const s = (status && status.storage) || null;

    if (!s || typeof s !== 'object') {
      return {
        observed: false,
        severity: 'ok',
        summary: 'Storage was not observed.',
        why: 'the status report carried no storage block',
        conditions: [],
        facts: [],
      };
    }
    if (s.error) {
      return {
        observed: false,
        severity: 'ok',
        summary: 'Storage was not observed.',
        why: String(s.error),
        conditions: [],
        facts: [],
      };
    }

    // Nothing observed is NOT "fine". legibility.js makes the same distinction
    // with UNVERIFIED, and for the same reason: an alert that goes quiet when
    // its instruments fail is worse than no alert, because it is trusted. This
    // fires on a non-macOS host, a sandbox without the probe binaries, or any
    // case where every probe failed independently.
    const observedCore =
      typeof s.free_bytes === 'number' || typeof s.swap_used_bytes === 'number';
    if (!observedCore) {
      return {
        observed: false,
        severity: 'ok',
        summary: 'Storage was not observed.',
        why: 'no volume or swap reading was available on this host',
        conditions: [],
        facts: [],
      };
    }

    const conditions = [
      freeSpaceCondition(s),
      swapCondition(s),
      reclaimCondition(s),
      spotlightCondition(s),
    ].filter(Boolean);

    conditions.sort((a, b) => SEVERITY.indexOf(b.severity) - SEVERITY.indexOf(a.severity));

    const severity = conditions.reduce((acc, c) => worst(acc, c.severity), 'ok');

    // The sum of what the proposals would actually return. Stated separately
    // from the conditions because it is the number that decides whether acting
    // is worth the interruption.
    const recoverable = conditions.reduce(
      (acc, c) => acc + (typeof c.returns_bytes === 'number' ? c.returns_bytes : 0), 0);

    // Facts for the ▸More expansion. Every one is promoted, never derived.
    const facts = [];
    if (typeof s.free_bytes === 'number') facts.push({ label: 'Free', value: human(s.free_bytes) });
    if (typeof s.swap_used_bytes === 'number') facts.push({ label: 'Swap in use', value: human(s.swap_used_bytes) });
    if (typeof s.uptime_hours === 'number') facts.push({ label: 'Up', value: days(s.uptime_hours) });
    if (typeof s.spotlight_indexing === 'boolean') {
      facts.push({ label: 'Spotlight', value: s.spotlight_indexing ? 'indexing' : 'off' });
    }
    if (Array.isArray(s.volumes)) {
      for (const v of s.volumes) {
        if (v && v.name && typeof v.free_bytes === 'number') {
          facts.push({ label: v.name, value: `${human(v.free_bytes)} free` });
        }
      }
    }

    return {
      observed: true,
      severity,
      summary: conditions.length === 0
        ? 'Storage is fine.'
        : conditions[0].headline,
      why: null,
      conditions,
      recoverable_bytes: recoverable,
      recoverable: recoverable > 0 ? human(recoverable) : null,
      facts,
    };
  }

  return { derive, human, days, FLOOR_URGENT, FLOOR_LOW, FLOOR_OK, SWAP_WORTH_SAYING };
});
