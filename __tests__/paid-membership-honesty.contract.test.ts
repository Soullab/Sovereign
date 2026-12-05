/**
 * #1985 LA-02 · Paid-membership honesty contract (source-structural).
 *
 * Every recurring subscribe button carries a renewal line beside it; a member can reach
 * "Manage or cancel subscription" from the membership page; the Terms state billing,
 * renewal, cancellation and refunds; the portal route is mapped as member-only.
 */
import { readFileSync } from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('paid-membership honesty', () => {
  const membership = read('app/maia/membership/page.tsx');
  const patrons = read('app/patrons/page.tsx');
  const terms = read('app/terms/page.tsx');
  const matrix = read('config/accessMatrix.ts');

  it('membership: renewal line beside each paid subscribe button', () => {
    expect(membership).toContain('data-renewal-terms');
    expect(membership).toMatch(/Renews automatically at \{priceLabel\(tier\)\} every \{interval === 'year' \? 'year' : 'month'\} until you cancel\./);
    // Sits in the same CTA block as the button (before the features list).
    const button = membership.indexOf('onClick={() => handleSelect(');
    const line = membership.indexOf('data-renewal-terms');
    const features = membership.indexOf('{/* Features */}');
    expect(button).toBeGreaterThan(-1);
    expect(line).toBeGreaterThan(button);
    expect(line).toBeLessThan(features);
  });

  it('membership: manage or cancel is reachable and session-bound', () => {
    expect(membership).toContain('data-manage-subscription');
    expect(membership).toContain('Manage or cancel subscription');
    expect(membership).toContain("apiFetch('/api/stripe/portal', { method: 'POST' })");
    // The client names no account: no body is sent to the portal route.
    expect(membership).not.toMatch(/\/api\/stripe\/portal'[^)]*body/);
  });

  it('patrons: renewal line and a real cancellation path beside the join button', () => {
    expect(patrons).toContain('data-renewal-terms');
    expect(patrons).toMatch(/Renews automatically at \$\$\{sliderAmount \* 10\} every year until you cancel\./);
    expect(patrons).toMatch(/Renews automatically at \$\$\{sliderAmount\} every month until you cancel\./);
    // "Cancel anytime" with no stated way to cancel must not return.
    expect(patrons).not.toContain('Secure payment via Stripe · Cancel anytime');
    expect(patrons).toContain('To cancel, write to');
  });

  it('terms: billing, renewal, cancellation and refunds section', () => {
    expect(terms).toContain('id="billing"');
    for (const s of ['Automatic renewal.', 'How to cancel.', 'What cancelling does.', 'Refunds.', 'One-time gifts']) {
      expect(terms).toContain(s);
    }
    // Prices stated in Terms match the membership page (JSX may wrap lines).
    const flat = terms.replace(/\s+/g, ' ');
    expect(flat).toContain('$12 a month or $120 a year');
    expect(flat).toContain('$35 a month or $350 a year');
    expect(membership).toMatch(/monthly: 12,\s*\n\s*annual: 120,/);
    expect(membership).toMatch(/monthly: 35,\s*\n\s*annual: 350,/);
  });

  it('access matrix: portal is member-only, POST only', () => {
    expect(matrix).toMatch(/exact: '\/api\/stripe\/portal', methods: \['POST'\], minTier: 'free'/);
  });

  it('portal route: customer from the session member row, never the body', () => {
    const route = read('app/api/stripe/portal/route.ts');
    expect(route).toContain('await getMemberIdFromRequest(request)');
    expect(route).toContain("'SELECT stripe_customer_id FROM members WHERE id = $1'");
    expect(route).not.toContain('request.json()');
    expect(route).toContain('return_url: `${request.nextUrl.origin}/maia/membership`');
  });
});
