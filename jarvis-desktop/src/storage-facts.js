// Storage facts — the only impure half. Main process only.
//
// Reads the machine and returns a plain block for `jarvis:status`. The
// founder-facing judgement lives in storage.js, which is pure and testable;
// this file is kept deliberately dumb so that the part with opinions is the
// part that can be proven.
//
// READ-ONLY, ABSOLUTELY. Every command here reports; none changes anything.
// The reclaim figure comes from `checkout-lifecycle.sh` in its DEFAULT mode,
// which is report-only — `--apply` is never passed from this process. If that
// script is absent the figure is simply missing, which storage.js renders as
// unobserved rather than as zero.
//
// Each probe fails soft and independently: a machine without `mdutil` should
// still report its free space. An absent fact must be absent, never guessed,
// because "we did not look" and "we looked and found nothing" are different
// claims and only one of them should quiet an alert.

'use strict';

const { execFileSync } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const GIB = 1024 * 1024 * 1024;

function run(cmd, args, timeoutMs = 4000) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

// df -k is portable and avoids parsing human-rounded units.
function volumeFree(mountPoint) {
  const out = run('df', ['-k', mountPoint]);
  if (!out) return null;
  const line = out.split('\n').pop();
  const cols = line.trim().split(/\s+/);
  // BSD df -k: Filesystem 1024-blocks Used Avail Capacity ... Mounted
  const avail = Number(cols[3]);
  if (!isFinite(avail)) return null;
  return avail * 1024;
}

function swapUsedBytes() {
  const out = run('sysctl', ['-n', 'vm.swapusage']);
  if (!out) return null;
  const m = out.match(/used\s*=\s*([\d.]+)M/);
  if (!m) return null;
  return Number(m[1]) * 1024 * 1024;
}

function spotlightIndexing() {
  const out = run('mdutil', ['-s', '/']);
  if (!out) return null;
  if (/Indexing enabled/i.test(out)) return true;
  if (/Indexing disabled/i.test(out)) return false;
  return null;
}

// External volumes, reported so the founder can see where the headroom IS.
// Named from /Volumes rather than hardcoded: the set changes.
function externalVolumes() {
  try {
    const names = fs.readdirSync('/Volumes', { withFileTypes: true })
      .filter((d) => d.isDirectory() || d.isSymbolicLink())
      .map((d) => d.name)
      .filter((n) => !n.startsWith('.'))
      .slice(0, 8);
    const out = [];
    for (const name of names) {
      const free = volumeFree(path.join('/Volumes', name));
      if (typeof free === 'number') out.push({ name, free_bytes: free });
    }
    return out;
  } catch {
    return [];
  }
}

// Report-only. --apply is never passed from here; see the header.
function reclaimable(scriptPath) {
  if (!scriptPath || !fs.existsSync(scriptPath)) return { bytes: null, trees: null };
  const out = run('bash', [scriptPath], 120000);
  if (!out) return { bytes: null, trees: null };

  // "space: 103.2G total, 16.4G reclaimable, ..."
  const space = out.match(/([\d.]+)([KMGT])\s+reclaimable/);
  let bytes = null;
  if (space) {
    const mult = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }[space[2]];
    bytes = Number(space[1]) * mult;
  }
  // "trees: 31 reclaimable, 182 held, ..."
  const trees = out.match(/trees:\s*(\d+)\s+reclaimable/);
  return { bytes, trees: trees ? Number(trees[1]) : null };
}

/**
 * gather({ lifecycleScript }) -> the `storage` block for jarvis:status.
 *
 * `lifecycleScript` is optional and, when absent or missing on disk, simply
 * yields no reclaim figure. The sweep is slow (it walks every checkout root
 * across volumes), so callers that refresh often should pass `skipReclaim`.
 */
function gather(opts = {}) {
  try {
    const freeMem = os.freemem();
    const totalMem = os.totalmem();

    const block = {
      free_bytes: volumeFree('/System/Volumes/Data'),
      swap_used_bytes: swapUsedBytes(),
      uptime_hours: os.uptime() / 3600,
      // os.freemem() under-reports on macOS (it counts only wholly free pages,
      // not reclaimable ones), so this is a floor on how free memory is. That
      // is the safe direction: it can only make stale swap look less stale.
      memory_free_fraction: totalMem > 0 ? freeMem / totalMem : null,
      spotlight_indexing: spotlightIndexing(),
      volumes: externalVolumes(),
    };

    if (!opts.skipReclaim) {
      const r = reclaimable(opts.lifecycleScript);
      block.reclaimable_bytes = r.bytes;
      block.reclaimable_trees = r.trees;
    }

    return block;
  } catch (err) {
    // A probe failure must not take the whole status report down with it.
    return { error: `storage probe failed: ${err && err.message ? err.message : String(err)}` };
  }
}

module.exports = { gather, GIB };
