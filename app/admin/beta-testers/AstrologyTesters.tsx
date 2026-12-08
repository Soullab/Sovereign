'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';

type Standing = { memberId?: string; username: string | null; action: 'grant' | 'revoke'; occurredAt: string };
type Match = { memberId: string; username: string | null };

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const FIELD =
  'w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-base text-slate-200 outline-none placeholder:text-slate-600 focus:border-slate-600 md:text-sm';
const BUTTON =
  'rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-2 text-sm text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50';

/** Astrology Studio tester access (ASTRO-PRO-04). Everyone here can read; only the founder sees the controls. */
export default function AstrologyTesters() {
  const [standings, setStandings] = useState<Standing[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [testerAccessOn, setTesterAccessOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [match, setMatch] = useState<Match | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [openReason, setOpenReason] = useState('');
  const [closing, setClosing] = useState<string | null>(null);
  const [closeReason, setCloseReason] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/beta-testers/astrology', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Could not load Astrology Studio testers (${res.status})`);
      const body = await res.json();
      setStandings(body.standings ?? []);
      setCanManage(body.canManage === true);
      setTesterAccessOn(typeof body.testerAccessOn === 'boolean' ? body.testerAccessOn : null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load Astrology Studio testers');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function find() {
    setBusy(true);
    setMatch(null);
    setNotFound(false);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/beta-testers/astrology/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Could not search (${res.status})`);
      if (body.found) setMatch({ memberId: body.memberId, username: body.username });
      else setNotFound(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not search');
    } finally {
      setBusy(false);
    }
  }

  async function write(memberId: string, action: 'grant' | 'revoke', reason: string) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminFetch('/api/admin/beta-testers/astrology/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId, action, reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Could not save (${res.status})`);
      setNotice(body.message ?? 'Saved');
      setMatch(null);
      setEmail('');
      setOpenReason('');
      setClosing(null);
      setCloseReason('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/40" aria-labelledby="astro-testers-heading">
      <div className="border-b border-slate-800 p-4">
        <h2 id="astro-testers-heading" className="font-medium text-white">Astrology Studio testers</h2>
        <p className="mt-1 text-sm leading-6 text-slate-400">
          Who has been given tester access to Astrology Studio.
        </p>
        {testerAccessOn === true && (
          <p className="mt-1 text-sm leading-6 text-amber-200/90">
            Tester access is switched on, so opening access here lets the person into Astrology Studio straight away.
          </p>
        )}
        {testerAccessOn === false && (
          <p className="mt-1 text-sm leading-6 text-slate-400">
            Tester access is switched off, so opening access here lets no one in until it is switched on.
          </p>
        )}
      </div>

      <div className="space-y-4 p-4">
        {error && <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}
        {notice && <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">{notice}</div>}

        {standings === null && !error ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : standings && standings.length === 0 ? (
          <p className="text-sm text-slate-500">No one has been given or removed from Astrology Studio access yet.</p>
        ) : standings ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Username</th>
                  <th className="px-3 py-2 font-medium">Access</th>
                  <th className="hidden px-3 py-2 font-medium sm:table-cell">Since</th>
                  {canManage && <th className="px-3 py-2 font-medium"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {standings.map((s) => (
                  <tr key={`${s.username ?? ''}-${s.occurredAt}`} className="align-top">
                    <td className="px-3 py-3 text-slate-200">
                      {s.username ? `@${s.username}` : 'No username'}
                      <span className="mt-0.5 block text-xs text-slate-500 sm:hidden">{when(s.occurredAt)}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={s.action === 'grant' ? 'text-emerald-300' : 'text-slate-400'}>
                        {s.action === 'grant' ? 'Open' : 'Closed'}
                      </span>
                    </td>
                    <td className="hidden px-3 py-3 text-slate-400 sm:table-cell">{when(s.occurredAt)}</td>
                    {canManage && (
                      <td className="px-3 py-3">
                        {s.action === 'grant' && s.memberId &&
                          (closing === s.memberId ? (
                            <div className="max-w-[16rem] space-y-2">
                              <p className="text-sm text-slate-300">
                                Close Astrology Studio access for {s.username ? `@${s.username}` : 'this member'}?
                              </p>
                              <input
                                value={closeReason}
                                onChange={(e) => setCloseReason(e.target.value)}
                                placeholder="Reason (required)"
                                aria-label="Reason for closing access"
                                maxLength={500}
                                className={FIELD}
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busy || closeReason.trim().length === 0}
                                  onClick={() => s.memberId && write(s.memberId, 'revoke', closeReason)}
                                  className={BUTTON}
                                >
                                  Yes, close access
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setClosing(null);
                                    setCloseReason('');
                                  }}
                                  className={BUTTON}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setClosing(s.memberId ?? null);
                                setCloseReason('');
                              }}
                              className={BUTTON}
                            >
                              Close access
                            </button>
                          ))}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {canManage && (
          <div className="space-y-3 border-t border-slate-800 pt-4">
            <h3 className="text-sm font-medium text-slate-200">Open access for someone</h3>
            <div className="flex max-w-xl flex-col gap-2 sm:flex-row">
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setMatch(null);
                  setNotFound(false);
                }}
                placeholder="Their exact email address"
                aria-label="Member email address"
                className={FIELD}
              />
              <button type="button" disabled={busy || email.trim().length === 0} onClick={find} className={BUTTON}>
                Find
              </button>
            </div>
            {notFound && <p className="text-sm text-slate-400">No member has exactly that email address.</p>}
            {match && (
              <div className="max-w-xl space-y-2">
                <input
                  value={openReason}
                  onChange={(e) => setOpenReason(e.target.value)}
                  placeholder="Reason (required)"
                  aria-label="Reason for opening access"
                  maxLength={500}
                  className={FIELD}
                />
                <button
                  type="button"
                  disabled={busy || openReason.trim().length === 0}
                  onClick={() => write(match.memberId, 'grant', openReason)}
                  className={BUTTON}
                >
                  Open Astrology Studio for {match.username ? `@${match.username}` : 'this member (no username)'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
