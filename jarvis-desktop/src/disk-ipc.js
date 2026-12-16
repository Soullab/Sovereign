// JARVIS Desktop — disk card IPC (one channel, fixed verbs, no renderer-supplied
// path, command or flag). MAIN owns: the script paths, the confirmation dialog,
// the one-at-a-time gate, and the only command that can change the disk.
'use strict';
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const D = require('./disk-status.js');
const { childEnv } = require('./child-env.js');

const VERBS = new Set(['status', 'report', 'caches', 'dry-run', 'cleanup']);

function execP(cmd, args, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: childEnv(process.env).env || process.env },
      (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

async function readDisk() {
  const r = await execP('/bin/df', ['-k', D.DATA_VOLUME], { timeoutMs: 10000 });
  return D.parseDf(r.stdout);
}

function register({ ipcMain, dialog, getWindow }) {
  const paths = D.opsPaths();
  const inFlight = { value: false };
  let lastReport = null;

  ipcMain.handle('jarvis:disk', async (_evt, req) => {
    const verb = req && typeof req.verb === 'string' ? req.verb : '';
    if (!VERBS.has(verb)) return { ok: false, refused: 'unknown verb' };

    if (verb === 'status') {
      const status = await D.composeStatus({
        readDisk,
        readTrends: async () => { try { return fs.readFileSync(paths.trends, 'utf8'); } catch { return ''; } },
      });
      return { ok: true, status, cleanup_running: inFlight.value, scripts_dir: paths.scripts_dir };
    }

    if (verb === 'report' || verb === 'dry-run') {
      // Both are report mode; `dry-run` additionally proves the button's path.
      if (verb === 'report') {
        const pre = D.cleanupPreflight(paths, fs);
        if (!pre.ok) return { ok: false, refused: pre.reason };
        const r = await execP(paths.lifecycle, [], { timeoutMs: 5 * 60 * 1000 });
        const parsed = D.parseLifecycleReport(r.stdout);
        lastReport = { at: Date.now(), parsed };
        return { ok: r.code === 0 && parsed.complete, report: parsed, at: lastReport.at };
      }
      return D.runCleanup({ dryRun: true, confirmed: false, paths, fs, spawnFile: execP, readDisk, inFlight });
    }

    if (verb === 'caches') {
      const out = [];
      for (const c of D.cacheTargets()) {
        const r = await execP('/usr/bin/du', ['-sk', c.path], { timeoutMs: 60000 });
        const kb = Number((r.stdout.split(/\s+/)[0]) || NaN);
        out.push({ id: c.id, label: c.label, size_kb: Number.isFinite(kb) ? kb : null, cleanup_clears: c.cleanup_clears });
      }
      return { ok: true, caches: out };
    }

    // verb === 'cleanup': native confirmation is MAIN's, never the renderer's.
    if (inFlight.value) return { ok: false, refused: 'A cleanup is already running.' };
    const win = typeof getWindow === 'function' ? getWindow() : null;
    const box = await dialog.showMessageBox(win || undefined, {
      type: 'warning',
      buttons: ['Cancel', 'Run weekly cleanup'],
      defaultId: 0, cancelId: 0,
      message: 'Run the weekly storage cleanup now?',
      detail: 'Runs exactly: storage-health-monitor.sh cleanup\n\n' +
        '• Removes only worktrees that are clean, pushed and idle (custody-checked by checkout-lifecycle.sh).\n' +
        '• Strips regenerable caches (node_modules/.next) from kept trees.\n' +
        '• Also cleans the npm cache, Xcode DerivedData if over 5 GB, and your own stale /tmp files.\n' +
        '• Never touches held, orphaned, active or custody/evidence folders.\n\n' +
        'Free space is re-read after about 3 minutes.',
    });
    if (box.response !== 1) return { ok: false, refused: 'Cancelled.' };
    return D.runCleanup({ dryRun: false, confirmed: true, paths, fs, spawnFile: execP, readDisk, inFlight });
  });
}

module.exports = { register, VERBS };
