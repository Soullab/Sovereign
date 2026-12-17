'use strict';
// JARVIS talk gate — the one owner of "may the microphone open now?".
//
// Founder ruling 2026-12-01 (#1913, "Yes, start the build") binds #1974 gate 3:
// listening cannot resume until speech has stopped, or the loop fails closed.
//
// The gate is pure state. It never touches audio itself; the controller tells it
// what happened (speech started, the speech process exited, stop was asked for,
// stop could not be confirmed) and asks it what is allowed.
//
//   idle ──listen──▶ listening ──end──▶ transcribing ──▶ idle
//   idle ──think──▶ thinking ──▶ idle
//   idle|thinking ──speak──▶ speaking ──exit──▶ idle
//   speaking ──stop──▶ stopping ──exit──▶ idle
//   stopping ──timeout──▶ stop_unconfirmed ──exit──▶ idle
//
// Fail closed: while a speech process is alive (speaking, stopping,
// stop_unconfirmed) the microphone may not open. Only the observed exit of the
// speech process clears that. A stop that is asked for but not confirmed leaves
// listening refused — never "probably fine".
//
// Stop always works: requestStop() is accepted in every state and cancels a
// pending listen, a pending reply's speech, and current speech.

const STATES = Object.freeze(['idle', 'listening', 'transcribing', 'thinking', 'speaking', 'stopping', 'stop_unconfirmed']);

function createTalkGate(opts = {}) {
  const newId = opts.newId || (() => `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  let state = 'idle';
  let listenId = null;
  let speechAlive = false;
  // Bumped by every stop. A reply that was being thought about when stop was
  // pressed carries an older generation and must not be spoken.
  let generation = 0;

  const snapshot = () => ({ state, speech_alive: speechAlive, listen_allowed: canListen(), generation });

  function canListen() {
    return state === 'idle' && !speechAlive;
  }

  function beginListen() {
    if (speechAlive) return { granted: false, reason: 'JARVIS is still speaking. Press Stop first, or wait for it to finish.' };
    if (state !== 'idle') return { granted: false, reason: `JARVIS is busy (${state}).` };
    state = 'listening';
    listenId = newId();
    return { granted: true, listen_id: listenId };
  }

  function endListen(id) {
    if (state !== 'listening' || !id || id !== listenId) return { ok: false, reason: 'No matching listen is open.' };
    state = 'transcribing';
    listenId = null;
    return { ok: true };
  }

  function cancelListen() {
    if (state === 'listening' || state === 'transcribing') { state = 'idle'; listenId = null; }
    return snapshot();
  }

  function transcribed() {
    if (state === 'transcribing') state = 'idle';
    return snapshot();
  }

  function beginThinking() {
    if (state !== 'idle' || speechAlive) return { ok: false, reason: `JARVIS is busy (${state}).` };
    state = 'thinking';
    return { ok: true, generation };
  }

  function endThinking() {
    if (state === 'thinking') state = 'idle';
    return snapshot();
  }

  // Speech may start only from idle or straight out of thinking, and only for
  // a reply whose generation has not been cancelled by a stop.
  function beginSpeaking(forGeneration) {
    if (forGeneration !== generation) return { ok: false, reason: 'Stopped before speaking.' };
    if (!(state === 'idle' || state === 'thinking') || speechAlive) return { ok: false, reason: `Cannot speak while ${state}.` };
    state = 'speaking';
    speechAlive = true;
    return { ok: true };
  }

  // The ONLY way out of a live-speech state: the speech process was observed to exit.
  function speechExited() {
    speechAlive = false;
    if (state === 'speaking' || state === 'stopping' || state === 'stop_unconfirmed') state = 'idle';
    return snapshot();
  }

  // Accepted in every state. Returns whether a live speech process must be killed.
  function requestStop() {
    generation += 1;
    if (state === 'listening' || state === 'transcribing') listenId = null;
    if (speechAlive) {
      if (state !== 'stop_unconfirmed') state = 'stopping';
      return { kill: true, ...snapshot() };
    }
    if (state === 'thinking') {
      // The reply still arrives and is shown, but its generation is stale, so it is not spoken.
      state = 'idle';
      return { kill: false, ...snapshot() };
    }
    state = 'idle';
    return { kill: false, ...snapshot() };
  }

  // The kill was sent but no exit was observed in time. Fail closed.
  function stopTimedOut() {
    if (speechAlive) state = 'stop_unconfirmed';
    return snapshot();
  }

  return {
    snapshot, canListen, beginListen, endListen, cancelListen, transcribed,
    beginThinking, endThinking, beginSpeaking, speechExited, requestStop, stopTimedOut,
    get generation() { return generation; },
  };
}

module.exports = { createTalkGate, STATES };
