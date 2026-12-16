import { shouldEnterEmergency } from '../emergencyMode';
import type { SystemHealth } from '../system-health-monitor';

const health = (statuses: Array<'online' | 'offline' | 'slow'>, swActive = true, cacheReady = true): SystemHealth =>
  ({
    timestamp: 0,
    endpoints: statuses.map((status, i) => ({ url: `/e${i}`, status, responseTime: 0, lastCheck: 0, consecutiveFailures: 0 })),
    serviceWorker: { active: swActive, offlineResponsesReady: cacheReady },
    webSocket: {},
    storage: {},
    overall: 'healthy',
  }) as unknown as SystemHealth;

describe('shouldEnterEmergency', () => {
  it('stays quiet when the server answers', () => {
    expect(shouldEnterEmergency(health(['online']), 0.4)).toBe(false);
  });
  it('treats a slow answer as reachable', () => {
    expect(shouldEnterEmergency(health(['slow']), 0.4)).toBe(false);
  });
  it('ignores a missing service worker and an empty offline cache', () => {
    expect(shouldEnterEmergency(health(['online'], false, false), 0.4)).toBe(false);
  });
  it('stays quiet before any check has run', () => {
    expect(shouldEnterEmergency(health([]), 0.4)).toBe(false);
  });
  it('shows when the server cannot be reached', () => {
    expect(shouldEnterEmergency(health(['offline']), 0.4)).toBe(true);
  });
});
