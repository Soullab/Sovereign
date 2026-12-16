import {
  validateExpense, dollarsToCents, summarizeExpenses, containsCardNumber, isValidMonth, type OpsExpense,
} from '../expenseLogic';

const base = { incurred_on: '2026-11-02', vendor: 'Anthropic', amount_cents: 21270 };

function row(over: Partial<OpsExpense>): OpsExpense {
  return {
    id: Math.random().toString(36).slice(2), incurred_on: '2026-11-02', vendor: 'Anthropic', description: null,
    category: 'ai_subscription', amount_cents: 0, currency: 'USD', recurrence: 'one_off', status: 'paid',
    source: null, reference: null, metadata: {}, deleted_at: null, created_at: '', updated_at: '', ...over,
  };
}

describe('validateExpense', () => {
  it('accepts a minimal valid expense', () => {
    const r = validateExpense(base);
    expect(r).toEqual({ ok: true, value: { incurred_on: '2026-11-02', vendor: 'Anthropic', amount_cents: 21270 } });
  });

  it('requires date, vendor and a whole-cent amount on create', () => {
    expect(validateExpense({ ...base, incurred_on: '2026-02-30' }).ok).toBe(false);
    expect(validateExpense({ ...base, vendor: '   ' }).ok).toBe(false);
    expect(validateExpense({ ...base, amount_cents: 12.5 }).ok).toBe(false);
    expect(validateExpense({ ...base, amount_cents: -1 }).ok).toBe(false);
  });

  it('refuses anything that looks like a card number in free text', () => {
    for (const field of ['vendor', 'description', 'source', 'reference']) {
      const r = validateExpense({ ...base, [field]: 'paid with 4242 4242 4242 4242' });
      expect(r.ok).toBe(false);
    }
    expect(validateExpense({ ...base, reference: '455A27E6-0044' }).ok).toBe(true);
  });

  it('allows long invoice or order numbers that are not card numbers', () => {
    expect(containsCardNumber('4242-4242-4242-4242')).toBe(true);
    expect(containsCardNumber('Order 20261129123457')).toBe(false); // fails the card checksum
    expect(validateExpense({ ...base, reference: 'Order 20261129123457' }).ok).toBe(true);
  });

  it('refuses impossible dates and months', () => {
    expect(validateExpense({ ...base, incurred_on: '0000-01-01' }).ok).toBe(false);
    expect(isValidMonth('2026-11')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-00')).toBe(false);
  });

  it('rejects values outside the allowed lists', () => {
    expect(validateExpense({ ...base, category: 'travel' }).ok).toBe(false);
    expect(validateExpense({ ...base, status: 'pending' }).ok).toBe(false);
    expect(validateExpense({ ...base, currency: 'usd' }).ok).toBe(false);
  });

  it('allows partial updates without the create-only fields', () => {
    expect(validateExpense({ status: 'failed' }, true)).toEqual({ ok: true, value: { status: 'failed' } });
    expect(validateExpense({}, true)).toEqual({ ok: true, value: {} });
  });
});

describe('dollarsToCents', () => {
  it('converts typed dollar amounts exactly', () => {
    expect(dollarsToCents('212.70')).toBe(21270);
    expect(dollarsToCents('$1,234.5')).toBe(123450);
    expect(dollarsToCents('0.16')).toBe(16);
    expect(dollarsToCents('48')).toBe(4800);
  });
  it('refuses anything that is not an amount', () => {
    expect(dollarsToCents('12.345')).toBeNull();
    expect(dollarsToCents('abc')).toBeNull();
    expect(dollarsToCents('')).toBeNull();
    expect(dollarsToCents('1,2,3')).toBeNull();
  });
});

describe('summarizeExpenses', () => {
  const rows = [
    row({ incurred_on: '2026-11-02', vendor: 'Anthropic', amount_cents: 21270, recurrence: 'monthly' }),
    row({ incurred_on: '2026-11-09', vendor: 'Anthropic', category: 'ai_subscription', amount_cents: 9588, description: 'extra usage' }),
    row({ incurred_on: '2026-11-23', vendor: 'Anthropic API', category: 'ai_api', amount_cents: 3146 }),
    row({ incurred_on: '2026-10-02', vendor: 'GitHub', category: 'software', amount_cents: 4800, recurrence: 'yearly' }),
    row({ incurred_on: '2026-10-02', vendor: 'Anthropic', amount_cents: 21270, recurrence: 'monthly' }),
    row({ incurred_on: '2026-11-15', vendor: 'Vercel', category: 'hosting', amount_cents: 2000, status: 'failed', recurrence: 'monthly' }),
    row({ incurred_on: '2026-11-20', vendor: 'Gone', amount_cents: 99999, deleted_at: '2026-11-21' }),
  ];
  const s = summarizeExpenses(rows, '2026-11');

  it('counts only paid, non-deleted spend in the month', () => {
    expect(s.month_paid_cents).toBe(21270 + 9588 + 3146);
  });
  it('totals each month in order', () => {
    expect(s.months).toEqual([
      { month: '2026-10', paid_cents: 4800 + 21270 },
      { month: '2026-11', paid_cents: 21270 + 9588 + 3146 },
    ]);
  });
  it('breaks the month down by category, largest first', () => {
    expect(s.by_category).toEqual([
      { category: 'ai_subscription', paid_cents: 21270 + 9588 },
      { category: 'ai_api', paid_cents: 3146 },
    ]);
  });
  it('counts recurring commitments once per vendor, yearly spread over 12 months', () => {
    // Anthropic monthly (latest) + GitHub yearly / 12 + Vercel monthly (failed still a commitment)
    expect(s.recurring_monthly_cents).toBe(21270 + 400 + 2000);
  });
  it('reports failed payments', () => {
    expect(s.failed_count).toBe(1);
  });
});
