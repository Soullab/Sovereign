import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('C2 editorial dance convergence', () => {
  const dance = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
  const host = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');

  it('embodies the 3827 authorship choreography without prototype mutation state', () => {
    expect(dance).toContain('MAIA offered a direction. You shape the language. The version you apply is yours.');
    expect(dance).toContain('Read my version in context');
    expect(dance).toContain('Save my version');
    expect(dance).toContain('Apply my version');
    expect(dance).toContain('Undo this change');
    expect(dance).not.toContain('setAppliedText');
    expect(dance).not.toContain('localStorage');
  });

  it('uses the real 3136 proposal and member-version callbacks', () => {
    expect(dance).toContain('thread.versions');
    expect(dance).toContain('props.onSelectVersion');
    expect(dance).toContain('props.onSaveMember');
    expect(dance).toContain('props.onSend');
    expect(dance).toContain('props.onApply');
    expect(dance).toContain('props.onUndo');
  });

  it('makes writer-shaped wording the conversational authority', () => {
    expect(dance).toContain('My working revision (not applied):');
    expect(dance).toContain('Treat my working revision as the wording I am shaping now.');
    expect(dance).toContain('Do not silently restore your earlier proposal.');
  });

  it('keeps Apply unreachable until exact current working text was reviewed and saved as member wording', () => {
    expect(dance).toContain('const reviewedCurrentDraft = reviewedText === workingText;');
    expect(dance).toContain("candidate.author === 'member' && candidate.wording === workingText");
    expect(dance).toContain('disabled={props.busy || !applyReady}');
  });

  it('requests additional creative directions through the existing editorial thread', () => {
    expect(dance).toContain('EDITORIAL_APPROACHES.map');
    expect(dance).toContain('approachNote(id)');
    expect(dance).toContain('Offer one possible revision of this exact passage in that direction.');
  });

  it('makes progressive craft depth real MAIA acts, not decorative toggles', () => {
    expect(dance).toContain("props.onSend(teachingQuestion('direction'), { teachingAnchor: 'direction' })");
    expect(dance).toContain('Go deeper on this editorial direction.');
    expect(dance).toContain('props.onSend([');
    expect(dance).toContain('props.lastMaiaTurn?.body');
  });

  it('uses one quiet selection affordance instead of the old multi-button ribbon', () => {
    // Founder 2026-12-14: one "Ask MAIA" beside the words, then talk. It replaces the menu half of the 2026-11-05 doors ruling.
    expect(host.match(/data-ask-maia/g)).toHaveLength(1);
    expect(host).toContain('What would you like to explore?');
    for (const menu of ['p4r1-selection-menu', 'data-passage-ask', 'data-passage-choice']) expect(host).not.toContain(menu);
    for (const retired of ['<b>Focus</b>', '<b>Revise</b>', '<b>Discuss</b>', '<b>Teach me about this</b>', '<b>Go deeper</b>', '<b>{morePassageOptions']) {
      expect(host).not.toContain(retired);
    }
    expect(host).not.toContain('className="p4r1-locus-actions"');
  });

  it('never lets the full editorial dance float over an exact held passage', () => {
    /* The conversation about a passage is drawn in the companion column, and the old floating card is gone. */
    expect(host).toContain('data-selected-passage');
    expect(host).not.toContain('props.workspaceOpen && props.held && !isolatedEditorial');
  });

  it('keeps the mature RevisionDesk behind the simple adapter instead of replacing it', () => {
    expect(host).toContain('<EditorialDancePanel');
    expect(host).toContain('<RevisionDesk');
    expect(host).toContain('More editorial controls');
  });
});
