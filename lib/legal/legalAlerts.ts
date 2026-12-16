/**
 * Alerts computed from the legal-regulatory registry. Pure: no I/O.
 * The founder sees them at the top of /admin/legal.
 */
import type { Gap, HumanAction, Obligation } from './obligationsRegistry';

export type AlertLevel = 'critical' | 'warning' | 'info';

export interface LegalAlert {
  level: AlertLevel;
  itemId: string;
  message: string;
}

const DAY = 86_400_000;

function daysUntil(iso: string, now: Date): number {
  return Math.ceil((Date.parse(iso + 'T23:59:59Z') - now.getTime()) / DAY);
}

const OPEN = (state: string) => state !== 'DONE' && state !== 'PROHIBITED';

export function computeLegalAlerts(
  input: { obligations: Obligation[]; gaps: Gap[]; humanActions: HumanAction[] },
  now: Date,
  staleAfterDays = 7,
): LegalAlert[] {
  const alerts: LegalAlert[] = [];

  for (const o of input.obligations) {
    if (!o.effective) continue;
    const d = daysUntil(o.effective, now);
    if (d >= 0 && d <= 45) {
      alerts.push({ level: d <= 14 ? 'critical' : 'warning', itemId: o.id, message: `${o.title} takes effect in ${d} day${d === 1 ? '' : 's'} (${o.effective}).` });
    }
  }

  for (const g of input.gaps) {
    if (!OPEN(g.state)) continue;
    if (g.due) {
      const d = daysUntil(g.due, now);
      if (d < 0) alerts.push({ level: 'critical', itemId: g.id, message: `${g.id} is overdue by ${-d} day${d === -1 ? '' : 's'}: ${g.nextStep}.` });
      else if (d <= 7) alerts.push({ level: g.severity === 'critical' ? 'critical' : 'warning', itemId: g.id, message: `${g.id} is due in ${d} day${d === 1 ? '' : 's'}: ${g.nextStep}.` });
    }
    const age = Math.floor((now.getTime() - Date.parse(g.lastVerified + 'T00:00:00Z')) / DAY);
    if (age > staleAfterDays) {
      alerts.push({ level: 'info', itemId: g.id, message: `${g.id} was last verified ${age} days ago; re-check its state.` });
    }
  }

  for (const h of input.humanActions) {
    if (!OPEN(h.state) || !h.due) continue;
    const d = daysUntil(h.due, now);
    if (d < 0) alerts.push({ level: 'critical', itemId: h.id, message: `Your action “${h.title}” is overdue; it blocks ${h.unblocks.length} item(s).` });
    else if (d <= 3) alerts.push({ level: 'warning', itemId: h.id, message: `Your action “${h.title}” is due in ${d} day${d === 1 ? '' : 's'}; it blocks ${h.unblocks.length} item(s).` });
  }

  const order: Record<AlertLevel, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}
