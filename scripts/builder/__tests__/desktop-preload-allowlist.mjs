// JARVIS Desktop — the ratified preload channel allow-list.
//
// WHY THIS FILE EXISTS (MAIA-D00A, founder ruling 2026-08-25).
//
// The exact-list preload guard has now gone red twice in this programme:
//   · JOP-00 §4.1 — Alpha Floor added `mechanism-status` + `run-work-unit`
//     for the C0→Builder wire and did not re-review the guard (7 vs 9).
//   · MAIA-D00  §4.2 — JOP-04 added `reveal-workspace` and did not re-review
//     the guard (9 vs 10).
//
// Both times the guard did its job. Both times the failure survived a
// generation, because the list was DUPLICATED in two proof files and neither
// copy was the obvious place to go and argue. A guard that is red across two
// generations has stopped being a gate and become wallpaper.
//
// So the list now lives in exactly one place, carries the review that
// authorized each channel, and both proofs assert against it. Widening the
// renderer's authority now requires editing THIS file — which is a review, not
// an edit to a test expectation.
//
// ⛔ Adding an entry here is an authority decision, not bookkeeping. Each entry
// must be able to answer, in its own `purpose`, all five questions MAIA-D00A
// applied to `reveal-workspace`:
//   1. required   — is there a real founder need it serves?
//   2. authorized — did a named ruling admit it?
//   3. minimal    — is the surface the smallest that serves the need?
//   4. validated  — does MAIN own every value that reaches a privileged call?
//   5. compatible — does it preserve the secure renderer doctrine?

'use strict';

/**
 * Channels the renderer may `ipcRenderer.invoke`.
 * Order is irrelevant here; the proofs compare sorted.
 */
export const RATIFIED_INVOKE_CHANNELS = [
  {
    channel: 'jarvis:capabilities',
    ratified_in: 'Alpha Floor 2026-08-11',
    purpose:
      'Read the deterministic capability registry. Read-only by construction — the handler is ' +
      'separately proven not to reference runCapability, so discovery can never become execution.',
  },
  {
    channel: 'jarvis:continuity-search',
    ratified_in: 'JARVIS-CONTINUITY-BRIDGE-01 founder direction 2026-09-17',
    purpose:
      'Read-only founder recall over the LOCAL_ONLY continuity projection. The renderer supplies ' +
      'query text and a bounded result count only; MAIN selects the fixed local script/database, ' +
      'and no audience, path, shell command, mutation, or model invocation crosses this channel.',
  },
  {
    channel: 'jarvis:choose-repo',
    ratified_in: 'Preferences binding surface',
    purpose:
      'Ask MAIN to run the NATIVE directory chooser. The renderer cannot SET a path: main owns the ' +
      'dialog, and bindRepoRoot() refuses any directory missing the canonical Builder OS markers. ' +
      'A new root can only enter the system through the founder\'s own file dialog.',
  },
  {
    channel: 'jarvis:clear-repo',
    ratified_in: 'Preferences binding surface',
    purpose:
      'Unbind the saved workspace and re-resolve from scratch, so the surface shows what a cold ' +
      'launch would actually do rather than a cached memory of the binding just removed.',
  },
  {
    channel: 'jarvis:governance-action',
    ratified_in: 'Alpha Floor F2, 2026-08-11',
    purpose:
      'Run the governor\'s OWN CLI. Not new authority: argv is composed by GOV.buildGovernanceArgv ' +
      'and passed through unmodified, main.js carries no governance verb string of its own, and a ' +
      'non-zero exit is never rewritten into success.',
  },
  {
    channel: 'jarvis:mechanism-status',
    ratified_in: 'Alpha Floor C0→Builder wire',
    purpose: 'Read whether the bound repo is carrying the Builder execution mechanism. Read-only.',
  },
  {
    channel: 'jarvis:repo-config',
    ratified_in: 'Preferences binding surface',
    purpose: 'Read the current binding and its provenance. Read-only.',
  },
  {
    channel: 'jarvis:reveal-workspace',
    ratified_in: 'MAIA-D00A 2026-08-25 (added by JOP-04, reviewed here)',
    purpose:
      'Reveal the BOUND workspace in the OS file manager so the founder can confirm which checkout ' +
      'JARVIS resolved — the gesture JOP-04\'s "Home states the workspace before Work has to refuse ' +
      'it" requires. Minimal on four counts, each separately asserted: (1) the preload forwards NO ' +
      'argument and the handler DECLARES no parameter, so the renderer cannot name a path; (2) it ' +
      'reveals only currentRoot(), and every authority-bearing writer of RESOLVED.root is explicit ' +
      'and marker-validated (ENV/CONFIG via resolvePackagedMode, WALK via the dev marker walk, ' +
      'bindRepoRoot via isValidRepoRoot). The historical default candidate may be suggested but ' +
      'never becomes currentRoot(); (3) an unbound root short-circuits to {revealed:false} without touching ' +
      'shell at all; (4) it uses shell.showItemInFolder, which SELECTS an item in the file manager — ' +
      'main.js is separately proven to call neither shell.openPath nor shell.openExternal, so no ' +
      'open-or-execute authority is introduced. It returns no file contents.',
  },
  {
    channel: 'jarvis:run-external-reasoning',
    ratified_in: 'JARVIS-NEMOTRON-C3 founder direction 2026-09-17',
    purpose:
      'A separate explicit founder act after C3 routing. Carries only task text plus external_ok. ' +
      'MAIN invokes a fixed OpenCode binary through frontier-worker in empty temporary custody with ' +
      'read/edit/list/bash/task/external-directory/web permissions denied. It cannot receive the ' +
      'bound repository path or JARVIS continuity, and C3 routing itself remains non-executing.',
  },
  {
    channel: 'jarvis:run-work-unit',
    ratified_in: 'Alpha Floor C0→Builder wire',
    purpose:
      'The governed local-native wire. Carries a PACKET only — the lane is pinned in main and is ' +
      'deliberately not a renderer-supplied value, so a compromised renderer cannot name a lane at ' +
      'all. Admission remains the mechanism\'s.',
  },
  {
    channel: 'jarvis:work-unit-action',
    ratified_in: 'JARVIS-DESKTOP-OPERATOR-FLOW-02 + I4 canonical convergence + E1 canonical provider execution',
    purpose:
      'Founder-facing control of canonical W0.v2 plus the explicitly LEGACY / COMPATIBILITY Work Unit lane ' +
      'through one bounded action channel. I4 canonical actions remain providers/preview-route/create/status/' +
      'canonical-bound/canonical-authorize/canonical-route/canonical-bind-transport/canonical-adjudicate/' +
      'canonical-close. E1 adds canonical-prepare-execution-transport/canonical-execution-auth-preview/' +
      'canonical-authorize-execution-once/canonical-confirm-execute/canonical-revoke-execution-grant/' +
      'canonical-record-verifier/canonical-evidence-ready without adding a preload channel. W2.v2 owns lifecycle, ' +
      'W3.v2 owns cognitive route, W3T.v1 owns exact provider/model/adapter realization, E1 grants one exact ' +
      'one-shot human execution act only after fresh R4/R5A checks, DR1 maps durable result standing, and W4.v2 ' +
      'owns execution/verifier evidence. Legacy compatibility actions remain route-plan/execution-auth-preview/' +
      'authorize-execution-once/confirm-execute/revoke-execution-grant/run-provider under legacy R5B/R4/R5A law ' +
      'and still cannot impersonate canonical E1. The renderer cannot supply lifecycle state, route records/digests, ' +
      'canonical SHA, raw authority, provider/model/adapter identity, credentials, or grant contents. ' +
      'No production/deploy/merge act is exposed.',
  },
  {
    channel: 'jarvis:status',
    ratified_in: 'original surface',
    purpose:
      'Read HOME + SYSTEM truth states. Every field is a real observation or explicitly UNKNOWN; ' +
      'nothing is inferred from intent.',
  },
  {
    channel: 'jarvis:workspace-viewmodel',
    ratified_in: 'JARVIS-FOUNDER-WORKSPACE-01 / B5 founder authorization 2026-09-23',
    purpose:
      'The single B5 read seam for Today · Work · Graph · Monitor · System. MAIN composes and validates ' +
      'founder-workspace-viewmodel.v1 from the governed B2/B3/B4 organs; presentation_only=true and ' +
      'authority_effect=none. An optional evidence_ref never becomes arbitrary path authority: MAIN first ' +
      'rebuilds the live view-model and admits only an exact ref already present in it, then restricts the ' +
      'preview to safe text-like files under the bound workspace or local AIN home. No execution, O1 planning, ' +
      'provider, voice, merge, deploy, production write, openPath, or openExternal authority is introduced.',
  },
  {
    channel: 'jarvis:submit-task',
    ratified_in: 'original surface',
    purpose:
      'Submit ONE bounded task shape, validated by capability-form. C3 remains ' +
      'routed_not_executed — Desktop does not invoke Claude.',
  },
  {
    channel: 'jarvis:disk',
    ratified_in: 'PROPOSED — Kelly asked for a disk card in JARVIS Desktop 2026-12-15 (DISK-FULL-HANDOFF-2026-12-15); awaiting review of this entry',
    purpose:
      '(1) Required: the Mac Studio disk reached 100% on 2026-12-15 and the storage owner only wrote logs, so ' +
      'Kelly was never told. (2) Authorized: Kelly asked for the status and a way to start the safe cleanup from ' +
      'Desktop; the morning-brief lane owns Desktop work. (3) Minimal: ONE channel, fixed verbs (status, report, ' +
      'caches, dry-run, cleanup); nothing but the verb crosses. (4) Validated: MAIN owns the script paths, the ' +
      'native confirmation dialog, the one-at-a-time gate and the only command that changes the disk — exactly ' +
      '`storage-health-monitor.sh cleanup`, the weekly job, which stays custody-gated by checkout-lifecycle.sh; it ' +
      'refuses if that gate is missing. (5) Compatible: operator-only; the renderer can neither name a path nor ' +
      'supply a command, and report-only rows carry no action.',
  },
  {
    channel: 'jarvis:talk',
    ratified_in: 'Founder ruling "Yes, start the build" 2026-12-01, #1913 (issuecomment-7313576285); rules V-1/V-2; #1974 gate 3',
    purpose:
      'First talking version of JARVIS. (1) Required: the founder witnessed that Desktop was never usable ' +
      'for a non-programmer and asked to talk with JARVIS out loud. (2) Authorized: the ruling opens hold-to-talk ' +
      'with on-device speech-to-text, Claude thinking, local Kokoro bm_george speech, and a brief opened in ' +
      'Claude Code where the founder presses Send. (3) Minimal: ONE channel with a fixed verb set (state, ' +
      'availability, listen-begin, listen-end, listen-cancel, ask, stop, open-brief, forget, conversation, work, library, resolve-item, record-decision); the preload ' +
      'forwards only words, WAV bytes with the listen id MAIN issued, or a brief id MAIN issued. (4) Validated: ' +
      'MAIN owns the talk gate (no microphone while a speech process is alive; a stop whose exit is not observed ' +
      'leaves listening refused), the fixed local whisper-cli and model paths, the loopback-only Kokoro URL, the ' +
      'Keychain-held Anthropic key (never crossing IPC), and the only outward act: shell.openExternal of a ' +
      'claude://code/new?q=<MAIN-composed brief> URL, from src/talk/talk-ipc.js, never from main.js. ' +
      '(5) Compatible: spoken and typed words enter the same ask() door (V-2); no reply field can approve, execute, ' +
      'launch a worker, or name a path; a spoken yes approves nothing. Not opened: hands-free listening, barge-in, ' +
      'Desktop execution or worker launch, member data, deploy, notarized release. ' +
      'Founder direction 2026-12-06 (#1913): "conversation" returns the owner-only saved conversation; "work" returns the ' +
      'shared work-in-progress list kept by JARVIS in Claude Code, read-only, from an owner-only folder with symlinks ' +
      'refused. "record-decision" (founder decision 2026-12-06: "Yes, click to record") forwards only a decision_id ' +
      'MAIN issued with a reply; only that click appends one plain-text decision line there, with the founder\'s own ' +
      'words, de-duplicated and marked not yet recorded. MAIN never writes a decision on its own. "resolve-item" (Resolve ' +
      'button, founder 2026-12-06) forwards only an item_id that MAIN issued from that list; MAIN re-reads the list, ' +
      'refuses a changed or unknown item, and composes the only outward act, the same claude://code/new?q= URL, where ' +
      'the founder presses Send. ' +
      'Founder request 2026-12-07: "library" returns every brief JARVIS has drafted, newest first, from an ' +
      'owner-only file on this Mac (brief-library.v1.json, kept apart from the conversation so Start over does not ' +
      'remove it), each with its date, its place on the shared work list (read-only, matched by title; never a ' +
      'guess) and its full text. It takes no argument: the preload forwards no new field, and the verb opens, ' +
      'sends and starts nothing, so it adds no outward act and no write.',
  },
];

/** Channels MAIN may push to the renderer. */
export const RATIFIED_PUSH_CHANNELS = [
  {
    channel: 'jarvis:repo-changed',
    ratified_in: 'Preferences binding surface',
    purpose:
      'Broadcast a rebind so every window redraws from the new resolution rather than from anything ' +
      'it remembered. Carries state outward only; nothing crosses inward.',
  },
  {
    channel: 'jarvis:talk-state',
    ratified_in: 'Founder ruling 2026-12-01, #1913 (with jarvis:talk)',
    purpose:
      'Tell the founder window when speech ends or a stop is confirmed or unconfirmed, so the Talk button ' +
      'shows truthfully whether listening is allowed. Carries the talk gate snapshot outward only.',
  },
];

export const INVOKE_CHANNEL_NAMES = RATIFIED_INVOKE_CHANNELS.map((c) => c.channel).sort();
export const PUSH_CHANNEL_NAMES = RATIFIED_PUSH_CHANNELS.map((c) => c.channel).sort();
