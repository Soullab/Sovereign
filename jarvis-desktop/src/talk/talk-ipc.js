'use strict';
// MAIN-side wiring for JARVIS talk: ONE invoke channel ('jarvis:talk') with a
// fixed verb set, ONE push channel ('jarvis:talk-state'), and the microphone
// permission for the founder window only.
//
// Founder ruling 2026-12-01, #1913 ("Yes, start the build"). Not opened here:
// hands-free listening or barge-in, Desktop executing or launching workers,
// member data, production deploy, notarized release.

const { createTalkController } = require('./talk-controller.js');
const STT = require('./whisper-stt.js');
const THINK = require('./claude-thinker.js');
const VOICE = require('./kokoro-speaker.js');
const { createConversationStore } = require('./conversation-store.js');
const { createSharedWork } = require('./shared-work.js');
const { createBriefLibrary } = require('./brief-library.js');
const { createBriefLibraryStore } = require('./brief-library-store.js');
const { createKeptStore } = require('./kept-store.js');
const { createPlaceStore } = require('./place-store.js');

const VERBS = Object.freeze(['state', 'availability', 'listen-begin', 'listen-end', 'listen-cancel', 'ask', 'stop', 'open-brief', 'forget', 'conversation', 'work', 'library', 'resolve-item', 'record-decision']);
const MAX_WAV_BYTES = 44 + STT.MAX_SECONDS * STT.SAMPLE_RATE * 2;
const MAX_ASK_CHARS = 2 * require('./talk-controller.js').MAX_TEXT;

function registerTalk({ ipcMain, shell, systemPreferences, getWindow, getStanding, conversationDir, sharedWorkDir, keptDir }) {
  const talk = createTalkController({
    // The conversation is kept on this Mac, owner-only, so it survives closing
    // the app (founder direction 2026-12-06, R3 on #1913).
    store: conversationDir ? createConversationStore(conversationDir) : null,
    // The bridge to JARVIS in Claude Code (founder, 2026-12-06): read the shared
    // work list, append decisions. Desktop still starts no work itself.
    shared: sharedWorkDir ? createSharedWork(sharedWorkDir) : null,
    // Every brief drafted, kept owner-only beside the conversation but apart
    // from it, so "Start over" does not remove it (founder request 2026-12-07).
    library: conversationDir ? createBriefLibrary({ store: createBriefLibraryStore(conversationDir) }) : null,
    // What Kelly asked JARVIS to keep (R1, founder rulings 2026-12-10), one
    // owner-only file per item in ~/.jarvis/kept/. Reached only through 'ask':
    // no new verb, and nothing here can remind, schedule, send or open.
    kept: keptDir ? createKeptStore(keptDir) : null,
    // R2: the held place lives in the same shared-work folder (place.v1.json).
    place: sharedWorkDir ? createPlaceStore(sharedWorkDir) : null,
    stt: STT,
    thinker: THINK,
    speaker: VOICE,
    getStanding,
    // The single outward act. talk-controller only ever passes a
    // claude://code/new?q=<main-composed brief> URL; checked again here.
    openExternal: async (url) => {
      if (typeof url !== 'string' || !url.startsWith('claude://code/new?q=')) throw new Error('refused');
      await shell.openExternal(url);
    },
    emit: (s) => {
      const w = getWindow();
      if (w && !w.isDestroyed()) w.webContents.send('jarvis:talk-state', s);
    },
  });

  async function microphoneAllowed() {
    if (process.platform !== 'darwin' || !systemPreferences?.getMediaAccessStatus) return true;
    const status = systemPreferences.getMediaAccessStatus('microphone');
    if (status === 'granted') return true;
    if (status === 'denied' || status === 'restricted') return false;
    try { return await systemPreferences.askForMediaAccess('microphone'); } catch { return false; }
  }

  ipcMain.handle('jarvis:talk', async (evt, req) => {
    const w = getWindow();
    if (!w || evt.sender !== w.webContents) return { ok: false, reason: 'Talk is only available in the JARVIS window.' };
    const r = req && typeof req === 'object' ? req : {};
    if (!VERBS.includes(r.verb)) return { ok: false, reason: 'Unknown talk request.' };
    switch (r.verb) {
      case 'state': return talk.state();
      case 'availability': return talk.availability();
      case 'listen-begin': {
        if (!talk.gate.canListen()) return talk.listenBegin(); // refused with the gate's plain reason
        if (!(await microphoneAllowed())) {
          return { granted: false, reason: 'JARVIS is not allowed to use the microphone. Turn it on in System Settings → Privacy & Security → Microphone.' };
        }
        return talk.listenBegin();
      }
      case 'listen-end': {
        const wav = r.wav instanceof Uint8Array ? r.wav : null;
        if (!wav || wav.byteLength > MAX_WAV_BYTES) { talk.listenCancel(); return { ok: false, reason: 'That recording could not be used.' }; }
        return talk.listenEnd({ listen_id: typeof r.listen_id === 'string' ? r.listen_id : null, wav: Buffer.from(wav) });
      }
      case 'listen-cancel': return talk.listenCancel();
      case 'ask': {
        // A cheap bound before any work; the controller refuses anything over
        // its own limit with a plain notice, and never cuts.
        const text = typeof r.text === 'string' ? r.text : '';
        if (text.length > MAX_ASK_CHARS) return { ok: false, too_long: true, reason: 'That is far too long to send at once. Nothing was sent.' };
        return talk.ask({ text, heard: r.heard === true, presentation: r.presentation === true });
      }
      case 'stop': return talk.stop();
      case 'open-brief': return talk.openBrief({ brief_id: typeof r.brief_id === 'string' ? r.brief_id : null });
      case 'forget': return talk.forget();
      case 'conversation': return talk.conversation();
      case 'work': return talk.work();
      case 'library': return talk.library();
      case 'record-decision': return talk.recordDecision({ decision_id: typeof r.decision_id === 'string' ? r.decision_id : null });
      case 'resolve-item': return talk.resolveItem({ item_id: typeof r.item_id === 'string' ? r.item_id : null });
      default: return { ok: false, reason: 'Unknown talk request.' };
    }
  });

  talk.watchWork();   // the Work list updates as soon as a session changes it
  return talk;
}

// The microphone may be granted to the founder window's own page, audio only.
// Every other permission keeps Electron's existing behaviour, unchanged here.
function installMicrophonePermission(session, getWindow) {
  session.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission !== 'media') return callback(true);
    const w = getWindow();
    const audioOnly = Array.isArray(details?.mediaTypes) && details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === 'audio');
    const ownPage = typeof details?.requestingUrl === 'string' && details.requestingUrl.startsWith('file://') && details.requestingUrl.endsWith('/founder-workspace.html');
    callback(Boolean(w && wc === w.webContents && audioOnly && ownPage));
  });
}

module.exports = { registerTalk, installMicrophonePermission, VERBS };
