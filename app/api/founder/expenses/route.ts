export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { requireFounder } from '@/lib/founder/founderAuth';
import { listExpenses, createExpense } from '@/lib/founder/expenses';
import { validateExpense, summarizeExpenses, isValidMonth, type ExpenseInput } from '@/lib/founder/expenseLogic';

/** First day of the month twelve months before `month` (YYYY-MM), as YYYY-MM-DD. */
function twelveMonthsBefore(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - 11, 1));
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  // Founder authorization is enforced HERE, not only in middleware (see lib/founder/founderAuth).
  const __auth = await requireFounder();
  if (!__auth.ok) {
    return NextResponse.json({ error: __auth.error }, { status: __auth.status });
  }
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ error: 'Not available in static build' }, { status: 501 });
  }

  const url = new URL(req.url);
  const month = url.searchParams.get('month') || new Date().toISOString().slice(0, 7);
  if (!isValidMonth(month)) {
    return NextResponse.json({ error: 'month must look like 2026-11' }, { status: 400 });
  }

  try {
    const expenses = await listExpenses(twelveMonthsBefore(month));
    const inRange = expenses.filter((e) => e.incurred_on.slice(0, 7) <= month);
    return NextResponse.json({ month, expenses: inRange, summary: summarizeExpenses(inRange, month) });
  } catch (err) {
    console.error('[founder/expenses] GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch expenses' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  // Founder authorization is enforced HERE, not only in middleware (see lib/founder/founderAuth).
  const __auth = await requireFounder();
  if (!__auth.ok) {
    return NextResponse.json({ error: __auth.error }, { status: __auth.status });
  }
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ error: 'Not available in static build' }, { status: 501 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'body must be JSON' }, { status: 400 });
  }
  const v = validateExpense(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });

  try {
    const expense = await createExpense(v.value as ExpenseInput);
    return NextResponse.json({ expense }, { status: 201 });
  } catch (err) {
    console.error('[founder/expenses] POST error:', err);
    return NextResponse.json({ error: 'Failed to save expense' }, { status: 500 });
  }
}
