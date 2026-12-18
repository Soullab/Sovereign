/**
 * Founder ruling 2026-12-18: ordinary conversation in Write, including about a selected passage, is discussion only and
 * leaves the page quiet. An explicit request for an edit, a named passage act, or the writer's plain "yes" to MAIA's offer
 * to go further turns suggested wording on. Acceptance: two turns on one paragraph.
 */
import { ordinaryTalkOptions } from '../editStrength';

// What the quiet Talk line and the conversation panel send today for words that name no act (see EditorialDancePanel onSend).
const ordinary = { proposalPolicy: 'allow', turnShape: 'conversation' } as const;

describe('ordinaryTalkOptions', () => {
  it('turn 1: "Help me think about what I’m discovering here" is discussion only', () => {
    const out = ordinaryTalkOptions({ ...ordinary }, 'Help me think about what I’m discovering here');
    expect(out?.proposalPolicy).toBe('reply_only');
  });

  it('turn 2: "Show me an edit to this paragraph" keeps proposals on', () => {
    const asked = { proposalPolicy: 'allow', proposalRequested: true, turnShape: 'conversation' } as const;
    expect(ordinaryTalkOptions({ ...asked }, 'Show me an edit to this paragraph')?.proposalPolicy).toBe('allow');
  });

  it('a pressed control that names a passage act keeps proposals on', () => {
    const act = { proposalPolicy: 'allow', passageAct: 'revise' } as const;
    expect(ordinaryTalkOptions({ ...act }, 'Another way')?.proposalPolicy).toBe('allow');
  });

  it('the writer’s plain "yes" to an invitation MAIA made keeps proposals on', () => {
    for (const yes of ['yes', 'Yes please', 'let’s try it', 'go ahead']) {
      expect(ordinaryTalkOptions({ ...ordinary }, yes, true)?.proposalPolicy).toBe('allow');
    }
  });

  it('a longer reply that merely begins with yes is still conversation', () => {
    expect(ordinaryTalkOptions({ ...ordinary }, 'Yes, and why does that matter to me?')?.proposalPolicy).toBe('reply_only');
  });

  it('sends with no options (the legacy editorial box) are untouched', () => {
    expect(ordinaryTalkOptions(undefined, 'Help me think about this')).toBeUndefined();
  });

  it('does not change the options it was given', () => {
    const given = { ...ordinary };
    ordinaryTalkOptions(given, 'What is this passage really about?');
    expect(given.proposalPolicy).toBe('allow');
  });

  it('a standalone "yes", with no invitation before it, is ordinary talk and stays discussion only', () => {
    for (const yes of ['yes', 'Yes please', 'go ahead']) {
      expect(ordinaryTalkOptions({ ...ordinary }, yes)?.proposalPolicy).toBe('reply_only');
      expect(ordinaryTalkOptions({ ...ordinary }, yes, false)?.proposalPolicy).toBe('reply_only');
    }
  });
});
