/**
 * Checkout return addresses come from configuration only (#1819).
 */
import { checkoutReturnOrigin, DEFAULT_RETURN_ORIGIN } from '@/lib/stripe/returnOrigin';

describe('checkoutReturnOrigin', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('uses the fixed public origin when APP_URL is unset or blank', () => {
    expect(DEFAULT_RETURN_ORIGIN).toBe('https://soullab.life');
    expect(checkoutReturnOrigin({})).toBe('https://soullab.life');
    expect(checkoutReturnOrigin({ APP_URL: '   ' })).toBe('https://soullab.life');
  });

  it('uses the origin of a configured APP_URL, without path or trailing slash', () => {
    expect(checkoutReturnOrigin({ APP_URL: 'https://soullab.life/' })).toBe('https://soullab.life');
    expect(checkoutReturnOrigin({ APP_URL: 'https://staging.soullab.life/app' })).toBe('https://staging.soullab.life');
    expect(checkoutReturnOrigin({ APP_URL: 'http://localhost:3000' })).toBe('http://localhost:3000');
  });

  it.each(['not a url', 'javascript:alert(1)', 'ftp://soullab.life', '//soullab.life'])(
    'falls back to the fixed origin for an unusable APP_URL (%p)',
    (value) => {
      expect(checkoutReturnOrigin({ APP_URL: value })).toBe('https://soullab.life');
    },
  );
});
