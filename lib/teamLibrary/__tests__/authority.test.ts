import { describe, expect, it } from '@jest/globals';

import { AUTHORITY_STATES, checkAuthorityChange, DEFAULT_AUTHORITY_STATE } from '../authority';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

describe('Team Library authority rules', () => {
  it('starts every import as working', () => {
    expect(DEFAULT_AUTHORITY_STATE).toBe('working');
    expect(AUTHORITY_STATES).toHaveLength(6);
  });

  it('refuses an unknown state', () => {
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'canonical' })).toEqual({ ok: false, reason: 'invalid_state' });
  });

  it.each(['foundational', 'current', 'superseded'])('reserves %s for a founder', (state) => {
    expect(checkAuthorityChange({ actorRole: 'operations', sourceId: A, nextState: state, supersededById: B, successor: { id: B, authority_state: 'current' } }))
      .toEqual({ ok: false, reason: 'not_permitted' });
  });

  it.each(['working', 'exploratory', 'historical'])('lets a non-founder role set %s (WU-2 groundwork)', (state) => {
    expect(checkAuthorityChange({ actorRole: 'operations', sourceId: A, nextState: state }).ok).toBe(true);
  });

  it.each(['foundational', 'current', 'superseded'])('reserves leaving %s for a founder (no demotion by a team role)', (from) => {
    expect(checkAuthorityChange({ actorRole: 'operations', sourceId: A, currentState: from, nextState: 'working' }))
      .toEqual({ ok: false, reason: 'not_permitted' });
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, currentState: from, nextState: 'working' }).ok).toBe(true);
  });

  it('requires a successor for superseded', () => {
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'superseded' })).toEqual({ ok: false, reason: 'successor_required' });
  });

  it('refuses a self-successor, a missing successor and a superseded successor', () => {
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'superseded', supersededById: A, successor: { id: A, authority_state: 'current' } }))
      .toEqual({ ok: false, reason: 'successor_is_self' });
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'superseded', supersededById: B, successor: null }))
      .toEqual({ ok: false, reason: 'successor_missing' });
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'superseded', supersededById: B, successor: { id: B, authority_state: 'superseded' } }))
      .toEqual({ ok: false, reason: 'successor_superseded' });
  });

  it('refuses a successor on any state other than superseded', () => {
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'current', supersededById: B }))
      .toEqual({ ok: false, reason: 'successor_not_allowed' });
  });

  it('allows a founder to supersede with a live successor, and moving out clears it', () => {
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'superseded', supersededById: B, successor: { id: B, authority_state: 'current' } }))
      .toEqual({ ok: true, state: 'superseded', supersededById: B });
    expect(checkAuthorityChange({ actorRole: 'founder', sourceId: A, nextState: 'historical' }))
      .toEqual({ ok: true, state: 'historical', supersededById: null });
  });
});
