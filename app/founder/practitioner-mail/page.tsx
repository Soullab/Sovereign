'use client';

import { useCallback, useEffect, useState } from 'react';

interface Row {
  practitionerId: string;
  name: string;
  grantStatus: 'approved' | 'revoked' | 'not_approved';
  dailyLimit: number | null;
  sentLast24h: number;
  pendingScheduled: number;
}

export default function PractitionerMailPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [defaultLimit, setDefaultLimit] = useState(20);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/founder/practitioner-mail');
      if (!res.ok) { setError('Could not load.'); return; }
      const d = await res.json();
      setRows(d.practitioners ?? []);
      setDefaultLimit(d.defaultDailyLimit ?? 20);
    } catch { setError('Could not load.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (practitionerId: string, action: 'approve' | 'revoke') => {
    setBusy(practitionerId); setError(null);
    try {
      const raw = limits[practitionerId];
      const res = await fetch('/api/founder/practitioner-mail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ practitionerId, action, ...(action === 'approve' && raw ? { dailyLimit: Number(raw) } : {}) }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error || 'Update failed.');
      await load();
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--sl-text-primary)]">Practitioner email</h1>
        <p className="text-sm text-[var(--sl-text-muted)]">
          Approve each practitioner once; revoke any time. You see counts only — never recipients, subjects or messages.
        </p>
      </div>
      {error && <p className="text-sm text-[var(--sl-state-error)]">{error}</p>}
      {rows === null ? (
        <p className="text-sm text-[var(--sl-text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-[var(--sl-text-muted)]">No practitioners with scheduled sends, portraits or a grant yet.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.practitionerId} className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-[12rem]">
                <p className="font-medium text-[var(--sl-text-primary)]">{r.name}</p>
                <p className="text-xs text-[var(--sl-text-muted)]">
                  {r.grantStatus === 'approved' ? 'Approved' : r.grantStatus === 'revoked' ? 'Revoked' : 'Awaiting approval'}
                  {' · '}sent in last 24h: {r.sentLast24h}
                  {r.dailyLimit ? ` of ${r.dailyLimit}` : ''}
                  {' · '}waiting scheduled: {r.pendingScheduled}
                </p>
              </div>
              <label className="text-xs text-[var(--sl-text-muted)] flex items-center gap-2">
                Daily limit
                <input
                  type="number" min={1} max={500}
                  value={limits[r.practitionerId] ?? String(r.dailyLimit ?? defaultLimit)}
                  onChange={(e) => setLimits((l) => ({ ...l, [r.practitionerId]: e.target.value }))}
                  className="w-20 rounded border border-[var(--sl-border-subtle)] bg-transparent px-2 py-1 text-[var(--sl-text-primary)]"
                />
              </label>
              <button
                disabled={busy === r.practitionerId}
                onClick={() => act(r.practitionerId, 'approve')}
                className="px-3 py-1.5 rounded-lg bg-[var(--sl-accent-admin)] text-white text-sm disabled:opacity-50"
              >
                {r.grantStatus === 'approved' ? 'Update limit' : 'Approve'}
              </button>
              {r.grantStatus === 'approved' && (
                <button
                  disabled={busy === r.practitionerId}
                  onClick={() => act(r.practitionerId, 'revoke')}
                  className="px-3 py-1.5 rounded-lg border border-[var(--sl-border-subtle)] text-sm text-[var(--sl-text-primary)] disabled:opacity-50"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
