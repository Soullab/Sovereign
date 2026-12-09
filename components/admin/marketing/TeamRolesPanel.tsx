'use client';

/**
 * Team roles panel, shown on /admin/marketing-roadmap (#2422).
 *
 * The team crafts its own roles (founder principle, 2026-12-05). Each person answers four
 * questions in their own words; everyone in the marketing workspace sees every answer side by
 * side. Each person can edit only their own. Writes are version-checked so two open tabs never
 * silently overwrite each other.
 */

import { useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';
import type { TeamRoleAnswers, TeamRoleField, TeamRoleFieldId } from '@/lib/marketing/teamRoles';

type Entry = {
  mine: boolean;
  name: string | null;
  role: string | null;
  changedAt: string;
  answers: TeamRoleAnswers;
  version?: string;
};

type Payload = {
  standing: { status: 'reflection'; notice: string };
  season: string;
  needs: string[];
  fields: TeamRoleField[];
  maxChars: number;
  entries: Entry[] | null;
  stateError: string | null;
};

const API = '/api/admin/marketing-roadmap/team';
const ROLE_LABEL: Record<string, string> = {
  founder: 'Founder',
  cto: 'CTO',
  operations: 'Operations',
  admin_support: 'Admin support',
};

const EMPTY: TeamRoleAnswers = { calling: '', role: '', firstWork: '', needs: '' };

function label(entry: Entry): string {
  const name = entry.name ?? (entry.role ? ROLE_LABEL[entry.role] ?? entry.role : 'A team member');
  return entry.mine ? `${name} (you)` : name;
}

function when(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function TeamRolesPanel() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState<TeamRoleAnswers>(EMPTY);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    adminFetch(API, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return;
        if (res.status === 401 || res.status === 403) {
          setLoadError('Sign in with your own account to see and write team roles.');
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Payload;
        if (!alive) return;
        setPayload(body);
        const list = body.entries ?? [];
        setEntries(list);
        const own = list.find((e) => e.mine);
        setDraft(own ? own.answers : EMPTY);
        setEditing(!own);
      })
      .catch(() => {
        if (alive) setLoadError('Team roles could not be loaded just now. Try Refresh.');
      });
    return () => {
      alive = false;
    };
  }, []);

  const own = entries.find((e) => e.mine);
  const others = entries.filter((e) => !e.mine);
  const canWrite = !!payload && payload.entries !== null;

  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      const res = await adminFetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: draft, expectedVersion: own?.version ?? null }),
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: Entry; current?: Entry | null; error?: string };
      if (res.ok && body.entry) {
        const saved = body.entry;
        setEntries((list) => (list.some((e) => e.mine) ? list.map((e) => (e.mine ? saved : e)) : [...list, saved]));
        setDraft(saved.answers);
        setEditing(false);
        setMessage('Saved. The team can see it now.');
        return;
      }
      if (res.status === 409) {
        const current = body.current ?? null;
        setEntries((list) => {
          const rest = list.filter((e) => !e.mine);
          return current ? [...rest, current] : rest;
        });
        setMessage('Your role was changed in another window. Showing that version; copy anything you want to keep before editing again.');
        return;
      }
      setMessage(body.error ?? 'Your role could not be saved.');
    } catch {
      setMessage('Your role could not be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{loadError}</p>;
  }
  if (!payload) return <p className="text-sm text-white/45">Opening team roles…</p>;

  const set = (id: TeamRoleFieldId, value: string) => setDraft((d) => ({ ...d, [id]: value }));

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border border-teal-400/20 bg-teal-400/[0.06] p-5">
        <p className="text-white/80">{payload.season}</p>
        <div className="text-sm text-white/60">
          <div className="mb-2 font-medium text-teal-200">What the season needs, as a starting list. Add to it or see it differently.</div>
          <ul className="list-disc space-y-1 pl-5">
            {payload.needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-white/45">{payload.standing.notice}</p>
      </div>

      {payload.stateError && (
        <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
          {payload.stateError} Writing is switched off until it loads. Try Refresh.
        </p>
      )}

      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-semibold">Your role</h3>
          {own && !editing && canWrite && (
            <button
              type="button"
              onClick={() => {
                setDraft(own.answers);
                setEditing(true);
                setMessage('');
              }}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
            >
              Edit
            </button>
          )}
        </div>

        {editing && canWrite ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {payload.fields.map((f) => (
              <label key={f.id} className="block space-y-1.5">
                <span className="text-sm font-medium text-white/85">{f.label}</span>
                <span className="block text-xs text-white/45">{f.hint}</span>
                <textarea
                  value={draft[f.id]}
                  maxLength={payload.maxChars}
                  rows={3}
                  onChange={(e) => set(f.id, e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-black/30 p-3 text-sm text-white placeholder-white/30 focus:border-teal-400/50 focus:outline-none"
                />
              </label>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-400/20 px-4 py-2 text-sm font-medium text-teal-50 hover:bg-teal-400/30 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Share with the team'}
              </button>
              {own && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setDraft(own.answers);
                    setEditing(false);
                    setMessage('');
                  }}
                  className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white/70 hover:bg-white/5 disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
              <span className="text-xs text-white/45">Rough is fine. You can change it any time.</span>
            </div>
          </form>
        ) : own ? (
          <Answers entry={own} fields={payload.fields} />
        ) : (
          <p className="text-sm text-white/50">Team roles cannot be written right now.</p>
        )}
        {message && <p className="mt-3 text-xs text-teal-200">{message}</p>}
      </div>

      <div className="space-y-3">
        <h3 className="font-semibold">The team, side by side</h3>
        {others.length === 0 ? (
          <p className="text-sm text-white/50">No one else has shared a role yet.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {others.map((e, i) => (
              <div key={`${e.changedAt}-${i}`} className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <span className="font-medium">{label(e)}</span>
                  <span className="text-xs text-white/40">{when(e.changedAt)}</span>
                </div>
                <Answers entry={e} fields={payload.fields} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Answers({ entry, fields }: { entry: Entry; fields: TeamRoleField[] }) {
  return (
    <dl className="space-y-3 text-sm">
      {fields.map((f) => (
        <div key={f.id}>
          <dt className="text-xs uppercase tracking-wide text-white/40">{f.label}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-white/80">{entry.answers[f.id] || <span className="text-white/30">Not yet written</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
