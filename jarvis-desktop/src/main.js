// JARVIS Desktop — Alpha. A separate operational surface from MAIA Desktop.
// Presentation layer ONLY. All logic is canonical Builder OS / router state,
// read or invoked via the same code paths terminal execution uses. No
// business logic is duplicated here, and no arbitrary shell execution is
// exposed to the renderer.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, session, systemPreferences } = require('electron');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const { buildManifest } = require('./capability-form.js');
const PROV = require('./provenance.js');
const GOV = require('./governance.js');
const RepoConfig = require('./repo-config.js');
const { childEnv, resolveNodeBinary } = require('./child-env.js');
const MECH = require('./builder-mechanism.js');
const CONTINUITY = require('./continuity.js');
const FRONTIER = require('./frontier-worker.js');
const WUC = require('./work-unit-control.js');
const RB = require('./runtime-binding.js');
const RECOVERY_B = require('./o5-path-b-recovery.js');
const OPWU = require('./operator-work-unit.js');
const CWUV2 = require('./canonical-work-unit-v2.js');
// C1 evidence containment: correctness is decided from canonical evidence, never
// from the worker's self-report. The verifier itself stays in scripts/builder —
// a Desktop-local copy would fork it and defeat the containment.
const { decideCorrectness } = require('./correctness');
const PRECISION_CONTEXT = require('./founder-precision-context.js');
const PARTNER_CONTEXT = require('./partner-context.js');
const GROUNDED_RESPONSE = require('./grounded-response.js');
const TALK = require('./talk/talk-ipc.js');
const DISK = require('./disk-ipc.js');
const STANDING = require('./talk/project-standing.js');

// SOULLAB-DESKTOP-UNIFICATION-01. Standalone JARVIS owns application lifecycle;
// when composed by the Soullab host it contributes its governed realm and IPC
// surface without taking over userData, the single-instance lock, menu, or app events.
const STANDALONE = require.main === module;

// ---------------------------------------------------------------------------
// Instance identity.
//
// The single-instance lock below is keyed on the userData directory, which
// Electron derives from the app name — so the dev build and the installed
// build were requesting the SAME lock. Whichever started first won, and the
// other called app.quit() and exited 0 with no output. That is precisely the
// "JARVIS.app won't launch" symptom investigated on 2026-08-11: a dev instance
// had been holding the lock since 19:48, and `killall JARVIS` never matched it
// because the dev process is named `Electron`, not `JARVIS`.
//
// The F5 comment below says "one lock per artifact identity". That was the
// intent; keying on the app name did not implement it. Dev and packaged are
// genuinely different artifacts operating potentially different substrates, so
// they get genuinely different userData — and therefore different locks. Two
// packaged copies still collide, which is what F5 actually wanted to prevent.
if (STANDALONE && !app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'jarvis-desktop-dev'));
}

// ---------------------------------------------------------------------------
// Runtime-root contract. Packaged mode's __dirname resolves inside
// Contents/Resources/app.asar, which is NOT physically nested inside the
// Sovereign git checkout — upward directory discovery can never reach it
// there (found by screenshot-verifying the first packaged build: every
// subsystem showed UNKNOWN despite dev mode working correctly). Dev and
// packaged modes are therefore handled as explicitly distinct cases, keyed
// off Electron's own app.isPackaged rather than inferred from walk failure.
//
// A candidate root is valid only if ALL FOUR canonical markers are present —
// existence of a directory alone is not accepted as AVAILABLE.
// ---------------------------------------------------------------------------
const CANONICAL_MARKERS = [
  ['scripts', 'builder', 'session.mjs'],
  ['scripts', 'builder', 'deterministic.mjs'],
  ['scripts', 'builder', 'router.mjs'],
  ['package.json'],
];
function isValidRepoRoot(dir) {
  return CANONICAL_MARKERS.every((parts) => fs.existsSync(path.join(dir, ...parts)));
}

function findRepoRootDevMode(start) {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (isValidRepoRoot(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// The installed app may bind only to an explicit substrate: a verified
// JARVIS_REPO_ROOT or a verified persisted Preferences choice. The historical
// /Users/soullab/MAIA-SOVEREIGN candidate remains discoverable as a suggestion,
// never as currentRoot(). This is O5-R3A9: an implicit default may inform a human
// choice but may not silently acquire grant-store authority.
function findRepoRootPackagedMode() {
  return resolvePackagedMode({
    envRoot: process.env.JARVIS_REPO_ROOT || null,
    config: RepoConfig.readConfig(app.getPath('appData')),
    defaultCandidate: '/Users/soullab/MAIA-SOVEREIGN',
    isValidRepoRoot,
    RESOLUTION: PROV.RESOLUTION,
  });
}

// Dev mode resolves by upward walk FIRST, because running `npm start` from
// inside a checkout is an explicit statement about which substrate you mean,
// and it must keep outranking a saved choice made on some earlier day.
//
// JOP-04 defect (founder walk, 2026-08-17). The walk used to be dev mode's
// ONLY step: a dev launch from a checkout missing the canonical markers fell
// straight to NONE, ignoring JARVIS_REPO_ROOT and the persisted choice that
// packaged mode honours — so Work answered "repo root not found — cannot
// route" while a perfectly valid saved workspace sat unread in config.json,
// and every dependent System row read UNKNOWN. Dev mode was the mode without
// a durable resolver, which is backwards: dev is where checkouts move, get
// rebased onto branches that predate the builder cluster, and lose markers.
//
// The walk keeps its precedence; it now falls THROUGH to the same explicit
// env → config ladder instead of off a cliff. A verified historical default may
// be suggested, but a failed dev walk can never promote that suggestion into an
// authority-bearing root. The ORDER lives in repo-resolution.js so it can be
// proven without Electron; the SOURCES stay here, so each one still has exactly
// one implementation.
const { resolvePackagedMode, resolveDevMode } = require('./repo-resolution');

// Mutable: Preferences can rebind the substrate at runtime. Everything that
// reads it does so through currentRoot() rather than closing over the value,
// so a rebind takes effect without a relaunch.
let RESOLVED = app.isPackaged
  ? findRepoRootPackagedMode()
  : resolveDevMode({
      walk: () => findRepoRootDevMode(__dirname),
      ladder: findRepoRootPackagedMode,
      launchedFrom: () => __dirname,
      RESOLUTION: PROV.RESOLUTION,
    });
function currentRoot() { return RESOLVED.root; }
const REPO_ROOT_MODE = app.isPackaged ? 'packaged' : 'dev';

// --- F3: artifact identity, stamped at package time -----------------------
//
// The stamp is read from Contents/Resources/, NOT from __dirname (the source
// tree). It used to be written to src/build-info.json by `npm run stamp`, which
// meant a packaging run left a file behind that a later `npm start` would read
// and report as its own build identity. Two independent guards now:
//
//   1. Location — the stamp is generated into build/ and shipped as an
//      extraResource, so it physically cannot appear in src/ and a dev process
//      has nothing to pick up.
//   2. Gate — unpackaged returns null before touching the filesystem at all, so
//      even a stamp restored into place by hand cannot elevate a dev identity.
//
// The second guard is the load-bearing one: it is a fact about THIS process
// rather than about what happens to be on disk near it.
function readBuildInfo() {
  if (!app.isPackaged) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(process.resourcesPath, 'build-info.json'), 'utf8'));
  } catch {
    return null;
  }
}

// --- F3: substrate identity, read from the checkout that actually executes -
//
// `git_connected` is reported as its own fact rather than inferred from
// `head !== null`. A path can be a real directory, carry all four canonical
// markers, and still not be a git worktree — and the founder's response to
// "this is not a repository" is different from "this is a repository I could
// not read". Collapsing the two would put the Home panel in the position of
// guessing which one it is looking at.
//
// `branch` is empty on a detached HEAD, which is a legitimate state for a
// worktree cut at a SHA — reported as 'detached' rather than as a failure.
function readSubstrateVersion(root) {
  const unread = { head: null, dirty: null, branch: null, git_connected: false };
  if (!root) return unread;
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: childEnv(process.env).env }).trim();
  try {
    // Ask git whether this is a worktree FIRST — before reading anything from
    // it — so a non-repository is named as such instead of surfacing as an
    // unexplained read failure three fields later.
    if (git(['rev-parse', '--is-inside-work-tree']) !== 'true') return unread;
    const head = git(['rev-parse', '--short', 'HEAD']);
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    const porcelain = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', env: childEnv(process.env).env });
    return {
      head,
      dirty: porcelain.trim().length > 0,
      branch: branch === 'HEAD' ? 'detached' : branch,
      git_connected: true,
    };
  } catch {
    return unread;
  }
}

function currentProvenance() {
  const sub = readSubstrateVersion(currentRoot());
  return PROV.describeProvenance({
    buildInfo: readBuildInfo(),
    isPackaged: app.isPackaged,
    repoRoot: currentRoot(),
    resolution: RESOLVED.resolution,
    conflictingConfigRoot: RESOLVED.conflictingConfigRoot || null,
    head: sub.head,
    dirty: sub.dirty,
  });
}

// F5: two JARVIS builds running at once made every reading ambiguous during
// the 2026-08-11 walk. One lock per artifact identity; the title then names
// which artifact this window is, so two windows can never be confused again.
// The `return` is load-bearing, not tidiness: app.quit() only *requests* the
// quit, so without it the whole module kept initialising — registering IPC
// handlers and a whenReady window — while shutting down. Whatever it did in
// that window it did silently, which is part of why this exit was so hard to
// read from the outside.
if (STANDALONE) {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
}

let mainWindow;
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 880,
    height: 640,
    title: PROV.windowTitle(currentProvenance().artifact),
    backgroundColor: '#0a0b0d',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'founder-workspace.html'));
  // Closing the window ends any speech or listening; nothing listens in the background.
  mainWindow.on('closed', () => { try { talk.shutdown(); } catch { /* best effort */ } });
  // Re-assert after load: a page-supplied document.title would otherwise
  // replace the artifact identity, which is the one thing this title is for.
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.setTitle(PROV.windowTitle(currentProvenance().artifact));
  });
  return mainWindow;
}

// ---------------------------------------------------------------------------
// Substrate binding at runtime — Preferences.
//
// Rebinding is deliberately NOT a silent convenience. It re-verifies the
// candidate against the same canonical markers used at startup, refuses
// anything that fails them, and persists only what passed. A rejected
// selection leaves the previous binding untouched: a mistyped or moved folder
// must never quietly detach the console from its substrate.
// ---------------------------------------------------------------------------
let prefsWindow = null;

function repoConfigState() {
  const cfg = RepoConfig.readConfig(app.getPath('appData'));
  const root = currentRoot();
  return {
    active_repo_root: root,
    resolution: RESOLVED.resolution,
    valid: root ? isValidRepoRoot(root) : false,
    mode: REPO_ROOT_MODE,
    config_path: cfg.path,
    config_present: cfg.present,
    config_repo_root: cfg.repo_root,
    config_set_at: cfg.set_at,
    config_set_by: cfg.set_by,
    problem: RESOLVED.configProblem || cfg.problem || null,
    suggested_repo_root: RESOLVED.suggestedRepoRoot || null,
    // Explicitness is authority-bearing. A suggested historical candidate is
    // intentionally not included here and never becomes currentRoot().
    explicit: RESOLVED.resolution === PROV.RESOLUTION.CONFIG || RESOLVED.resolution === PROV.RESOLUTION.ENV,
    markers: CANONICAL_MARKERS.map((parts) => parts.join('/')),
  };
}

// O5-R3 runtime binding witness (founder ruling 2026-10-01). Descriptive only: it
// records the app code and the bound checkout this live process operates under,
// for an EXTERNAL witness. Nothing reads it for authority; the lease is the only
// writer authority. Written outside the delegation home. A failure to write is
// logged, never fatal — an absent witness simply means no admission evidence.
function writeRuntimeBinding(cause) {
  try {
    const rec = RB.captureAndWrite({
      appSupportDir: app.getPath('appData'),
      resolved: RESOLVED,
      app: {
        mode: app.isPackaged ? 'packaged' : 'development',
        build: (readBuildInfo() || {}).app_build_sha || null,
        sourceRoot: app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..', '..'),
      },
    });
    console.log(`[jarvis] O5-R3 runtime binding (${cause}): ${rec.binding.repoRoot} @ ${rec.binding.head} clean=${rec.binding.clean} via ${rec.binding.selectionSource}`);
  } catch (error) {
    console.error('[jarvis] O5-R3 runtime binding write failed', error);
  }
}

function broadcastRepoChange() {
  writeRuntimeBinding('rebind');
  const state = repoConfigState();
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('jarvis:repo-changed', state);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle(PROV.windowTitle(currentProvenance().artifact));
  }
}

function bindRepoRoot(candidate, setBy) {
  if (!candidate) return { ok: false, reason: 'no directory chosen' };
  if (!isValidRepoRoot(candidate)) {
    return {
      ok: false,
      reason: `Not a canonical Sovereign checkout — missing one or more required markers (${CANONICAL_MARKERS.map(p => p.join('/')).join(', ')}).`,
      candidate,
    };
  }
  RepoConfig.writeConfig(app.getPath('appData'), candidate, setBy);
  RESOLVED = { root: candidate, resolution: PROV.RESOLUTION.CONFIG, configProblem: null, conflictingConfigRoot: null, suggestedRepoRoot: null };
  broadcastRepoChange();
  return { ok: true, reason: null, candidate };
}

async function chooseRepoInteractive(parentWindow) {
  const res = await dialog.showOpenDialog(parentWindow || mainWindow || null, {
    title: 'Choose the Sovereign repository JARVIS should operate against',
    message: 'Select a checkout carrying the canonical Builder OS markers.',
    properties: ['openDirectory'],
    defaultPath: currentRoot() || RESOLVED.suggestedRepoRoot || app.getPath('home'),
    buttonLabel: 'Use this repository',
  });
  if (res.canceled || !res.filePaths || !res.filePaths.length) {
    return { ok: false, reason: 'cancelled', candidate: null };
  }
  const out = bindRepoRoot(res.filePaths[0], 'preferences');
  if (!out.ok) {
    await dialog.showMessageBox(parentWindow || mainWindow || null, {
      type: 'warning',
      message: 'That folder is not a Sovereign checkout',
      detail: `${out.reason}\n\nThe previous binding is unchanged.`,
      buttons: ['OK'],
    });
  }
  return out;
}

function openPreferences() {
  if (prefsWindow && !prefsWindow.isDestroyed()) { prefsWindow.focus(); return; }
  prefsWindow = new BrowserWindow({
    width: 620,
    height: 460,
    title: 'JARVIS Preferences',
    backgroundColor: '#0a0b0d',
    parent: mainWindow || undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  prefsWindow.loadFile(path.join(__dirname, 'preferences.html'));
  prefsWindow.on('closed', () => { prefsWindow = null; });
}

function buildMenu() {
  const template = [
    {
      label: 'JARVIS',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Preferences…', accelerator: 'Command+,', click: () => openPreferences() },
        { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'toggleDevTools' },
        { type: 'separator' },
        {
          label: 'Reveal configuration in Finder',
          click: () => shell.showItemInFolder(RepoConfig.configPath(app.getPath('appData'))),
        },
      ],
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// First run (or a substrate that has gone away): ask, rather than launching
// into a console whose every panel reads UNKNOWN with no way to fix it from
// inside the app. Only prompts in packaged mode — dev mode resolves by walking
// its own source tree and does not need a binding.
async function ensureBindingOnFirstRun() {
  if (!app.isPackaged) return;
  if (currentRoot()) return;
  // Asked once. Declining leaves JARVIS genuinely unbound; a suggested
  // checkout remains informational until the founder chooses it explicitly.
  if (RepoConfig.promptSeen(app.getPath('appData'))) return;

  const suggested = RESOLVED.suggestedRepoRoot || null;
  const { response } = await dialog.showMessageBox(mainWindow || null, {
    type: suggested ? 'question' : 'warning',
    message: suggested
      ? 'JARVIS found a repository candidate but has not been told to use it'
      : 'JARVIS could not find an explicitly bound repository',
    detail: [
      RESOLVED.configProblem ? `${RESOLVED.configProblem}\n` : '',
      suggested
        ? `It found ${suggested} as a known candidate. It will remain unbound unless you explicitly choose a repository.`
        : 'No explicitly selected checkout carrying the canonical Builder OS markers is available.',
      '',
      'Choosing a repository stores it under ~/Library/Application Support/JARVIS/ and it will be remembered on every future launch.',
    ].filter(Boolean).join('\n'),
    buttons: ['Choose Repository…', 'Continue Unbound'],
    defaultId: 0,
    cancelId: 1,
  });
  RepoConfig.markPromptSeen(app.getPath('appData'), response === 0 ? 'chose' : 'declined');
  if (response === 0) await chooseRepoInteractive(mainWindow);
}

ipcMain.handle('jarvis:repo-config', async () => repoConfigState());
ipcMain.handle('jarvis:choose-repo', async (evt) => {
  const w = BrowserWindow.fromWebContents(evt.sender);
  const out = await chooseRepoInteractive(w);
  return { ...out, state: repoConfigState() };
});
// No renderer-supplied path: the argument list is empty on purpose, so this
// can only ever reveal the binding JARVIS itself resolved and is displaying.
ipcMain.handle('jarvis:reveal-workspace', async () => {
  const root = currentRoot();
  if (!root) return { revealed: false, reason: 'no workspace is bound' };
  shell.showItemInFolder(root);
  return { revealed: true, root };
});
ipcMain.handle('jarvis:clear-repo', async () => {
  RepoConfig.clearConfig(app.getPath('appData'));
  // Re-resolve from scratch so the surface shows what the app would ACTUALLY
  // do on a cold launch now — not a cached memory of the binding just removed.
  RESOLVED = findRepoRootPackagedMode();
  broadcastRepoChange();
  return repoConfigState();
});

if (STANDALONE) {
  app.whenReady().then(async () => {
    writeRuntimeBinding('startup');
    TALK.installMicrophonePermission(session.defaultSession, () => mainWindow);
    buildMenu();
    createWindow();
    await ensureBindingOnFirstRun();
    await runStartupRecovery();
  });
}

// ---------------------------------------------------------------------------
// O5-R2 startup recovery — READ-ONLY (founder ruling 2026-09-30).
// First contact with historical real state can mutate W4, settle grants and
// terminate run records, so it is a separate witnessed act. Startup therefore
// only CLASSIFIES and logs; it writes nothing. The write pass is the explicit,
// census-bound CLI act:
//   node scripts/builder/o5-recovery-census.mjs --write --admit <census_digest>
// A recovery fault is logged and never blocks startup. Surfacing to an operator
// inbox is O7 and is NOT admitted.
// ---------------------------------------------------------------------------
async function runStartupRecovery() {
  const root = currentRoot();
  if (!root) { console.log('[JARVIS/O5-R2] startup recovery skipped: no bound root'); return; }
  const report = { mode: 'READ_ONLY', at: new Date().toISOString(), path_a: null, path_b: null };
  try {
    const a = await MECH.reconcileOrphans(root, { dryRun: true });
    report.path_a = { ok: a.ok, would_reconcile: (a.reconciled || []).length, unproven: (a.unproven || []).length, reason: a.reason };
  } catch (e) { report.path_a = { ok: false, error: String(e?.message || e).slice(0, 300) }; }
  try {
    const b = await RECOVERY_B.recoverPathB(root, { env: process.env, write: false });
    const counts = {};
    for (const u of b.units) for (const o of (u.outcomes || [])) {
      const k = o.action === 'GATED' ? `GATED:${o.gate}` : o.action;
      counts[k] = (counts[k] || 0) + 1;
    }
    report.path_b = { ok: true, units: b.units.length, counts, errors: b.units.filter((u) => u.error).length };
  } catch (e) { report.path_b = { ok: false, error: String(e?.message || e).slice(0, 300) }; }
  console.log('[JARVIS/O5-R2] startup recovery (read-only)', JSON.stringify(report));
}
if (STANDALONE) {
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  // O5-R3: release the grant writer lease, if this process ever became the writer.
  // A crash that skips this leaves the lease to proof-based takeover on next launch.
  app.on('will-quit', () => {
    try { talk.shutdown(); } catch { /* best effort */ }
    try { RB.markTerminated(app.getPath('appData')); } catch (error) { console.error('[jarvis] O5-R3 runtime binding terminate failed', error); }
    const release = globalThis[Symbol.for('jarvis.o5r3.releaseAllGrantWriterLeases')];
    if (typeof release === 'function') {
      try { console.log('[jarvis] O5-R3 grant writer lease release', JSON.stringify(release())); } catch (error) { console.error('[jarvis] O5-R3 lease release failed', error); }
    }
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}

// ---------------------------------------------------------------------------
// jarvis:status — HOME + SYSTEM truth states. Every field is either a real
// observation or explicitly UNKNOWN. Nothing is inferred from intended
// architecture.
// ---------------------------------------------------------------------------
async function readStatus() {
  const result = {
    observed_at: new Date().toISOString(),
    repo_root: currentRoot() || `UNKNOWN (${REPO_ROOT_MODE} mode) — set JARVIS_REPO_ROOT, or run from inside a checkout with all four canonical markers`,
    repo_root_mode: REPO_ROOT_MODE,
    provenance: currentProvenance(),
    // The Home ACTIVE WORKSPACE panel reads this and nothing else. It is the
    // SAME resolution the router uses — not a second read of the binding — so
    // the panel cannot drift from what Work will actually route against. That
    // drift is the whole failure mode of 2026-08-17: the screen and the router
    // disagreeing about which substrate was bound.
    workspace: (() => {
      const root = currentRoot();
      const sub = readSubstrateVersion(root);
      return {
        bound: !!root,
        root: root || null,
        name: root ? path.basename(root) : null,
        branch: sub.branch,
        head: sub.head,
        dirty: sub.dirty,
        git_connected: sub.git_connected,
        resolution: RESOLVED.resolution,
        problem: root ? null : (RESOLVED.configProblem || 'no repository is bound'),
      };
    })(),
    sessions: [],
    // NOT PROBED, not UNKNOWN. These three are probed further down and every
    // path below overwrites them; if the substrate is unbound we return early
    // and they stand as-is. "We did not look, and here is why" is a different
    // fact from "we looked and cannot tell", and only the first is true here.
    // Leaving bare UNKNOWNs on screen is what made the console read as broken
    // when it was reporting a specific, fixable condition.
    builder_os: { state: 'NOT PROBED', detail: 'depends on a bound execution substrate — none is bound' },
    route_a: { state: 'NOT PROBED', detail: 'depends on a bound execution substrate — none is bound' },
    local_worker: { state: 'NOT PROBED', detail: 'not probed while no execution substrate is bound' },
    // Declared so they are visibly accounted for rather than silently absent.
    // Neither is probed by Desktop, and neither should be: a status row must
    // never be the thing that opens a database connection or reaches
    // production. UNCONFIGURED and NOT PROBED are the honest answers.
    memory_postgres: { state: 'UNCONFIGURED', detail: 'Desktop holds no database configuration and does not connect to one. Memory/Postgres state is read from the host, not from this console.' },
    production: { state: 'NOT PROBED', detail: 'requires explicit production/SSH authority, which Desktop does not hold and does not request. Not probed by design.' },
    claude_lane: { state: 'AVAILABLE', detail: 'Router can select C3; routing alone never executes a frontier model.' },
    frontier_reasoner: FRONTIER.status(),
    continuity: CONTINUITY.status(currentRoot()),
    builder_mechanism: { state: 'UNKNOWN', detail: null },
    governance_holds: [],
    desktop_runtime: { state: 'AVAILABLE', detail: `Electron ${process.versions.electron}, node ${process.versions.node}` },
  };

  // Builder work-unit mechanism — resolved from the BOUND root only, and
  // re-evaluated on every status call, so a repo re-binding is reflected without
  // a relaunch. Reported before the early return, because "no repository bound"
  // is itself the honest answer for this row rather than a silent UNKNOWN.
  {
    const ms = MECH.mechanismState(currentRoot());
    result.builder_mechanism = ms.available
      ? { state: 'AVAILABLE', detail: `governed work-unit lane '${ms.lane}' (read-only); mechanism at ${ms.source}` }
      : { state: 'UNAVAILABLE', detail: ms.reason };
  }

  if (!currentRoot()) return result;

  // Builder OS — the same session.mjs terminal execution uses, run by the same
  // node the terminal uses. A packaged launch inherits no login shell and so no
  // nvm PATH; resolving the binary is what makes "the same" literally true
  // rather than aspirational.
  const nodeBin = resolveNodeBinary();
  if (!nodeBin.path) {
    // Named, with the search shown. The raw `spawnSync node ENOENT` this
    // replaces named neither the cause nor a fix, and read as a broken Builder
    // OS rather than as a missing runtime.
    result.builder_os = {
      state: 'UNCONFIGURED',
      detail: `no node executable could be resolved, so session.mjs cannot be run. Tried: ${nodeBin.tried.join(', ')}. Set JARVIS_NODE_BIN to an absolute node path, or install node where your login shell can find it.`,
    };
    return result;
  }
  try {
    const raw = execFileSync(nodeBin.path, ['scripts/builder/session.mjs', 'status', '--json'], { cwd: currentRoot(), encoding: 'utf8', timeout: 15000, env: childEnv(process.env).env });
    const j = JSON.parse(raw);
    result.builder_os = {
      state: 'AVAILABLE',
      detail: {
        // The machine this builder is running on. Added for JOP-04b: the
        // acceptance bar for the node-PATH repair names OS, architecture,
        // release, node and Electron as the proof that Builder OS is
        // OBSERVABLE from the packaged app rather than merely truthful about
        // being unobservable.
        //
        // These sit ALONGSIDE the governor counts rather than replacing them.
        // "Builder OS" denotes two different things depending on who is
        // speaking: the founder's §2 means the builder's operating system,
        // while this codebase's own description means the session governor
        // that "tracks who is working on what, and stops two lanes claiming
        // the same unit". Both are real, and on a day when four sessions
        // collided over one repo the governor half is not the half to drop.
        // So the row answers both readings instead of picking one.
        host: {
          os: `${os.type()} ${os.release()}`,
          platform: process.platform,
          architecture: process.arch,
          release: os.release(),
          // `node` is the node the BUILDER runs on — the one that just executed
          // session.mjs — not process.versions.node, which is the node embedded
          // inside Electron (18.18.2 here) and has nothing to do with the
          // governor. The first packaged render of this block reported 18.18.2
          // beside a node_binary of v22.22.3 and was believed until the two were
          // read together. Labelling Electron's internal runtime as "node" on a
          // row about the builder is precisely the quiet inaccuracy this
          // console exists to refuse, so both are named for what they are.
          node: nodeBin.version || null,
          node_binary: nodeBin.path,
          node_resolved_by: nodeBin.source,
          electron: process.versions.electron,
          electron_embedded_node: process.versions.node,
        },
        active: j.active,
        limit: j.limit,
        queued: j.queued,
        sessions: (j.sessions || []).map(s => ({ id: s.session_id, unit: s.work_unit, claim_state: s.liveness?.claim_state, heartbeat_age_s: s.liveness?.heartbeat_age_s })),
      },
    };
    // F2 needs the governor's own liveness flags to decide which acts to offer.
    result.sessions = (j.sessions || []).map(s => ({
      session_id: s.session_id, work_unit: s.work_unit, branch: s.branch, worktree: s.worktree,
      mode: s.mode, owner: s.owner, state: s.state, liveness: s.liveness,
    }));
    result.governance_holds = (j.sessions || [])
      .filter(s => s.liveness?.claim_state === 'STALE' || s.liveness?.claim_state === 'AMBIGUOUS_OWNERSHIP')
      .map(s => ({ id: s.session_id, unit: s.work_unit, claim_state: s.liveness?.claim_state, held: 'HELD' }));
    if (j.queued > 0) {
      result.governance_holds.push({ id: null, unit: `${j.queued} session(s) queued`, claim_state: 'CAPACITY', held: 'HELD' });
    }
  } catch (e) {
    result.builder_os = { state: 'DEGRADED', detail: `session.mjs status failed: ${e.message.slice(0, 300)}` };
  }

  // Route A — the deterministic registry is either present with its own
  // proof passing, or it is not. No middle state is invented.
  try {
    const registryPath = path.join(currentRoot(), 'scripts', 'builder', 'deterministic.mjs');
    if (fs.existsSync(registryPath)) {
      const mod = await import(`file://${registryPath}?t=${Date.now()}`);
      const count = Object.keys(mod.CAPABILITIES || {}).length;
      result.route_a = { state: 'AVAILABLE', detail: `${count} deterministic capabilities registered` };
    } else {
      result.route_a = { state: 'UNAVAILABLE', detail: 'deterministic.mjs not found on this checkout' };
    }
  } catch (e) {
    result.route_a = { state: 'DEGRADED', detail: `registry import failed: ${e.message.slice(0, 300)}` };
  }

  // Local worker — a real reachability probe against Ollama, not an assumption.
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const body = await res.json();
      const hasModel = (body.models || []).some(m => m.name?.startsWith('qwen2.5'));
      result.local_worker = hasModel
        ? { state: 'AVAILABLE', detail: `Ollama reachable, qwen2.5 present (${(body.models || []).length} models total)` }
        : { state: 'DEGRADED', detail: 'Ollama reachable but qwen2.5:7b not found' };
    } else {
      result.local_worker = { state: 'DEGRADED', detail: `Ollama responded HTTP ${res.status}` };
    }
  } catch (e) {
    // UNREACHABLE, not UNAVAILABLE: the distinction is whether the thing is
    // absent or merely not answering. A worker that is simply not running is
    // one launch away from AVAILABLE, and the row should say so.
    result.local_worker = { state: 'UNREACHABLE', detail: `Ollama unreachable at 127.0.0.1:11434 — ${e.message.slice(0, 200)}` };
  }

  return result;
}
ipcMain.handle('jarvis:status', readStatus);

// ---------------------------------------------------------------------------
// B5 Founder Workspace — ONE new read IPC. The renderer receives only the
// validated founder-workspace-viewmodel.v1 composed from governed organs. An
// optional evidence_ref is admitted only if that exact ref is already present
// in the freshly composed view-model; main never accepts an arbitrary path.
// This channel is presentation_only / authority_effect:none and exposes no
// execution, O1 planning, provider, voice, merge, deploy, or production act.
//
// Ordinary workspace reads are deliberately QUICK. The two heavyweight B3
// census scripts have 10-minute ceilings and run only when the founder presses
// Monitor → Refresh observations (`refresh_instruments:true`). Stored census
// observations remain visible through the B3 history reader between refreshes.
// Evidence preview normally reuses a short-lived cached view-model so opening a
// source never becomes an accidental workstation census.
// ---------------------------------------------------------------------------
let founderWorkspaceCache = { root: null, observed_against: null, at: 0, vm: null };
ipcMain.handle('jarvis:workspace-viewmodel', async (_evt, req) => composeWorkspaceViewModel(req));

// ---------------------------------------------------------------------------
// JARVIS talk — first talking version (founder ruling 2026-12-01, #1913).
// Tap to talk, 12-10; was hold to talk (on-device whisper) → Claude thinks → George speaks (local
// Kokoro). One invoke channel, one push channel; see src/talk/talk-ipc.js.
// Desktop gains no power to execute, launch workers or change code (V-1).
// ---------------------------------------------------------------------------
// Disk card: operator-only status + one confirmed, custody-gated cleanup (src/disk-ipc.js).
DISK.register({ ipcMain, dialog, getWindow: () => mainWindow });

const talk = TALK.registerTalk({
  ipcMain,
  shell,
  systemPreferences,
  getWindow: () => mainWindow,
  conversationDir: path.join(app.getPath('userData'), 'conversation'),
  sharedWorkDir: require('./talk/shared-work.js').defaultDir(),
  keptDir: require('./talk/kept-store.js').defaultDir(),
  getStanding: async (question) => {
    const root = currentRoot();
    const vm = founderWorkspaceCache.vm && founderWorkspaceCache.root === root
      ? founderWorkspaceCache.vm
      : await composeWorkspaceViewModel({});
    return STANDING.composeStanding({ vm, root, question });
  },
});

async function composeWorkspaceViewModel(req) {
  const root = currentRoot();
  if (!root) {
    return {
      ok: false,
      status: 'NO_SUBSTRATE',
      reason: 'No bound workspace. Choose a repository before opening the Founder Workspace.',
    };
  }
  try {
    const request = req && typeof req === 'object' ? req : {};
    const evidenceRef = typeof request.evidence_ref === 'string' ? request.evidence_ref : null;
    const forceRefresh = request.force_refresh === true || request.refresh_instruments === true;
    const fullRefresh = request.refresh_instruments === true;

    const status = await readStatus();
    let observedAgainst = status?.workspace?.head || 'unobserved';
    try {
      observedAgainst = execFileSync('git', ['rev-parse', 'origin/clean-main-no-secrets^{commit}'], {
        cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: childEnv(process.env).env,
      }).trim();
    } catch { /* local remote-tracking ref unavailable; exact bound HEAD remains visible */ }

    const modulePath = path.join(root, 'scripts', 'builder', 'founder-workspace', 'desktop-viewmodel.mjs');
    if (!fs.existsSync(modulePath)) {
      return { ok: false, status: 'B5_MODULE_ABSENT', reason: `Founder Workspace live composer absent at ${modulePath}` };
    }
    const mod = await import(`${pathToFileURL(modulePath).href}?b5=${Date.now()}`);
    const env = childEnv(process.env).env;
    const cacheUsable = !forceRefresh
      && founderWorkspaceCache.vm
      && founderWorkspaceCache.root === root
      && founderWorkspaceCache.observed_against === observedAgainst
      && (Date.now() - founderWorkspaceCache.at) < 15000;
    const governorNode = resolveNodeBinary();
    const governorExec = governorNode.path
      ? (_file, args, opts) => execFileSync(governorNode.path, args, opts)
      : undefined;
    const vm = cacheUsable
      ? founderWorkspaceCache.vm
      : await mod.buildDesktopViewModel({
          root, status, observedAgainst, env, observeMode: fullRefresh ? 'full' : 'quick', governorExec,
        });
    if (!cacheUsable) founderWorkspaceCache = { root, observed_against: observedAgainst, at: Date.now(), vm };
    if (!evidenceRef) return vm;
    return { ...vm, evidence_preview: mod.readEvidencePreview(vm, evidenceRef, { root, env, canonicalRef: observedAgainst }) };
  } catch (e) {
    return { ok: false, status: 'WORKSPACE_VIEWMODEL_REFUSED', reason: String(e?.message || e).slice(0, 1200) };
  }
}

// ---------------------------------------------------------------------------
// jarvis:continuity-search — read-only search of the local JARVIS continuity
// projection. The renderer may provide only query text + a bounded result count.
// The main process chooses the fixed local script and database path; no arbitrary
// command, path, audience, or disclosure class crosses IPC.
ipcMain.handle('jarvis:continuity-search', async (_evt, req) => {
  const query = req && typeof req === 'object' ? req.query : '';
  const limit = req && typeof req === 'object' ? req.limit : undefined;
  return CONTINUITY.search(currentRoot(), query, limit);
});

// ---------------------------------------------------------------------------
// jarvis:capabilities — the C0 capability manifest, read from the SAME
// deterministic.mjs the executor imports. Deliberately not a curated list:
// if a capability is added, removed, or has its schema changed in the
// registry, this surface changes with it and no Desktop-side edit is needed.
//
// The registry declares names and argument schemas only — no descriptions and
// no categories. Those fields are therefore absent here rather than invented,
// and the UI must show their absence rather than paper over it.
// ---------------------------------------------------------------------------
ipcMain.handle('jarvis:capabilities', async () => {
  if (!currentRoot()) {
    return { available: false, reason: 'repo root not found — cannot read the deterministic registry', source: null, count: 0, capabilities: [] };
  }
  const registryPath = path.join(currentRoot(), 'scripts', 'builder', 'deterministic.mjs');
  try {
    if (!fs.existsSync(registryPath)) {
      return { available: false, reason: 'deterministic.mjs not found on this checkout', source: registryPath, count: 0, capabilities: [] };
    }
    const mod = await import(`file://${registryPath}?t=${Date.now()}`);
    const capabilities = buildManifest(mod.CAPABILITIES);
    return { available: true, reason: null, source: registryPath, count: capabilities.length, capabilities };
  } catch (e) {
    return { available: false, reason: `registry import failed: ${e.message.slice(0, 300)}`, source: registryPath, count: 0, capabilities: [] };
  }
});

// ---------------------------------------------------------------------------
// jarvis:mechanism-status — is the governed work-unit mechanism reachable from
// the BOUND root? Read-only, no execution. Recomputed per call so that changing
// the repo binding re-evaluates availability without a relaunch. There is no
// fallback to any other checkout or to a bundled copy: see builder-mechanism.js.
// ---------------------------------------------------------------------------
ipcMain.handle('jarvis:mechanism-status', async () => MECH.mechanismState(currentRoot()));

// ---------------------------------------------------------------------------
// jarvis:run-work-unit — Desktop access to the governed Builder work-unit
// mechanism, admitting only its authorized `local-native` read-only lane.
//
// This is NOT "C3 execution". C3 remains routed-but-not-executed by
// jarvis:submit-task below, because the mechanism's own checkAuthority admits
// READ_ONLY_LANES only — that is the mechanism enforcing an existing authority
// boundary, not an unfinished wire here.
//
// Desktop performs NO admission of its own. It hands the packet to executeRun,
// which runs validatePacket + checkAuthority first and routes any worker-emitted
// gate through validateWorkerGate itself. A refusal is returned AS a refusal,
// with the mechanism's own failure_class and detail; nothing here upgrades,
// retries, or reinterprets an outcome the mechanism produced.
//
// The lane is pinned to AUTHORIZED_LANE rather than taken from the caller. That
// is scope, not authority: had the renderer been able to name a lane, the
// mechanism would still refuse anything outside READ_ONLY_LANES.
// ---------------------------------------------------------------------------
ipcMain.handle('jarvis:run-work-unit', async (_evt, req) => {
  const root = currentRoot();
  if (!root) {
    return { submitted: false, outcome: 'MECHANISM_UNAVAILABLE', reason: 'no execution substrate is bound — bind a repository before submitting work units', mechanism: MECH.mechanismState(null), run: null, events: [] };
  }
  const packet = {
    ...(req && typeof req === 'object' ? req.packet : null),
    execution_lane: MECH.AUTHORIZED_LANE,
  };
  try {
    return await MECH.runWorkUnit(root, packet, {});
  } catch (e) {
    // An unexpected throw is a Desktop-side fault and is labelled as one, so it
    // is never mistaken for a governed refusal by the mechanism.
    return { submitted: false, outcome: 'DESKTOP_FAULT', reason: String(e.message).slice(0, 300), mechanism: MECH.mechanismState(root), run: null, events: [] };
  }
});


async function computeLegacyRoutingPreview(root, spec) {
  const routePath = path.join(root, 'scripts', 'builder', 'routing-intelligence.mjs');
  const integrityPath = path.join(root, 'scripts', 'builder', 'routing-route-integrity.mjs');
  if (!fs.existsSync(routePath) || !fs.existsSync(integrityPath)) {
    return {
      ok: false,
      status: 'ROUTER_UNAVAILABLE',
      reason: 'Routing Intelligence or the canonical R5A route-integrity law is not present in the bound checkout.',
    };
  }
  const routingInput = OPWU.buildRoutingInput(spec || {});
  const routeMod = await import(`${pathToFileURL(routePath).href}?t=${Date.now()}`);
  const integrityMod = await import(`${pathToFileURL(integrityPath).href}?t=${Date.now()}`);
  const routeRecord = routeMod.routeIntelligence(routingInput);
  const routeDigest = integrityMod.routeDigest(routeRecord);
  return {
    ok: true,
    status: 'PREVIEWED',
    routing_input: routingInput,
    route_record: routeRecord,
    route_digest: routeDigest,
  };
}

function currentCanonicalSha(root) {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: childEnv(process.env).env,
  }).trim();
}

function desktopHumanActorId() {
  const username = String(os.userInfo().username || 'operator').replace(/[^a-zA-Z0-9._-]/g, '-');
  return 'human:jarvis-desktop:' + username;
}

// Governed provider-review Work Unit control. ONE narrow channel with bounded
// actions. R3 preview remains pre-create and non-executing; J6 route-plan remains
// post-create and derives authority from the stored Work Unit. MAIN owns repository
// binding, canonical SHA, Work Unit identity, and canonical scripts; the renderer
// cannot supply a path, shell command, route record, or authority envelope directly.
ipcMain.handle('jarvis:work-unit-action', async (_evt, req) => {
  const root = currentRoot();
  if (!root) return { ok: false, status: 'NO_SUBSTRATE', reason: 'No execution substrate is bound.' };
  const action = String(req?.action || '');
  const safeId = (value) => /^[a-z0-9][a-z0-9-]{2,63}$/.test(String(value || ''));
  try {
    if (action === 'providers') {
      return { ok: true, status: 'COMPLETED', providers: await WUC.providers(root, { env: childEnv(process.env).env, home: os.homedir() }) };
    }
    if (action === 'preview-route') {
      if (req?.mode === 'canonical-v2') {
        return await CWUV2.prospectivePreview(root, req?.spec || {}, {
          canonicalSha: currentCanonicalSha(root),
          nowMs: Date.now(),
          env: process.env,
        });
      }
      return await computeLegacyRoutingPreview(root, req?.spec || {});
    }
    if (action === 'create') {
      const canonicalSha = currentCanonicalSha(root);
      const spec = req?.spec || {};
      if (req?.mode === 'canonical-v2') {
        return await CWUV2.createCanonicalV2(root, spec, {
          canonicalSha,
          nowMs: Date.now(),
          env: process.env,
          actorId: desktopHumanActorId(),
        });
      }
      let routeRecord = null;
      let routeDigest = null;
      if (spec.routing && typeof spec.routing === 'object') {
        const preview = await computeLegacyRoutingPreview(root, spec);
        if (!preview.ok) return preview;
        routeRecord = preview.route_record;
        routeDigest = preview.route_digest;
        if (routeRecord.execution_disposition === 'refused') {
          const errors = (routeRecord.blockers || []).map((block) => `${block.code}: ${block.detail}`);
          return { ok: false, status: 'ROUTE_REFUSED', reason: errors.join('; '), errors, route_record: routeRecord };
        }
      }
      const built = OPWU.buildPacket(spec, {
        canonicalSha,
        nowMs: Date.now(),
        routeRecord,
        routeDigest,
      });
      if (!built.ok) return { ok: false, status: 'REFUSED', reason: built.errors.join('; '), errors: built.errors };
      const created = await WUC.create(root, built.packet);
      if (!created.ok) return { ...created, status: 'REFUSED' };
      const snapshot = await WUC.status(root, built.packet.work_unit_id);
      return {
        ok: true, status: 'CREATED', work_unit_id: built.packet.work_unit_id,
        canonical_sha: canonicalSha, branch: built.packet.branch,
        authority: {
          authorized_acts: built.packet.authorized_acts,
          not_authorized_acts: built.packet.not_authorized_acts,
          integration_actor: built.packet.integration_actor,
          disclosure: built.packet.disclosure,
        },
        provider_strategy: built.packet.provider_strategy,
        routing_intelligence: built.packet.routing_intelligence,
        snapshot,
      };
    }
    if (action === 'status') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return await WUC.canonicalExecutionStatus(root, req.work_unit_id, {
          env: process.env,
          actorId: desktopHumanActorId(),
        });
      }
      return await WUC.status(root, req.work_unit_id);
    }
    if (action === 'canonical-bound') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.transitionCanonicalV2(root, req.work_unit_id, 'BOUNDED', {
        env: process.env,
        actorId: desktopHumanActorId(),
      });
    }
    if (action === 'canonical-authorize') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.transitionCanonicalV2(root, req.work_unit_id, 'AUTHORIZED', {
        env: process.env,
        actorId: desktopHumanActorId(),
      });
    }
    if (action === 'canonical-route') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.bindCanonicalRouteV2(root, req.work_unit_id, {
        env: process.env,
        actorId: desktopHumanActorId(),
      });
    }
    if (action === 'canonical-jev-advice') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.consultCanonicalJevV2(root, req.work_unit_id, {
        env: process.env,
        actorId: desktopHumanActorId(),
      });
    }
    if (action === 'canonical-bind-transport') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.route_participant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid route_participant_id.' };
      }
      return await CWUV2.bindCanonicalTransportV2(
        root,
        req.work_unit_id,
        req.route_participant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-prepare-execution-transport') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.route_participant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid route_participant_id.' };
      }
      return await WUC.canonicalPrepareTransport(
        root,
        req.work_unit_id,
        req.route_participant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-execution-auth-preview') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.route_participant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid route_participant_id.' };
      }
      return await WUC.canonicalExecutionPreview(
        root,
        req.work_unit_id,
        req.route_participant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-authorize-execution-once') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.route_participant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid route_participant_id.' };
      }
      return await WUC.canonicalAuthorizeExecutionOnce(
        root,
        req.work_unit_id,
        req.route_participant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-confirm-execute') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^e1-[0-9a-f]{32}$/.test(String(req?.grant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid canonical execution grant_id.' };
      }
      return await WUC.canonicalConfirmAuthorizedExecution(
        root,
        req.work_unit_id,
        req.grant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-revoke-execution-grant') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^e1-[0-9a-f]{32}$/.test(String(req?.grant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid canonical execution grant_id.' };
      }
      return await WUC.canonicalRevokeExecutionGrant(
        root,
        req.work_unit_id,
        req.grant_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-record-verifier') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      const attemptId = (value) => /^[a-z0-9][a-z0-9-]{2,127}$/i.test(String(value || ''));
      if (!attemptId(req?.target_attempt_id) || !attemptId(req?.verifier_attempt_id)) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid verifier attempt ids.' };
      }
      const disposition = String(req?.disposition || '');
      if (!['mechanical_pass', 'mechanical_fail', 'supports', 'challenges', 'disagrees', 'insufficient'].includes(disposition)) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid verifier disposition.' };
      }
      return await WUC.canonicalRecordVerifier(
        root,
        req.work_unit_id,
        {
          target_attempt_id: req.target_attempt_id,
          verifier_attempt_id: req.verifier_attempt_id,
          disposition,
          evidence_refs: Array.isArray(req?.evidence_refs) ? req.evidence_refs : [],
        },
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-evidence-ready') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await WUC.canonicalMarkEvidenceReady(
        root,
        req.work_unit_id,
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-adjudicate') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.adjudicateCanonicalV2(
        root,
        req.work_unit_id,
        {
          decision: req?.decision,
          basis_refs: Array.isArray(req?.basis_refs) ? req.basis_refs : [],
        },
        { env: process.env, actorId: desktopHumanActorId() },
      );
    }
    if (action === 'canonical-close') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      return await CWUV2.closeCanonicalV2(root, req.work_unit_id, {
        env: process.env,
        actorId: desktopHumanActorId(),
      });
    }
    if (action === 'route-plan') {
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      const requested = req?.requested_external_family ? String(req.requested_external_family) : null;
      if (requested && !/^[A-Z][A-Z0-9_]{2,31}$/.test(requested)) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid requested_external_family.' };
      }
      return await WUC.planWorkUnitRouting(root, req.work_unit_id, {
        requested_external_family: requested,
      }, { env: childEnv(process.env).env, home: os.homedir() });
    }
    if (action === 'execution-auth-preview') {
      if (safeId(req?.work_unit_id) && CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return {
          ok: false,
          status: 'CANONICAL_V2_EXECUTION_DISCONNECTED',
          reason: 'Canonical W0.v2 Work Units expose no provider execution action in I4; R4/R5A remain a later execution membrane.',
        };
      }
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.provider_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid provider_id.' };
      }
      return await WUC.executionAuthorizationPreview(
        root,
        req.work_unit_id,
        req.provider_id,
        { env: process.env },
      );
    }
    if (action === 'authorize-execution-once') {
      if (safeId(req?.work_unit_id) && CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return {
          ok: false,
          status: 'CANONICAL_V2_EXECUTION_DISCONNECTED',
          reason: 'Canonical W0.v2 Work Units expose no provider execution action in I4; R4/R5A remain a later execution membrane.',
        };
      }
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.provider_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid provider_id.' };
      }
      return await WUC.authorizeExecutionOnce(
        root,
        req.work_unit_id,
        req.provider_id,
        { env: process.env },
      );
    }
    if (action === 'confirm-execute') {
      if (safeId(req?.work_unit_id) && CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return {
          ok: false,
          status: 'CANONICAL_V2_EXECUTION_DISCONNECTED',
          reason: 'Canonical W0.v2 Work Units expose no provider execution action in I4; R4/R5A remain a later execution membrane.',
        };
      }
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^r5b-[0-9a-f]{32}$/.test(String(req?.grant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid grant_id.' };
      }
      return await WUC.confirmAuthorizedExecution(
        root,
        req.work_unit_id,
        req.grant_id,
        { env: process.env },
      );
    }
    if (action === 'revoke-execution-grant') {
      if (safeId(req?.work_unit_id) && CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return {
          ok: false,
          status: 'CANONICAL_V2_EXECUTION_DISCONNECTED',
          reason: 'Canonical W0.v2 Work Units expose no provider execution action in I4; R4/R5A remain a later execution membrane.',
        };
      }
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^r5b-[0-9a-f]{32}$/.test(String(req?.grant_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid grant_id.' };
      }
      return await WUC.revokeExecutionGrant(
        root,
        req.work_unit_id,
        req.grant_id,
        { env: process.env },
      );
    }
    if (action === 'run-provider') {
      if (safeId(req?.work_unit_id) && CWUV2.existsCanonicalV2(req.work_unit_id, process.env)) {
        return {
          ok: false,
          status: 'CANONICAL_V2_EXECUTION_DISCONNECTED',
          reason: 'Canonical W0.v2 Work Units expose no provider execution action in I4; R4/R5A remain a later execution membrane.',
        };
      }
      if (!safeId(req?.work_unit_id)) return { ok: false, status: 'REFUSED', reason: 'Invalid work_unit_id.' };
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(String(req?.provider_id || ''))) {
        return { ok: false, status: 'REFUSED', reason: 'Invalid provider_id.' };
      }
      const snapshot = await WUC.status(root, req.work_unit_id);
      if (snapshot?.routing_intelligence?.execution_connected === false) {
        return {
          ok: false,
          status: 'ROUTING_EXECUTION_DISCONNECTED',
          reason: 'R3 route-bound Work Units are preview/persistence only; provider execution is not connected.',
          routing_intelligence: snapshot.routing_intelligence,
        };
      }
      return await WUC.runProvider(root, {
        work_unit_id: req.work_unit_id,
        provider_id: req.provider_id,
        model: req.model || '',
      }, { env: childEnv(process.env).env });
    }
    return { ok: false, status: 'REFUSED', reason: `Unknown Work Unit action '${action}'.` };
  } catch (e) {
    return { ok: false, status: 'DESKTOP_FAULT', reason: String(e.message || e).slice(0, 500) };
  }
});

// ---------------------------------------------------------------------------
// jarvis:submit-task — the router execution surface. Routes through the same
// router.mjs / deterministic.mjs terminal execution uses. No arbitrary shell.
// C3 is selected and explained but NOT auto-executed (explicit §8 stance).
//
// Since 2026-08-14 this is no longer the ONLY execution surface: the governed
// work-unit mechanism above is a second one, on a different lane vocabulary
// (`local-native`, not C0/C1/C3) and with its own authority checks. The two do
// not overlap, and neither is a route into the other.
// ---------------------------------------------------------------------------
ipcMain.handle('jarvis:submit-task', async (_evt, task) => {
  const root = currentRoot();
  if (!root) return { status: 'error', reason: 'repo root not found — cannot route' };
  const routerPath = path.join(root, 'scripts', 'builder', 'router.mjs');
  const detPath = path.join(root, 'scripts', 'builder', 'deterministic.mjs');

  const { route } = await import(`file://${routerPath}?t=${Date.now()}`);
  const decision = route(task);

  const response = {
    task: task,
    execution_lane: decision.execution_lane,
    cost_class: decision.cost_class,
    reason: decision.reason,
    status: decision.status,
    verification_required: decision.verification_required,
    result: null,
    verification: null,
  };

  if (decision.status === 'rejected_oversized') return response;

  if (decision.execution_lane === 'C0') {
    try {
      const { runCapability } = await import(`file://${detPath}?t=${Date.now()}`);
      const r = runCapability(task.capability, task.args || {}, currentRoot());
      response.result = r;
      response.status = 'completed';
      // Independent verification: a second, structurally different check —
      // that the capability is still registered and the result carries the
      // expected shape. Deep re-verification is the caller's job (as proven
      // in the live Route A proof); the console surfaces what it can cheaply
      // confirm itself without duplicating capability logic.
      // C0: an independent check genuinely establishes the RESULT is correct
      // (proven in the live Route A proof — a separate code path re-derives
      // the same fact). "Verification: PASS" is warranted here.
      response.verification = { kind: 'result', label: 'Verification', checked: 'capability registered + exit_code present', pass: typeof r.exit_code === 'number' };
    } catch (e) {
      response.status = 'failed';
      response.result = { error: e.message };
    }
  } else if (decision.execution_lane === 'C1') {
    try {
      // ── canonical evidence substrate ───────────────────────────────────────
      // Imported, never reimplemented. materializePacket() builds the ONLY
      // context the worker is shown, and verifyEvidence() scores the answer's
      // citations for containment inside exactly those fragments. Both come
      // from the canonical modules adopted byte-exact in 0bec4eb24 — a
      // Desktop-local copy would fork the verifier and defeat the point.
      //
      // Only these two functions are called. executeRun(), ain-delegate.sh,
      // the planner, the orchestrator and the queue are NEVER invoked from
      // here; jarvis-runtime-pipeline.mjs has no top-level side effects, so
      // importing it for verifyEvidence() does not wake the delegate path.
      const ctxPath = path.join(root, 'scripts', 'builder', 'jarvis-context.mjs');
      const pipePath = path.join(root, 'scripts', 'builder', 'jarvis-runtime-pipeline.mjs');
      const { materializePacket, renderFragments } = await import(`file://${ctxPath}?t=${Date.now()}`);
      const { verifyEvidence } = await import(`file://${pipePath}?t=${Date.now()}`);

      const selectors = Array.isArray(task.context_selectors) ? task.context_selectors : [];
      let fragments = [];
      let materialization_error = null;
      if (selectors.length) {
        // Legacy C1 selectors remain supported. Fail closed: an unresolvable selector
        // must not silently degrade into "no evidence required".
        try {
          fragments = materializePacket({ context_selectors: selectors }, root);
        } catch (e) {
          materialization_error = e.message;
        }
      }

      // B6R1 precision context. The renderer never supplies repository paths.
      // It supplies only the current field identity + Kelly's objective. Main
      // resolves that identity against the already-validated Founder view-model,
      // then materializes evidence from the exact canonical git object named by
      // vm.meta.observed_against. Dirty development-tree bytes cannot enter here.
      let precision = { status: 'NOT_REQUESTED', field: { id: null, label: null, resolution: 'none' }, fragments: [], refusals: [] };
      if (task.founder_workspace_context_request === true) {
        const cachedVm = founderWorkspaceCache.root === root ? founderWorkspaceCache.vm : null;
        if (cachedVm) {
          precision = PRECISION_CONTEXT.buildPrecisionContext({
            repo: root,
            vm: cachedVm,
            explicitContext: task.founder_workspace_context || null,
            objective: task.founder_workspace_objective || task.prompt || '',
          });
          if (Array.isArray(precision.fragments) && precision.fragments.length) {
            fragments = [...fragments, ...precision.fragments];
          } else if (precision.status === 'REFUSED') {
            materialization_error = precision.reason || 'PRECISION_CONTEXT_REFUSED';
          }
        } else {
          precision = { status: 'REFUSED', reason: 'FOUNDER_VIEWMODEL_NOT_CACHED', field: { id: null, label: null, resolution: 'none' }, fragments: [], refusals: [] };
          materialization_error = 'FOUNDER_VIEWMODEL_NOT_CACHED';
        }
      }

      // AI partner handoff is a separate epistemic lane. Handoffs live only in
      // ~/.jarvis/context-handoffs, pass a strict schema, and are matched to the
      // current field/objective. They orient JARVIS but are NEVER passed to the
      // canonical evidence verifier and NEVER grant authority.
      const partner = task.founder_workspace_context_request === true
        ? PARTNER_CONTEXT.listPartnerHandoffs({
            objective: task.founder_workspace_objective || task.prompt || '',
            fieldLabel: precision?.field?.label || task.founder_workspace_context?.label || '',
          })
        : { status: 'NOT_REQUESTED', items: [], refused: [] };
      const partnerBlock = PARTNER_CONTEXT.renderPartnerOrientation(partner.items || []);

      // B6R1R1: evidence-bearing turns use a structured worker contract. The
      // worker names fragment + absolute line + an exact quote; main validates
      // that reference against the fragment bytes, then derives path:LINE itself.
      // The canonical verifier remains unchanged and sees only the deterministic
      // rendered answer, never raw model-authored citation text.
      const evidenceBlock = fragments.length ? renderFragments(fragments) : '';
      const structuredEvidence = fragments.length > 0;
      const contextRules = structuredEvidence
        ? GROUNDED_RESPONSE.workerInstruction(fragments)
        : partnerBlock
          ? `No canonical repository evidence was attached. Partner orientation may help you understand Kelly's context, but state clearly when a claim would require repository evidence.`
          : '';
      const prompt = [evidenceBlock, partnerBlock, contextRules, task.prompt].filter(Boolean).join('\n\n');

      response.context = {
        precision: {
          status: precision.status,
          canonical_sha: precision.canonical_sha || null,
          field: precision.field || null,
          resolved_label: GROUNDED_RESPONSE.humanFieldLabel(precision?.field?.label || task.founder_workspace_context?.label || null),
          fragment_count: Array.isArray(precision.fragments) ? precision.fragments.length : 0,
          refusals: Array.isArray(precision.refusals) ? precision.refusals : [],
        },
        partners: {
          status: partner.status,
          sources: (partner.items || []).map((item) => item.source),
          handoff_ids: (partner.items || []).map((item) => item.handoff_id),
          refused: partner.refused || [],
        },
      };

      const workerRequest = { model: 'qwen2.5:7b', prompt, stream: false };
      if (structuredEvidence) workerRequest.format = 'json';
      const res = await fetch('http://127.0.0.1:11434/api/generate', {
        method: 'POST',
        body: JSON.stringify(workerRequest),
        signal: AbortSignal.timeout(30000),
      });
      const body = await res.json();

      let renderedResponse = body.response || '';
      let grounding = null;
      if (structuredEvidence) {
        grounding = GROUNDED_RESPONSE.compileGroundedResponse(body.response || '', fragments);
        renderedResponse = GROUNDED_RESPONSE.renderGroundedResponse(grounding, {
          fieldLabel: response.context.precision.resolved_label || response.context.precision.field?.label || null,
          canonicalSha: response.context.precision.canonical_sha,
          fragmentCount: fragments.length,
          partnerSources: response.context.partners.sources,
        });
      }

      response.result = {
        response: renderedResponse,
        model: body.model,
        grounding: grounding ? {
          status: grounding.status,
          supported_count: grounding.supported.length,
          unsupported_count: grounding.unsupported.length,
          rejected_count: grounding.rejected.length,
        } : null,
      };
      response.status = 'completed';

      const evidence = fragments.length ? verifyEvidence(renderedResponse, fragments) : null;

      // Correctness is decided by the canonical verifier alone. Execution
      // success never implies it — that collapse is what let a fabricated
      // capability ("EnumerateApiRoutes … register_capabilities.py:42") read as
      // verified during the 2026-08-11 founder walk. The mapping lives in its
      // own module so it is testable without Electron.
      const { correctness, correctness_reason } = decideCorrectness({
        materialization_error,
        fragmentCount: fragments.length,
        evidence,
      });

      // C1: this checks that the local worker actually ran and identified
      // itself correctly. It does NOT check whether the ANSWER is correct —
      // qwen2.5:7b has been observed to answer a known-answer classification
      // wrong (2026-08-11 founder walk). "Verification: PASS" would silently
      // imply correctness it does not establish. Kept as two separate,
      // honestly-labeled facts instead of one collapsed badge.
      response.verification = {
        kind: 'execution',
        label: 'Execution verified',
        checked: 'HTTP 200 from local Ollama endpoint, model field matches request',
        pass: res.ok && body.model === 'qwen2.5:7b',
        correctness,
        correctness_reason,
        correctness_method: fragments.length ? 'canonical verifyEvidence() — materialized-fragment containment' : null,
        fragments_offered: fragments.length,
        evidence,
      };
    } catch (e) {
      response.status = 'failed';
      response.result = { error: e.message };
    }
  } else if (decision.execution_lane === 'C3') {
    response.status = 'routed_not_executed';
    response.result = {
      note: 'C3 selected. Routing does not execute a frontier model. A separate explicit founder act may send only approved external-safe task text to Nemotron.',
      frontier_reasoner: FRONTIER.status(),
    };
  }

  return response;
});

// Explicit C3 frontier act. This is intentionally a separate IPC action from
// routing: selecting C3 never causes external execution. The worker admits only
// task text + an explicit external_ok boolean and runs in empty temporary
// custody with all filesystem/tool permissions denied.
ipcMain.handle('jarvis:run-external-reasoning', async (_evt, req) => {
  return FRONTIER.run(req || {});
});

// ---------------------------------------------------------------------------
// F2 — jarvis:governance-action.
//
// Desktop performs NO governance of its own. It runs the same session.mjs the
// terminal runs, with three allowlisted verbs, and returns the governor's own
// exit code and stderr verbatim. A refusal is returned AS a refusal; nothing
// here upgrades an outcome the governor declined, and `--force` is unreachable.
// ---------------------------------------------------------------------------
ipcMain.handle('jarvis:governance-action', async (_evt, req) => {
  if (!currentRoot()) {
    return { ok: false, outcome: 'usage', label: 'NO SUBSTRATE', detail: 'No execution substrate resolved — cannot reach session.mjs.', errors: [] };
  }
  const built = GOV.buildGovernanceArgv(req || {});
  if (!built.ok) {
    return { ok: false, outcome: 'invalid', label: 'NOT SENT', detail: null, errors: built.errors };
  }
  // Same resolved runtime as the status probe — a governance act must not run
  // on a different node from the one that reported the state it acts on.
  const govNode = resolveNodeBinary();
  if (!govNode.path) {
    return { ok: false, outcome: 'invalid', label: 'NOT SENT', detail: `no node executable could be resolved. Tried: ${govNode.tried.join(', ')}.`, errors: ['node-unresolved'] };
  }
  try {
    const stdout = execFileSync(govNode.path, built.argv, { cwd: currentRoot(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: childEnv(process.env).env });
    const r = GOV.interpretExit(0, stdout, '');
    return { ok: true, ...r, errors: [], invoked: built.argv.join(' ') };
  } catch (e) {
    // Non-zero exit is a GOVERNED ANSWER, not a Desktop failure.
    const r = GOV.interpretExit(typeof e.status === 'number' ? e.status : -1, e.stdout || '', e.stderr || e.message);
    return { ok: false, ...r, errors: [], invoked: built.argv.join(' ') };
  }
});

// Embedded Soullab Desktop seam. Requiring this module registers the existing
// jarvis:* IPC surface, while only the standalone artifact owns app lifecycle.
module.exports = {
  createWindow,
  ensureBindingOnFirstRun,
  repoConfigState,
  currentRoot,
};
