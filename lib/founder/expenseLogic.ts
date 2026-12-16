// MAIA Ops — founder expense ledger: types, validation and totals.
// Pure functions only (no database), so the arithmetic and the input rules are testable.

export const EXPENSE_CATEGORIES = [
  'ai_subscription', 'ai_api', 'hosting', 'software', 'domains', 'app_store', 'services', 'other',
] as const;
export const EXPENSE_RECURRENCES = ['one_off', 'monthly', 'yearly'] as const;
export const EXPENSE_STATUSES = ['paid', 'failed', 'refunded', 'expected'] as const;

export type ExpenseCategory = typeof EXPENSE_CATEGORIES[number];
export type ExpenseRecurrence = typeof EXPENSE_RECURRENCES[number];
export type ExpenseStatus = typeof EXPENSE_STATUSES[number];

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ai_subscription: 'AI subscriptions',
  ai_api: 'AI usage (API)',
  hosting: 'Hosting and databases',
  software: 'Software',
  domains: 'Domains',
  app_store: 'App stores',
  services: 'Services',
  other: 'Other',
};

export interface OpsExpense {
  id: string;
  incurred_on: string; // YYYY-MM-DD
  vendor: string;
  description: string | null;
  category: ExpenseCategory;
  amount_cents: number;
  currency: string;
  recurrence: ExpenseRecurrence;
  status: ExpenseStatus;
  source: string | null;
  reference: string | null;
  metadata: Record<string, unknown>;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseInput {
  incurred_on: string;
  vendor: string;
  description?: string | null;
  category?: ExpenseCategory;
  amount_cents: number;
  currency?: string;
  recurrence?: ExpenseRecurrence;
  status?: ExpenseStatus;
  source?: string | null;
  reference?: string | null;
}

export type ExpenseUpdate = Partial<ExpenseInput>;

// Card numbers must never be stored. A run of 13-19 digits (spaces or dashes allowed) that
// also passes the Luhn checksum, as every payment card number does, is refused. Long invoice
// or order numbers that fail the checksum are allowed.
const DIGIT_RUN = /\d(?:[ -]?\d){12,18}/g;

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export function containsCardNumber(text: string): boolean {
  for (const m of text.matchAll(DIGIT_RUN)) {
    const digits = m[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) return true;
  }
  return false;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const year = Number(s.slice(0, 4));
  if (year < 2000 || year > 2100) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** True for a real calendar month written YYYY-MM between 2000 and 2100. */
export function isValidMonth(s: string): boolean {
  return /^\d{4}-\d{2}$/.test(s) && isValidDate(`${s}-01`);
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function checkText(name: string, v: unknown, max: number, required: boolean): Result<string | null> {
  if (v === undefined || v === null || v === '') {
    return required ? { ok: false, error: `${name} is required` } : { ok: true, value: null };
  }
  if (typeof v !== 'string') return { ok: false, error: `${name} must be text` };
  const t = v.trim();
  if (required && !t) return { ok: false, error: `${name} is required` };
  if (t.length > max) return { ok: false, error: `${name} must be ${max} characters or fewer` };
  if (containsCardNumber(t)) return { ok: false, error: `${name} looks like it contains a card number; leave card details out` };
  return { ok: true, value: t || null };
}

function checkEnum<T extends string>(name: string, v: unknown, allowed: readonly T[]): Result<T | undefined> {
  if (v === undefined) return { ok: true, value: undefined };
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return { ok: true, value: v as T };
  return { ok: false, error: `${name} must be one of: ${allowed.join(', ')}` };
}

/** Validate a create (partial=false) or update (partial=true) body. Unknown fields are ignored. */
export function validateExpense(body: unknown, partial = false): Result<ExpenseUpdate> {
  if (!body || typeof body !== 'object') return { ok: false, error: 'body must be an object' };
  const b = body as Record<string, unknown>;
  const out: ExpenseUpdate = {};

  if (!partial || b.incurred_on !== undefined) {
    if (typeof b.incurred_on !== 'string' || !isValidDate(b.incurred_on)) {
      return { ok: false, error: 'incurred_on must be a date like 2026-11-29' };
    }
    out.incurred_on = b.incurred_on;
  }
  if (!partial || b.amount_cents !== undefined) {
    const a = b.amount_cents;
    if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a > 100_000_000) {
      return { ok: false, error: 'amount_cents must be a whole number of cents from 0 to 100000000' };
    }
    out.amount_cents = a;
  }
  if (!partial || b.vendor !== undefined) {
    const v = checkText('vendor', b.vendor, 120, true);
    if (!v.ok) return v;
    out.vendor = v.value as string;
  }
  for (const [key, max] of [['description', 500], ['source', 200], ['reference', 120]] as const) {
    if (b[key] !== undefined) {
      const v = checkText(key, b[key], max, false);
      if (!v.ok) return v;
      out[key] = v.value;
    }
  }
  const cat = checkEnum('category', b.category, EXPENSE_CATEGORIES);
  if (!cat.ok) return cat;
  if (cat.value) out.category = cat.value;
  const rec = checkEnum('recurrence', b.recurrence, EXPENSE_RECURRENCES);
  if (!rec.ok) return rec;
  if (rec.value) out.recurrence = rec.value;
  const st = checkEnum('status', b.status, EXPENSE_STATUSES);
  if (!st.ok) return st;
  if (st.value) out.status = st.value;
  if (b.currency !== undefined) {
    if (typeof b.currency !== 'string' || !/^[A-Z]{3}$/.test(b.currency)) {
      return { ok: false, error: 'currency must be a three-letter code like USD' };
    }
    out.currency = b.currency;
  }
  return { ok: true, value: out };
}

/** Parse a dollar amount typed by a person ("1,234.5", "$12") into whole cents, or null. */
export function dollarsToCents(input: string): number | null {
  const s = input.replace(/[$\s]/g, '');
  // Commas only as thousands separators ("1,234.50"), never anywhere else ("1,2,3").
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return null;
  const t = s.replace(/,/g, '');
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function formatCents(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

export interface ExpenseSummary {
  /** Paid spend per month, oldest first, e.g. { month: '2026-11', paid_cents: 34404 }. */
  months: { month: string; paid_cents: number }[];
  /** For the selected month: paid spend by category, largest first. */
  by_category: { category: ExpenseCategory; paid_cents: number }[];
  /** Paid spend in the selected month. */
  month_paid_cents: number;
  /** Recurring commitments as a monthly figure: monthly items + yearly items / 12, latest entry per vendor+category. */
  recurring_monthly_cents: number;
  /** Entries whose payment failed and that are not deleted. */
  failed_count: number;
}

/**
 * Recurring commitments: the latest monthly or yearly entry per vendor and category inside the
 * window the caller passes (the API passes 12 months), refunded entries excluded. A failed
 * payment still counts, because the service is still owed. There is no "cancelled" flag yet:
 * a cancelled subscription keeps counting until its last entry leaves the window.
 *
 * Totals are computed in USD cents over non-deleted rows. Only status 'paid' counts as spend;
 * 'failed', 'expected' and 'refunded' are reported separately or not at all.
 * Rows in another currency are left out of the totals (none are expected today).
 */
export function summarizeExpenses(rows: OpsExpense[], month: string): ExpenseSummary {
  const live = rows.filter((r) => !r.deleted_at && r.currency === 'USD');
  const paid = live.filter((r) => r.status === 'paid');

  const byMonth = new Map<string, number>();
  for (const r of paid) {
    const m = r.incurred_on.slice(0, 7);
    byMonth.set(m, (byMonth.get(m) ?? 0) + r.amount_cents);
  }
  const months = [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([m, c]) => ({ month: m, paid_cents: c }));

  const inMonth = paid.filter((r) => r.incurred_on.startsWith(month));
  const byCat = new Map<ExpenseCategory, number>();
  for (const r of inMonth) byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amount_cents);
  const by_category = [...byCat.entries()].map(([category, c]) => ({ category, paid_cents: c })).sort((a, b) => b.paid_cents - a.paid_cents);

  const latest = new Map<string, OpsExpense>();
  for (const r of live.filter((x) => x.recurrence !== 'one_off' && x.status !== 'refunded')) {
    const key = `${r.vendor.toLowerCase()}|${r.category}`;
    const prev = latest.get(key);
    if (!prev || r.incurred_on > prev.incurred_on) latest.set(key, r);
  }
  let recurring = 0;
  for (const r of latest.values()) recurring += r.recurrence === 'yearly' ? Math.round(r.amount_cents / 12) : r.amount_cents;

  return {
    months,
    by_category,
    month_paid_cents: inMonth.reduce((s, r) => s + r.amount_cents, 0),
    recurring_monthly_cents: recurring,
    failed_count: live.filter((r) => r.status === 'failed').length,
  };
}
