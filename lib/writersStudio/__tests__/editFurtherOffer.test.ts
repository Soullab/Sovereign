/**
 * Founder 2026-12-15: a proposal past the writer's Edit strength becomes an offer to go further, answered by the writer's own
 * "yes", never a detour to Preferences. The yes asks again for that one request; nothing is applied without "Use it".
 */
import fs from 'node:fs';
import path from 'node:path';
import { acceptsGoFurther, editFurtherOffer, isPlainSpokenRequest } from '../editStrength';

describe('editFurtherOffer', () => {
  it('asks, in the writer\'s names, and promises nothing changes', () => {
    const t = editFurtherOffer(1, 4);
    expect(t).toMatch(/beyond a light edit/);
    expect(t).toMatch(/more substantial rewrite/);
    expect(t).toMatch(/nothing changes on your page unless you choose it/);
    expect(t).not.toMatch(/Preferences/);
  });
});

describe('acceptsGoFurther', () => {
  it.each(['yes', 'Yes please', "Yes, let's see", 'show me', "let's explore it", 'go further', 'OK'])('accepts %p', (m) =>
    expect(acceptsGoFurther(m)).toBe(true));
  it.each(['no', 'not yet', "don't", 'yes?', 'yes but keep the second sentence', 'make it shorter', '', 'yesterday'])(
    'leaves %p as an ordinary message', (m) => expect(acceptsGoFurther(m)).toBe(false));
});

describe('the Write room wiring', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx'), 'utf8');
  it('takes the yes only for a standing offer on the same passage, typed, and clears the offer on any send', () => {
    expect(src).toMatch(/goFurtherOfferRef\.current = null;\n\s*const goingFurther = offer !== null && offer\.focusId === focusId && offer\.threadId === \(scopedEditorialThread\?\.threadId \?\? null\)\n\s*&& plainSpoken && acceptsGoFurther\(typed\)/);
    /* ⛔ The earlier condition `!requestOptions` is the defect: it is true only for the legacy editorial box. */
    expect(src.slice(src.indexOf('const goingFurther'), src.indexOf('const goingFurther') + 400)).not.toMatch(/&& !requestOptions/);
  });
  it('routes Use that / Go back / step back by words for a plain spoken send, not only a no-options send', () => {
    /* Same defect as the yes: the quiet Talk line always carries options, so `!requestOptions` made these unreachable. */
    expect(src).toMatch(/const plainSpoken = isPlainSpokenRequest\(requestOptions\);/);
    /* Step back deliberately stays on the legacy route (sessionStorage write; Sanctuary not proven for a quiet-Talk send). */
    expect(src).toMatch(/if \(!requestOptions\) \{\n\s*const stepping = asksToStepBack\(typed\);/);
    expect(src).toMatch(/if \(plainSpoken && useByWordsRef\.current\?\.\(typed\)\)/);
    expect(src).toMatch(/const both = plainSpoken \? splitUseThenMoveOn\(typed\) : null;/);
    expect(src).toMatch(/if \(plainSpoken && goBackByWordsRef\.current\?\.\(typed\)\)/);
    const start = src.indexOf('const sendEditorial = useCallback');
    const code = src.slice(start, start + 4000).split('\n').filter((l) => !/^\s*(\/\*|\*|\(at least)/.test(l) && !l.includes('not `!requestOptions`')).join('\n');
    /* Only the deliberate step-back gate may still use it. */
    expect((code.match(/!requestOptions/g) ?? []).length).toBe(1);
  });
  it('uses the stronger level for that one request only, and never writes the saved preference', () => {
    expect(src).toMatch(/latitude: latitudeForTurn,/);
    const start = src.indexOf('const goingFurther');
    expect(src.slice(start, start + 900)).not.toMatch(/setEditLatitude/);
  });
  it('no longer sends the writer to Preferences for a too-big edit', () => {
    expect(src).not.toMatch(/editTooStrongMessage\(/);
    expect(src).toMatch(/setEditorialFailure\(editFurtherOffer\(latitudeForTurn, outcome\.scope\.wouldPassAtLatitude\)\)/);
  });
});

/**
 * Founder walk 2026-12-17 (Elemental Alchemy · Disclaimer ¶2): MAIA offered "Shall we explore a more moderate edit… Say yes",
 * the writer said "yes" in the quiet Talk line, and MAIA answered with an example in chat and told the writer to widen the
 * setting. The yes was sent as an ordinary message because the controller required the send to carry NO options, and every
 * send from the conversation panel carries some.
 */
describe('isPlainSpokenRequest', () => {
  it('accepts a send with no options (the legacy editorial box)', () => {
    expect(isPlainSpokenRequest(undefined)).toBe(true);
  });

  it('⭐ accepts EXACTLY what the conversation panel sends for ordinary spoken words', () => {
    // P4R1Pc3WriteEditView onSend → focusSend(text, { proposalPolicy: 'allow', ... }) for words that name no act.
    expect(isPlainSpokenRequest({ proposalPolicy: 'allow' })).toBe(true);
    // and the Talk line's own `spoken` shape
    expect(isPlainSpokenRequest({ proposalPolicy: 'allow', turnShape: 'conversation' })).toBe(true);
  });

  it.each([
    ['a request for wording', { proposalPolicy: 'allow', proposalRequested: true }],
    ['a teaching request', { proposalPolicy: 'reply_only', teachingAnchor: 'passage' }],
    ['a Work that keeps every sentence the writer\'s', { proposalPolicy: 'reply_only' }],
    ['a named passage act', { proposalPolicy: 'allow', passageAct: { kind: 'sharpen' } }],
    ['an arrival origin', { proposalPolicy: 'allow', origin: { reading: 'r', observation: 'o' } }],
    ['an example origin', { proposalPolicy: 'allow', exampleOrigin: { id: 'x' } }],
    ['a Craft presentation label', { proposalPolicy: 'allow', displayText: 'Sharpen this' }],
  ])('refuses %s, which is an explicit act and never a "yes"', (_name, options) => {
    expect(isPlainSpokenRequest(options)).toBe(false);
  });

  it('the yes needs BOTH: a plain send and a short assent', () => {
    // The rule alone does not take a yes; the controller ANDs it with acceptsGoFurther.
    expect(isPlainSpokenRequest({ proposalPolicy: 'allow' }) && acceptsGoFurther('yes')).toBe(true);
    expect(isPlainSpokenRequest({ proposalPolicy: 'allow' }) && acceptsGoFurther('yes but keep the second sentence')).toBe(false);
    expect(isPlainSpokenRequest({ proposalPolicy: 'allow', proposalRequested: true }) && acceptsGoFurther('yes')).toBe(false);
  });
});

/** Founder 2026-12-17: Edit strength must be adjustable inside the MAIA popup, not only four menus away. */
describe('Edit strength inside the MAIA conversation popup', () => {
  const view = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');
  const head = view.indexOf('<header className="nb-companion-head">');
  const body = view.indexOf('<div className="nb-companion-body">', head);
  const bar = view.slice(head, body);
  it('sits between the popup header and its body, in the conversation', () => {
    expect(bar).toContain('data-edit-strength-control="true"');
  });
  it('is the SAME saved setting as Preferences (editLatitude / onLatitude), never a second store', () => {
    expect(bar).toMatch(/value=\{props\.editLatitude\}/);
    expect(bar).toMatch(/props\.onLatitude\(Number\(e\.target\.value\) as EditorialLatitude\)/);
    expect(bar).not.toMatch(/localStorage|apiFetch|saveSection|applyVersion|setEditLatitude/);
  });
  it('offers every strength the Preferences slider offers, by the same labels, and is disabled while MAIA is replying', () => {
    expect(bar).toMatch(/EDITORIAL_LATITUDES\.map\(\(v\) => <option key=\{v\} value=\{v\}[^>]*>\{EDIT_STRENGTH_LABEL\[v\]\}<\/option>\)/);
    expect(bar).toMatch(/disabled=\{props\.editorialBusy\}/);
  });
});

/** Founder 2026-12-17: Preferences in the popup header beside Larger; reply length and explanation detail live there too. */
describe('Preferences inside the MAIA popup header', () => {
  const view = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');
  const head = view.indexOf('<header className="nb-companion-head">');
  const headEnd = view.indexOf('</header>', head);
  const header = view.slice(head, headEnd);
  const panelAt = view.indexOf('data-maia-preferences="true"');
  const panel = view.slice(panelAt, panelAt + 3500);
  it('puts Preferences in the header, before Larger, as a one-click toggle that leaves the passage and conversation where they are', () => {
    expect(header.indexOf('data-maia-preferences-toggle')).toBeGreaterThan(-1);
    expect(header.indexOf('data-maia-preferences-toggle')).toBeLessThan(header.indexOf('data-maia-expand-toggle'));
    expect(header).toMatch(/aria-expanded=\{prefsOpen\}/);
    expect(header).toMatch(/setPrefsOpen\(\(v\) => !v\)/);
  });
  it('moves the REAL settings: ws.replyLength via the existing store, and editorialDepth via onDepth', () => {
    expect(panel).toMatch(/clearReplyLength\(\); else chooseReplyLength\(id as ReplyLength\)/);
    expect(panel).toMatch(/props\.onDepth\(id as EditorialDepth\)/);
    expect(panel).not.toMatch(/writeWorkingStyle|localStorage|apiFetch/);
  });
  it('says what the explanation setting may not change', () => {
    expect(panel).toMatch(/never what she notices or how much she writes of your prose/);
  });
});

/** Founder walk 2026-12-17: "I would say, '...'" must be answered as the writer's wording, not treated as a bare edit request. */
describe('MAIA answers wording the writer offers', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { conversationTurnInstruction } = require('@/lib/writersStudio/conversationTurn') as typeof import('@/lib/writersStudio/conversationTurn');
  const text = conversationTurnInstruction();
  it('tells her to answer the offered wording first', () => {
    expect(text).toMatch(/If I offer my own wording .*answer THAT wording first/);
  });
  it('tells her to place the writer\'s words exactly as written when asked to use them', () => {
    expect(text).toMatch(/offer my words exactly as I wrote them; do not substitute your own version unless I ask for yours/);
  });
});
