'use client';

import { useCallback, useEffect, useState } from 'react';

interface Row {
  teamId: string;
  name: string;
  memberCount: number;
  invitesEmailedLast30Days: number;
  approval: 'approved' | 'revoked' | 'not_approved';
}

export default function ColabInviteMailPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/founder/colab-invite-mail');
      if (!res.ok) { setError('Could not load.'); return; }
      const d = await res.json();
      setRows(d.colabs ?? []);
    } catch { setError('Could not load.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (teamId: string, action: 'approve' | 'revoke') => {
    setBusy(teamId); setError(null);
    try {
      const res = await fetch('/api/founder/colab-invite-mail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId, action }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error || 'Update failed.');
      await load();
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--sl-text-primary)]">Co-Lab invitation email</h1>
        <p className="text-sm text-[var(--sl-text-muted)]">
          Approve each Co-Lab once to switch on automatic invitation email; revoke any time. Until then its
          admins share invite links by hand. You see counts only — never addresses or messages.
        </p>
      </div>
      {error && <p className="text-sm text-[var(--sl-state-error)]">{error}</p>}
      {rows === null ? (
        <p className="text-sm text-[var(--sl-text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-[var(--sl-text-muted)]">No Co-Labs yet.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.teamId} className="rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-4 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-[12rem]">
                <p className="font-medium text-[var(--sl-text-primary)]">{r.name}</p>
                <p className="text-xs text-[var(--sl-text-muted)]">
                  {r.approval === 'approved' ? 'Approved' : r.approval === 'revoked' ? 'Revoked' : 'Not approved'}
                  {' · '}members: {r.memberCount}
                  {' · '}invites emailed in last 30 days: {r.invitesEmailedLast30Days}
                </p>
              </div>
              {r.approval !== 'approved' && (
                <button
                  disabled={busy === r.teamId}
                  onClick={() => act(r.teamId, 'approve')}
                  className="px-3 py-1.5 rounded-lg bg-[var(--sl-accent-admin)] text-white text-sm disabled:opacity-50"
                >
                  Approve
                </button>
              )}
              {r.approval === 'approved' && (
                <button
                  disabled={busy === r.teamId}
                  onClick={() => act(r.teamId, 'revoke')}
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
