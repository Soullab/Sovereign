'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CATEGORY_LABELS, EXPENSE_CATEGORIES, EXPENSE_RECURRENCES, EXPENSE_STATUSES,
  dollarsToCents, formatCents,
  type ExpenseCategory, type ExpenseRecurrence, type ExpenseStatus, type ExpenseSummary, type OpsExpense,
} from '@/lib/founder/expenseLogic';

const RECURRENCE_LABELS: Record<ExpenseRecurrence, string> = { one_off: 'One-off', monthly: 'Monthly', yearly: 'Yearly' };
const STATUS_LABELS: Record<ExpenseStatus, string> = { paid: 'Paid', failed: 'Failed', refunded: 'Refunded', expected: 'Expected' };

function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// Local calendar date, not UTC: in a US evening UTC is already tomorrow.
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function ExpensesPage() {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [expenses, setExpenses] = useState<OpsExpense[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    incurred_on: today(), vendor: '', amount: '', category: 'other' as ExpenseCategory,
    recurrence: 'one_off' as ExpenseRecurrence, status: 'paid' as ExpenseStatus, description: '', source: '', reference: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/founder/expenses?month=${month}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Could not load expenses');
        if (cancelled) return;
        setExpenses(d.expenses || []);
        setSummary(d.summary || null);
        setLoadError(null);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        // Never leave another month's figures on screen under this month's label.
        setExpenses([]);
        setSummary(null);
        setLoadError(e.message);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [month, reloadKey]);

  const reload = useCallback(() => { setLoading(true); setLoadError(null); setReloadKey((k) => k + 1); }, []);
  const changeMonth = (m: string) => { if (m && m !== month) { setLoading(true); setMonth(m); } };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const cents = dollarsToCents(form.amount);
    if (cents === null) { setFormError('Enter the amount as dollars, like 212.70'); return; }
    setSaving(true);
    try {
      const r = await fetch('/api/founder/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incurred_on: form.incurred_on, vendor: form.vendor, amount_cents: cents, category: form.category,
          recurrence: form.recurrence, status: form.status,
          description: form.description || undefined, source: form.source || undefined, reference: form.reference || undefined,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not save');
      setForm((f) => ({ ...f, vendor: '', amount: '', description: '', reference: '' }));
      setShowForm(false);
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const r = await fetch(`/api/founder/expenses/${id}`, { method: 'DELETE' });
    setConfirmDelete(null);
    if (r.ok) reload();
    else setLoadError('Could not delete that expense');
  }

  const monthRows = expenses.filter((e) => e.incurred_on.startsWith(month));
  const maxMonth = Math.max(1, ...(summary?.months.map((m) => m.paid_cents) ?? [1]));
  const input = 'w-full rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] px-3 py-2 text-sm text-[var(--sl-text-primary)]';
  const label = 'block text-xs font-medium text-[var(--sl-text-secondary)] mb-1';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--sl-text-primary)]">Expenses</h1>
          <p className="text-sm text-[var(--sl-text-muted)]">What Soullab pays for, month by month</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="exp-month" className="sr-only">Month</label>
          <input id="exp-month" type="month" value={month} onChange={(e) => changeMonth(e.target.value)} className={input + ' w-auto'} />
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--sl-accent-admin)] text-white text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            Add expense
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={save} className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div><label className={label} htmlFor="exp-date">Date</label>
            <input id="exp-date" type="date" required value={form.incurred_on} onChange={(e) => setForm({ ...form, incurred_on: e.target.value })} className={input} /></div>
          <div><label className={label} htmlFor="exp-vendor">Vendor</label>
            <input id="exp-vendor" required maxLength={120} value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} placeholder="Anthropic" className={input} /></div>
          <div><label className={label} htmlFor="exp-amount">Amount (USD)</label>
            <input id="exp-amount" required inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="212.70" className={input} /></div>
          <div><label className={label} htmlFor="exp-category">Category</label>
            <select id="exp-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })} className={input}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select></div>
          <div><label className={label} htmlFor="exp-recurrence">Repeats</label>
            <select id="exp-recurrence" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value as ExpenseRecurrence })} className={input}>
              {EXPENSE_RECURRENCES.map((r) => <option key={r} value={r}>{RECURRENCE_LABELS[r]}</option>)}
            </select></div>
          <div><label className={label} htmlFor="exp-status">Status</label>
            <select id="exp-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ExpenseStatus })} className={input}>
              {EXPENSE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select></div>
          <div><label className={label} htmlFor="exp-source">Where it came from</label>
            <input id="exp-source" maxLength={200} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="claude.ai invoice" className={input} /></div>
          <div><label className={label} htmlFor="exp-reference">Invoice or receipt number</label>
            <input id="exp-reference" maxLength={120} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} className={input} /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className={label} htmlFor="exp-description">Note</label>
            <input id="exp-description" maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={input} /></div>
          <div className="flex items-end gap-2">
            <button type="submit" disabled={saving} className="px-3 py-2 rounded-lg bg-[var(--sl-accent-admin)] text-white text-sm font-medium disabled:opacity-60">
              {saving ? 'Saving…' : 'Save expense'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="px-3 py-2 rounded-lg text-sm text-[var(--sl-text-muted)]">Cancel</button>
          </div>
          <p className="sm:col-span-2 lg:col-span-4 text-xs text-[var(--sl-text-muted)]">Never enter card numbers or bank details. An invoice number is enough.</p>
          {formError && <p role="alert" className="sm:col-span-2 lg:col-span-4 text-sm text-[var(--sl-state-error)]">{formError}</p>}
        </form>
      )}

      {loadError && <p role="alert" className="text-sm text-[var(--sl-state-error)]">{loadError}</p>}

      {loading ? (
        <p className="text-sm text-[var(--sl-text-muted)]">Loading expenses…</p>
      ) : summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Stat label={`Paid in ${monthLabel(month)}`} value={formatCents(summary.month_paid_cents)} />
            <Stat label="Recurring, per month" value={formatCents(summary.recurring_monthly_cents)} hint="Monthly items plus yearly items divided by 12" />
            <Stat
              label="Failed payments"
              value={String(summary.failed_count)}
              hint={summary.failed_count ? 'A failed payment can mean a service is about to stop' : 'None recorded'}
              tone={summary.failed_count ? 'warn' : undefined}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4">
              <h2 className="text-sm font-semibold text-[var(--sl-text-primary)] mb-3">Paid each month</h2>
              {summary.months.length === 0 ? (
                <p className="text-sm text-[var(--sl-text-muted)]">No paid expenses yet. Use Add expense to record the first one.</p>
              ) : (
                <ul className="space-y-2">
                  {summary.months.map((m) => (
                    <li key={m.month} className="grid grid-cols-[5.5rem_1fr_6rem] items-center gap-2 text-sm">
                      <span className="text-[var(--sl-text-secondary)]">{monthLabel(m.month)}</span>
                      <span className="h-2 rounded bg-[var(--sl-bg-elevated)]">
                        <span className="block h-2 rounded bg-[var(--sl-accent-admin)]" style={{ width: `${Math.max(2, (m.paid_cents / maxMonth) * 100)}%` }} />
                      </span>
                      <span className="text-right tabular-nums text-[var(--sl-text-primary)]">{formatCents(m.paid_cents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4">
              <h2 className="text-sm font-semibold text-[var(--sl-text-primary)] mb-3">{monthLabel(month)} by category</h2>
              {summary.by_category.length === 0 ? (
                <p className="text-sm text-[var(--sl-text-muted)]">Nothing paid in this month yet.</p>
              ) : (
                <ul className="space-y-2">
                  {summary.by_category.map((c) => (
                    <li key={c.category} className="flex justify-between text-sm">
                      <span className="text-[var(--sl-text-secondary)]">{CATEGORY_LABELS[c.category]}</span>
                      <span className="tabular-nums text-[var(--sl-text-primary)]">{formatCents(c.paid_cents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4">
            <h2 className="text-sm font-semibold text-[var(--sl-text-primary)] mb-3">Entries in {monthLabel(month)}</h2>
            {monthRows.length === 0 ? (
              <p className="text-sm text-[var(--sl-text-muted)]">No entries for this month.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[var(--sl-text-muted)]">
                      <th className="py-2 pr-3 font-medium">Date</th>
                      <th className="py-2 pr-3 font-medium">Vendor</th>
                      <th className="py-2 pr-3 font-medium">Category</th>
                      <th className="py-2 pr-3 font-medium">Repeats</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium text-right">Amount</th>
                      <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthRows.map((e) => (
                      <tr key={e.id} className="border-t border-[var(--sl-border-subtle)] align-top">
                        <td className="py-2 pr-3 whitespace-nowrap text-[var(--sl-text-secondary)]">{e.incurred_on}</td>
                        <td className="py-2 pr-3 text-[var(--sl-text-primary)]">
                          {e.vendor}
                          {(e.description || e.source) && (
                            <span className="block text-xs text-[var(--sl-text-muted)]">{[e.description, e.source].filter(Boolean).join(' · ')}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-[var(--sl-text-secondary)]">{CATEGORY_LABELS[e.category]}</td>
                        <td className="py-2 pr-3 text-[var(--sl-text-secondary)]">{RECURRENCE_LABELS[e.recurrence]}</td>
                        <td className="py-2 pr-3">
                          <span className={e.status === 'failed' ? 'text-[var(--sl-state-error)]' : 'text-[var(--sl-text-secondary)]'}>{STATUS_LABELS[e.status]}</span>
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-[var(--sl-text-primary)]">{formatCents(e.amount_cents, e.currency)}</td>
                        <td className="py-2 text-right whitespace-nowrap">
                          {confirmDelete === e.id ? (
                            <span className="text-xs">
                              <button type="button" aria-label={`Confirm delete ${e.vendor} on ${e.incurred_on}`} onClick={() => remove(e.id)} className="text-[var(--sl-state-error)] mr-2">Delete</button>
                              <button type="button" aria-label={`Keep ${e.vendor} on ${e.incurred_on}`} onClick={() => setConfirmDelete(null)} className="text-[var(--sl-text-muted)]">Keep</button>
                            </span>
                          ) : (
                            <button type="button" aria-label={`Delete ${e.vendor} on ${e.incurred_on}`} onClick={() => setConfirmDelete(e.id)} className="text-[var(--sl-text-muted)] hover:text-[var(--sl-state-error)]">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warn' }) {
  return (
    <div className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4">
      <p className="text-xs text-[var(--sl-text-muted)]">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums mt-1 ${tone === 'warn' ? 'text-[var(--sl-state-error)]' : 'text-[var(--sl-text-primary)]'}`}>{value}</p>
      {hint && <p className="text-xs text-[var(--sl-text-muted)] mt-1">{hint}</p>}
    </div>
  );
}
