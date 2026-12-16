// Narrow, explicit bridge. No general IPC channel, no arbitrary shell.
// The renderer can ask for status, ask which deterministic capabilities are
// registered (read-only, no execution), and submit ONE bounded task shape —
// nothing else crosses this boundary.
const { contextBridge, ipcRenderer } = require('electron');

// Repo binding is exposed as three narrow verbs plus a change subscription.
// The renderer can ask what the binding IS, and can ask main to run the NATIVE
// chooser — it can never set a path directly. So a buggy or compromised
// renderer cannot silently rebind the console's execution substrate to an
// arbitrary directory; validation and persistence stay in main, and the only
// way a new root enters the system is through a founder's own file dialog.
contextBridge.exposeInMainWorld('jarvis', {
  getStatus: () => ipcRenderer.invoke('jarvis:status'),
  // B5: the single Founder Workspace read seam. Optional evidence_ref is not a path grant: MAIN
  // admits it only when the exact ref already exists in the freshly composed live view-model.
  getWorkspaceViewModel: (opts = {}) => {
    const req = typeof opts === 'string' ? { evidence_ref: opts } : (opts && typeof opts === 'object' ? opts : {});
    return ipcRenderer.invoke('jarvis:workspace-viewmodel', {
      evidence_ref: typeof req.evidence_ref === 'string' ? req.evidence_ref : undefined,
      force_refresh: req.force_refresh === true,
      refresh_instruments: req.refresh_instruments === true,
    });
  },
  getCapabilities: () => ipcRenderer.invoke('jarvis:capabilities'),
  searchContinuity: (query, limit = 8) => ipcRenderer.invoke('jarvis:continuity-search', { query, limit }),
  submitTask: (task) => ipcRenderer.invoke('jarvis:submit-task', task),
  runExternalReasoning: (req) => ipcRenderer.invoke('jarvis:run-external-reasoning', req),
  governanceAction: (req) => ipcRenderer.invoke('jarvis:governance-action', req),

  // Governed Builder work-unit mechanism. `runWorkUnit` carries a packet only —
  // the lane is pinned in main to the single authorized read-only lane and is
  // deliberately NOT a renderer-supplied value, so a buggy or compromised
  // renderer cannot name a lane at all. Admission remains the mechanism's.
  getMechanismStatus: () => ipcRenderer.invoke('jarvis:mechanism-status'),
  runWorkUnit: (packet) => ipcRenderer.invoke('jarvis:run-work-unit', { packet }),
  workUnitAction: (req) => ipcRenderer.invoke('jarvis:work-unit-action', req),

  getRepoConfig: () => ipcRenderer.invoke('jarvis:repo-config'),
  chooseRepo: () => ipcRenderer.invoke('jarvis:choose-repo'),
  clearRepo: () => ipcRenderer.invoke('jarvis:clear-repo'),

  // Reveal the BOUND workspace in Finder. Takes no argument by design: the path
  // is read from the resolved binding inside main, so this cannot be used to
  // open an arbitrary location the renderer names. It reveals only what JARVIS
  // has already resolved and is already showing on Home.
  //
  // RATIFIED — MAIA-D00A, 2026-08-25. JOP-04 added this channel without
  // re-reviewing the exact-list guard, so the guard went red (nine vs ten) and
  // stayed red for a generation. It was reviewed against the five questions —
  // required, authorized, minimal, main-validated, doctrine-compatible — and
  // admitted. Four properties keep it minimal and are now ASSERTED, not merely
  // asserted-in-prose: no argument crosses here; the handler declares no
  // parameter; an unbound root short-circuits before shell is touched; and main
  // reveals only (showItemInFolder), never openPath/openExternal. The reviewed
  // allow-list for the whole bridge lives in
  // scripts/builder/__tests__/desktop-preload-allowlist.mjs — the one place to
  // come and argue for an eleventh channel.
  revealWorkspace: () => ipcRenderer.invoke('jarvis:reveal-workspace'),
  // JARVIS talk (founder ruling 2026-12-01, #1913). One channel, a fixed verb
  // set, and only these fields cross: words, audio bytes with the listen id
  // MAIN issued, or a brief, work-item or decision id MAIN issued. No text can
  // become a URL, a command
  // or an approval; MAIN composes the only outward act (open a brief in Claude
  // Code, where Kelly presses Send). Ratified in desktop-preload-allowlist.mjs.
  // Disk card (operator-only). One channel, a fixed verb set, nothing else crosses:
  // no path, command or flag is renderer-supplied; MAIN confirms and owns the one
  // action. Ratified entry: desktop-preload-allowlist.mjs (jarvis:disk).
  disk: (verb) => ipcRenderer.invoke('jarvis:disk', { verb: String(verb || '') }),
  talk: (verb, payload = {}) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const req = { verb: String(verb || '') };
    if (typeof p.text === 'string') req.text = p.text;
    if (typeof p.listen_id === 'string') req.listen_id = p.listen_id;
    if (p.wav instanceof Uint8Array) req.wav = p.wav;
    if (typeof p.brief_id === 'string') req.brief_id = p.brief_id;
    if (typeof p.item_id === 'string') req.item_id = p.item_id;
    if (typeof p.decision_id === 'string') req.decision_id = p.decision_id;
    if (p.heard === true) req.heard = true;
    if (p.presentation === true) req.presentation = true;
    return ipcRenderer.invoke('jarvis:talk', req);
  },
  onTalkState: (fn) => {
    if (typeof fn !== 'function') return () => {};
    const handler = (_evt, s) => fn(s);
    ipcRenderer.on('jarvis:talk-state', handler);
    return () => ipcRenderer.removeListener('jarvis:talk-state', handler);
  },
  onRepoChanged: (fn) => {
    if (typeof fn !== 'function') return () => {};
    const handler = (_evt, state) => fn(state);
    ipcRenderer.on('jarvis:repo-changed', handler);
    return () => ipcRenderer.removeListener('jarvis:repo-changed', handler);
  },
});
