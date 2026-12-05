/**
 * A fresh install must not be greeted as a returning member.
 *
 * Witnessed 2026-12-04 in the iOS Simulator: a newly installed app opened on
 * "Welcome back to Soullab". The only key in localStorage was the guest record
 * SubscriptionProvider writes for every visitor. See lib/entry/priorMaiaData.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasPriorMaiaData } from '../lib/entry/priorMaiaData';

// The exact value read back from the fresh-install simulator.
const GUEST_SEED = JSON.stringify({
  id: 'guest',
  name: 'Friend',
  subscription: { status: 'explorer', tier: 'explorer', features: [] },
  createdAt: '2026-12-04T14:05:33.863Z',
  lastActive: '2026-12-04T14:05:33.863Z',
});

describe('hasPriorMaiaData', () => {
  it('is false for empty storage', () => {
    expect(hasPriorMaiaData({})).toBe(false);
  });

  it('is false when the only key is the guest subscription seed', () => {
    expect(hasPriorMaiaData({ maia_user_subscription: GUEST_SEED })).toBe(false);
  });

  it('ignores keys that carry none of the markers', () => {
    expect(hasPriorMaiaData({ theme: 'dark', maia_user_subscription: GUEST_SEED })).toBe(false);
  });

  it.each([
    ['beta_user', '{"id":"m1"}'],
    ['explorerId', 'returning_user'],
    ['explorerName', 'Returning User'],
    ['betaOnboardingComplete', 'true'],
    ['maiaPermanentUser', '1'],
    ['betaUserId', 'm1'],
    ['maia_conversation_draft', 'hello'],
  ])('is true when %s is present beside the guest seed', (key, value) => {
    expect(hasPriorMaiaData({ maia_user_subscription: GUEST_SEED, [key]: value })).toBe(true);
  });

  it('counts a subscription record that belongs to someone', () => {
    const member = JSON.stringify({ id: 'm1', name: 'Ada' });
    expect(hasPriorMaiaData({ maia_user_subscription: member })).toBe(true);
  });

  it('counts a subscription record it cannot read', () => {
    expect(hasPriorMaiaData({ maia_user_subscription: '{not json' })).toBe(true);
  });
});

describe('the seed this guards against', () => {
  // If the provider stops writing this record, or writes it under another id,
  // the exclusion above no longer describes anything real.
  it('is still what SubscriptionProvider writes for a new visitor', () => {
    const source = readFileSync(join(__dirname, '..', 'hooks', 'useSubscription.tsx'), 'utf8');
    expect(source).toMatch(/id:\s*'guest'/);
    expect(source).toMatch(/localStorage\.setItem\('maia_user_subscription', JSON\.stringify\(defaultUser\)\)/);
  });

  it('is what /enter consults', () => {
    const source = readFileSync(join(__dirname, '..', 'app', 'enter', 'page.tsx'), 'utf8');
    expect(source).toMatch(/hasPriorMaiaData\(snapshotStorage\(localStorage\)\)/);
  });
});
