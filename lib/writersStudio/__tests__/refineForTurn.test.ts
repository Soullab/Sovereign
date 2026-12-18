/**
 * Founder ruling 2026-12-18: ordinary conversation in Write is discussion only. With nothing selected, the Talk line opens the
 * Work conversation, and on that path "refine" is what lets MAIA declare where the page should be (Passage Light) and offer
 * wording ("Use that"). It is sent only when the writer's turn asks for it.
 */
import { refineForTurn } from '../refineWithMaia';
import { invitesWording } from '../editStrength';

const INVITATION = 'That moment stays because you caught yourself mid-reflex. Shall we explore a version of this paragraph together?';

const ordinary = { explicitControl: false, wordingAsked: false } as const;

describe('refineForTurn', () => {
  it('turn 1, nothing selected: "Help me think about why this moment stayed with me." is discussion only', () => {
    expect(refineForTurn({ ...ordinary, question: 'Help me think about why this moment stayed with me.' })).toBe(false);
  });

  it('turn 2: words that ask for wording turn refine on', () => {
    expect(refineForTurn({ explicitControl: false, wordingAsked: true, question: 'Show me an edit to this paragraph' })).toBe(true);
  });

  it('a pressed control (Help me find a beginning, Teach me, an example) keeps refine on', () => {
    expect(refineForTurn({ explicitControl: true, wordingAsked: false, question: 'Help me find a beginning' })).toBe(true);
  });

  it('asking to be taken through the passages one at a time keeps refine on', () => {
    expect(refineForTurn({ ...ordinary, question: 'Take me through them one at a time' })).toBe(true);
  });

  it('the writer’s plain "yes" to an invitation MAIA actually made keeps refine on', () => {
    for (const yes of ['yes', 'Yes please', 'let’s try it', 'go ahead']) {
      expect(refineForTurn({ ...ordinary, question: yes, lastMaiaReply: INVITATION })).toBe(true);
    }
  });

  it('a standalone "yes" (no conversation, or MAIA did not invite) is ordinary talk: refine stays off', () => {
    for (const yes of ['yes', 'Yes please', 'go ahead']) {
      expect(refineForTurn({ ...ordinary, question: yes })).toBe(false);
      expect(refineForTurn({ ...ordinary, question: yes, lastMaiaReply: null })).toBe(false);
      expect(refineForTurn({ ...ordinary, question: yes, lastMaiaReply: 'That moment stays because you named it.' })).toBe(false);
      expect(refineForTurn({ ...ordinary, question: yes, lastMaiaReply: 'What do you notice in your voice there?' })).toBe(false);
    }
  });

  it('what counts as an invitation: a closing question offering wording or a version, and nothing broader', () => {
    expect(invitesWording(INVITATION)).toBe(true);
    expect(invitesWording('Would you like me to suggest a revision?')).toBe(true);
    expect(invitesWording('Shall we explore a more substantial rewrite?')).toBe(true);
    expect(invitesWording('What is the habit you hear?')).toBe(false);
    expect(invitesWording('I can suggest a revision.')).toBe(false);
    expect(invitesWording('Shall we explore a version of this? I think the habit matters.')).toBe(false);
    expect(invitesWording(null)).toBe(false);
  });

  it('a longer reply that merely begins with yes is still conversation', () => {
    expect(refineForTurn({ ...ordinary, question: 'Yes, and why does that matter to me?' })).toBe(false);
  });

  it('a question about the writing is conversation', () => {
    expect(refineForTurn({ ...ordinary, question: 'What is my stepmom passage really about?' })).toBe(false);
  });
});
