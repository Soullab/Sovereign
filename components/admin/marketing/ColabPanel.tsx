'use client';

/**
 * The Dream Team channel in Co-Lab, seen from the workspace (#2422; founder "do all", 2026-12-16).
 *
 * Co-Lab holds the conversation and the decisions; the roadmap holds the plan; the two are linked,
 * never merged. This panel is a doorway into the channel and the one place a decision is linked
 * to a plan task. It shows a decision's wording only to people Co-Lab already lets into the
 * channel; the server decides that, never this component.
 */

import { useState } from 'react';
import { ArrowUpRight, Link2, X } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import { COLAB_TEAM_COOKIE } from '@/lib/team/colabConstants';
import type { DecisionLinkEntry, DreamTeamColab } from '@/lib/marketing/dreamTeamColab';

export type ColabLinks = Record<string, DecisionLinkEntry & { hidden?: true }>;
export type ColabPayload = { colab: DreamTeamColab; links: ColabLinks };

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/**
 * Opens a Co-Lab page in Team Soullab. Co-Lab reads the current team from a cookie, the same one
 * its own switcher writes; the server honours it only for a team the person belongs to.
 */
export function openInColab(teamId: string, path: string) {
  document.cookie = `${COLAB_TEAM_COOKIE}=${teamId}; path=/; max-age=31536000; samesite=lax`;
  window.location.assign(path);
}

type Props = {
  data: ColabPayload | null;
  error: string;
  tasks: { id: string; text: string }[];
  canLink: boolean;
  onChanged: () => void;
  flash: (msg: string) => void;
};

export default function ColabPanel({ data, error, tasks, canLink, onChanged, flash }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  if (error) {
    return <div className="dtw-surface p-6"><p className="dtw-muted text-[15px]">{error}</p></div>;
  }
  if (!data) {
    return <div className="dtw-surface p-6"><p className="dtw-soft text-[15px]">Opening Co-Lab…</p></div>;
  }

  const { colab, links } = data;

  if (colab.state === 'no_channel') {
    return (
      <div className="dtw-surface p-6">
        <div className="dtw-label">Co-Lab</div>
        <p className="dtw-serif mt-2 text-[21px] leading-snug">The Dream Team channel appears here once it&apos;s made.</p>
        <p className="dtw-soft mt-2 text-[14px]">Make it in Co-Lab, in Team Soullab, with the address dream-team.</p>
      </div>
    );
  }

  if (colab.state === 'not_member') {
    return (
      <div className="dtw-surface p-6">
        <div className="dtw-label">Co-Lab</div>
        <p className="dtw-serif mt-2 text-[21px] leading-snug">The team talks and decides in the Dream Team channel in Co-Lab.</p>
        <p className="dtw-soft mt-2 text-[14px]">Ask Kelly to add you to the channel. Its decisions will appear here once you&apos;re in.</p>
      </div>
    );
  }

  const { teamId, channel, decisions } = colab;
  const taskText = new Map(tasks.map((t) => [t.id, t.text]));
  const tasksOf = (decisionId: string) =>
    Object.entries(links)
      .filter(([, l]) => l.decisionId === decisionId)
      .map(([taskId, l]) => ({ taskId, version: l.version, text: taskText.get(taskId) ?? 'A task no longer in the plan' }));
  const linkedDecisionCount = decisions.filter((d) => tasksOf(d.id).length > 0).length;

  const setLink = async (taskId: string, decisionId: string | null) => {
    setBusy(`${taskId}:${decisionId ?? 'none'}`);
    try {
      const res = await adminFetch('/api/admin/marketing-roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'decision-link', id: taskId, decisionId, expectedVersion: links[taskId]?.version ?? null }),
      });
      if (res.status === 409) {
        flash('Someone changed this link just now. Showing the latest.');
      } else if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        flash(body.error ?? 'The link could not be saved.');
      } else {
        flash(decisionId ? 'Linked to the plan.' : 'Link removed.');
      }
    } catch {
      flash('The link could not be saved.');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <div className="space-y-5">
      <div className="dtw-surface p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="dtw-label">Co-Lab · #{channel.slug}</div>
          <span className="dtw-soft text-[13.5px]">{channel.isPrivate ? 'Private channel' : 'Open to Team Soullab'}</span>
        </div>
        <p className="dtw-serif mt-2 text-[24px] leading-snug">{channel.name}</p>
        <p className="dtw-muted mt-2 max-w-2xl text-[15px]">
          Talk, decide and ask each other for things in Co-Lab. A decision made there can be linked to the plan task it moves forward.
        </p>
        <p className="mt-4">
          <span className="dtw-serif dtw-accent text-[28px]">{decisions.length}</span>
          <span className="dtw-muted text-[15px]"> decision{decisions.length === 1 ? '' : 's'} · {linkedDecisionCount} linked to the plan</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => openInColab(teamId, `/team/${channel.slug}`)} className="dtw-pill dtw-pill-primary gap-2" style={{ minHeight: 44, padding: '0 18px' }}>
            Open the channel <ArrowUpRight aria-hidden className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => openInColab(teamId, '/team/decisions')} className="dtw-pill gap-2" style={{ minHeight: 44, padding: '0 18px' }}>
            All decisions <ArrowUpRight aria-hidden className="h-4 w-4" />
          </button>
        </div>
      </div>

      {decisions.length === 0 ? (
        <p className="dtw-soft text-[14.5px]">Decisions marked in the channel will appear here, ready to link to the plan.</p>
      ) : (
        <ul aria-label="Decisions from the Dream Team channel" className="dtw-surface p-2">
          {decisions.map((d) => {
            const linked = tasksOf(d.id);
            const unlinkedTasks = tasks.filter((t) => links[t.id]?.decisionId !== d.id);
            return (
              <li key={d.id} className="dtw-line border-t px-4 py-4 first:border-t-0">
                <p className="text-[15.5px] leading-snug">{d.title}</p>
                <p className="dtw-soft mt-1 text-[13px]">
                  {d.capturedByName ? `${d.capturedByName} · ` : ''}{day(d.createdAt)}
                  {d.colabTaskCount > 0 ? ` · ${d.colabTaskCount} Co-Lab task${d.colabTaskCount === 1 ? '' : 's'}` : ''}
                </p>
                {linked.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {linked.map((l) => (
                      <li key={l.taskId} className="dtw-pill gap-1.5" style={{ fontSize: 13.5 }}>
                        <Link2 aria-hidden className="h-3.5 w-3.5" />
                        <span className="max-w-[28ch] truncate">{l.text}</span>
                        {canLink && (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void setLink(l.taskId, null)}
                            aria-label={`Remove the link to: ${l.text}`}
                            className="dtw-icon-btn -mr-1"
                          >
                            <X aria-hidden className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canLink && unlinkedTasks.length > 0 && (
                  <div className="mt-3">
                    <label className="sr-only" htmlFor={`link-${d.id}`}>Link this decision to a plan task</label>
                    <select
                      id={`link-${d.id}`}
                      value=""
                      disabled={busy !== null}
                      onChange={(e) => e.target.value && void setLink(e.target.value, d.id)}
                      className="dtw-input min-h-[40px] w-full max-w-md px-3 text-[14.5px]"
                    >
                      <option value="">Link to a plan task…</option>
                      {unlinkedTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {(t.text.length > 90 ? `${t.text.slice(0, 89)}…` : t.text) + (links[t.id]?.decisionId || links[t.id]?.hidden ? ' · moves its current link' : '')}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="dtw-soft text-[13.5px]">A link points from a plan task to a decision. The decision stays in Co-Lab and the task stays in the plan.</p>
    </div>
  );
}
