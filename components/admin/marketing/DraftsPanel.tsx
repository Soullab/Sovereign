'use client';

/**
 * MKT-CC-04 · creative drafts, shown on /admin/marketing-roadmap (#2422).
 *
 * One creative workflow: concept → drafting → in review → approved as drafted. Every version,
 * comment and standing change is attributed. Publication is a separate founder-only mark,
 * cleared by any change. Nothing here sends or posts.
 */

import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';
import {
  DRAFT_KINDS,
  DRAFT_KIND_LABEL,
  DRAFT_STATUSES,
  DRAFT_STATUS_LABEL,
  type DraftDetail,
  type DraftKind,
  type DraftStatus,
  type DraftSummary,
} from '@/lib/marketing/drafts';

const API = '/api/admin/marketing-roadmap/drafts';

type ListPayload = {
  standing: { notice: string };
  brandVoice: string[];
  limits: { title: number; body: number; note: number; sources: number; comment: number; channel: number };
  drafts: DraftSummary[];
  isFounder: boolean;
};

type Task = { id: string; text: string };

const STATUS_CLS: Record<DraftStatus, string> = {
  concept: 'border-white/15 bg-white/[0.04] text-white/70',
  drafting: 'border-amber-400/40 bg-amber-400/10 text-amber-100',
  in_review: 'border-sky-400/40 bg-sky-400/10 text-sky-100',
  approved: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-100',
};

const input = 'w-full rounded-lg border border-white/10 bg-black/30 p-2.5 text-sm text-white focus:border-teal-400/50 focus:outline-none';
const btn = 'rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/75 hover:bg-white/5 disabled:opacity-40';
const primary = 'rounded-lg bg-teal-400/20 px-3 py-1.5 text-xs font-medium text-teal-50 hover:bg-teal-400/30 disabled:opacity-40';

function day(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const res = await adminFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    return res.ok ? { ok: true, id: json.id } : { ok: false, error: json.error ?? 'That could not be saved.' };
  } catch {
    return { ok: false, error: 'That could not be saved. Check your connection and try again.' };
  }
}

/** The edge answers 403 in plain text; the application answers in JSON (F8, #2422). */
function refusalMessage(res: Response): string {
  const fromEdge = !(res.headers.get('content-type') ?? '').includes('application/json');
  return fromEdge ? 'Drafts open on the studio network for now.' : 'Sign in with your own account to see and write drafts.';
}

export default function DraftsPanel({ tasks }: { tasks: Task[] }) {
  const [list, setList] = useState<ListPayload | null>(null);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const taskText = (id: string | null) => (id ? tasks.find((t) => t.id === id)?.text ?? id : null);

  const reload = useCallback(async () => {
    try {
      const res = await adminFetch(API, { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        setLoadError(refusalMessage(res));
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setList((await res.json()) as ListPayload);
      setLoadError('');
    } catch {
      setLoadError('Drafts could not be loaded just now. Try Refresh.');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    adminFetch(API, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return;
        if (res.status === 401 || res.status === 403) {
          setLoadError(refusalMessage(res));
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as ListPayload;
        if (alive) setList(body);
      })
      .catch(() => {
        if (alive) setLoadError('Drafts could not be loaded just now. Try Refresh.');
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loadError) return <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{loadError}</p>;
  if (!list) return <p className="text-sm text-white/45">Opening drafts…</p>;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">{list.standing.notice}</p>
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-sm text-white/65">
          <div className="mb-1.5 font-medium text-teal-200">Our voice</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {list.brandVoice.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      </div>

      {openId ? (
        <DraftView
          id={openId}
          tasks={tasks}
          limits={list.limits}
          onBack={() => {
            setOpenId(null);
            void reload();
          }}
        />
      ) : (
        <>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Drafts</h3>
            <button type="button" className={primary} onClick={() => setCreating((c) => !c)}>
              {creating ? 'Close' : 'New draft'}
            </button>
          </div>
          {creating && (
            <NewDraft
              tasks={tasks}
              limits={list.limits}
              onCreated={(id) => {
                setCreating(false);
                setOpenId(id);
              }}
            />
          )}
          {list.drafts.length === 0 ? (
            <p className="text-sm text-white/50">No drafts yet.</p>
          ) : (
            <div className="divide-y divide-white/5 rounded-xl border border-white/10">
              {list.drafts.map((d) => (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => setOpenId(d.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{d.title}</div>
                    <div className="text-xs text-white/45">
                      {DRAFT_KIND_LABEL[d.kind]} · v{d.currentVersion} · {d.commentCount} comment{d.commentCount === 1 ? '' : 's'} · {day(d.updatedAt)}
                      {d.roadmapTaskId ? ` · serves: ${taskText(d.roadmapTaskId)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {d.authorization && (
                      <span className="rounded-full border border-fuchsia-400/40 bg-fuchsia-400/10 px-2 py-0.5 text-xs text-fuchsia-100">
                        Authorized · {d.authorization.channel}
                      </span>
                    )}
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_CLS[d.status]}`}>{DRAFT_STATUS_LABEL[d.status]}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TaskSelect({ tasks, value, onChange }: { tasks: Task[]; value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
      <option value="">No roadmap task</option>
      {tasks.map((t) => (
        <option key={t.id} value={t.id}>{t.text}</option>
      ))}
    </select>
  );
}

function NewDraft({ tasks, limits, onCreated }: { tasks: Task[]; limits: ListPayload['limits']; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DraftKind>('concept');
  const [task, setTask] = useState('');
  const [sources, setSources] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  return (
    <form
      className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await post({ action: 'create', title, kind, roadmapTaskId: task || null, sources, body });
        setBusy(false);
        if (r.ok && r.id) onCreated(r.id);
        else setMsg(r.error ?? 'Could not create the draft.');
      }}
    >
      <input className={input} placeholder="Title" value={title} maxLength={limits.title} onChange={(e) => setTitle(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <select className={input} value={kind} onChange={(e) => setKind(e.target.value as DraftKind)}>
          {DRAFT_KINDS.map((k) => <option key={k} value={k}>{DRAFT_KIND_LABEL[k]}</option>)}
        </select>
        <TaskSelect tasks={tasks} value={task} onChange={setTask} />
      </div>
      <textarea className={input} rows={8} placeholder="Start writing. Rough is fine." value={body} maxLength={limits.body} onChange={(e) => setBody(e.target.value)} />
      <textarea className={input} rows={2} placeholder="Sources and brand notes: where this comes from, what voice it follows" value={sources} maxLength={limits.sources} onChange={(e) => setSources(e.target.value)} />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy || !title.trim()} className={primary}>{busy ? 'Creating…' : 'Create draft'}</button>
        {msg && <span className="text-xs text-rose-200">{msg}</span>}
      </div>
    </form>
  );
}

function DraftView({ id, tasks, limits, onBack }: { id: string; tasks: Task[]; limits: ListPayload['limits']; onBack: () => void }) {
  const [d, setD] = useState<DraftDetail | null>(null);
  const [isFounder, setIsFounder] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const [channel, setChannel] = useState('');
  const [details, setDetails] = useState<{ title: string; kind: DraftKind; task: string; sources: string } | null>(null);
  const [showVersion, setShowVersion] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch(`${API}?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { draft?: DraftDetail; isFounder?: boolean; error?: string };
      if (!res.ok || !json.draft) {
        setError(json.error ?? 'This draft could not be loaded.');
        return;
      }
      setD(json.draft);
      setIsFounder(!!json.isFounder);
      setBody(json.draft.versions[0]?.body ?? '');
      setNote('');
      setDetails(null);
      setError('');
    } catch {
      setError('This draft could not be loaded.');
    }
  }, [id]);

  useEffect(() => {
    let alive = true;
    adminFetch(`${API}?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { draft?: DraftDetail; isFounder?: boolean; error?: string };
        if (!alive) return;
        if (!res.ok || !json.draft) {
          setError(json.error ?? 'This draft could not be loaded.');
          return;
        }
        setD(json.draft);
        setIsFounder(!!json.isFounder);
        setBody(json.draft.versions[0]?.body ?? '');
      })
      .catch(() => {
        if (alive) setError('This draft could not be loaded.');
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const act = async (payload: Record<string, unknown>, done: string) => {
    setBusy(true);
    setMsg('');
    const r = await post({ id, ...payload });
    setBusy(false);
    setMsg(r.ok ? done : r.error ?? 'That could not be saved.');
    if (r.ok) {
      setComment('');
      setChannel('');
    }
    await load();
  };

  if (error) return (
    <div className="space-y-3">
      <button type="button" className={btn} onClick={onBack}>← All drafts</button>
      <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>
    </div>
  );
  if (!d) return <p className="text-sm text-white/45">Opening the draft…</p>;

  const current = d.versions[0];
  const viewed = showVersion !== null ? d.versions.find((v) => v.version === showVersion) : null;
  const changed = body !== (current?.body ?? '');
  const taskText = d.roadmapTaskId ? tasks.find((t) => t.id === d.roadmapTaskId)?.text ?? d.roadmapTaskId : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className={btn} onClick={onBack}>← All drafts</button>
        <span className={`rounded-full border px-2.5 py-1 text-xs ${STATUS_CLS[d.status]}`}>{DRAFT_STATUS_LABEL[d.status]}</span>
      </div>

      {details ? (
        <form
          className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              { action: 'details', title: details.title, kind: details.kind, roadmapTaskId: details.task || null, sources: details.sources, expectedVersion: d.currentVersion },
              'Details saved.',
            );
          }}
        >
          <input className={input} value={details.title} maxLength={limits.title} onChange={(e) => setDetails({ ...details, title: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <select className={input} value={details.kind} onChange={(e) => setDetails({ ...details, kind: e.target.value as DraftKind })}>
              {DRAFT_KINDS.map((k) => <option key={k} value={k}>{DRAFT_KIND_LABEL[k]}</option>)}
            </select>
            <TaskSelect tasks={tasks} value={details.task} onChange={(v) => setDetails({ ...details, task: v })} />
          </div>
          <textarea className={input} rows={3} value={details.sources} maxLength={limits.sources} onChange={(e) => setDetails({ ...details, sources: e.target.value })} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !details.title.trim()} className={primary}>Save details</button>
            <button type="button" className={btn} onClick={() => setDetails(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="space-y-1">
          <h3 className="text-xl font-semibold">{d.title}</h3>
          <p className="text-xs text-white/50">
            {DRAFT_KIND_LABEL[d.kind]} · started by {d.createdByName ?? 'a team member'}
            {taskText ? ` · serves: ${taskText}` : ' · not linked to a roadmap task'}
          </p>
          {d.sources && <p className="whitespace-pre-wrap text-sm text-white/60"><span className="text-white/40">Sources and notes: </span>{d.sources}</p>}
          <button
            type="button"
            className={btn}
            onClick={() => setDetails({ title: d.title, kind: d.kind, task: d.roadmapTaskId ?? '', sources: d.sources })}
          >
            Edit details
          </button>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-medium">Text · version {d.currentVersion}{current?.authorName ? ` by ${current.authorName}` : ''}</span>
          <span className="text-xs text-white/40">{body.length.toLocaleString()} / {limits.body.toLocaleString()}</span>
        </div>
        <textarea className={input} rows={14} value={body} maxLength={limits.body} onChange={(e) => setBody(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${input} max-w-sm`} placeholder="What changed (optional)" value={note} maxLength={limits.note} onChange={(e) => setNote(e.target.value)} />
          <button
            type="button"
            disabled={busy || !changed}
            className={primary}
            onClick={() => void act({ action: 'revise', body, note, expectedVersion: d.currentVersion }, 'Saved as a new version.')}
          >
            Save new version
          </button>
          {d.status === 'approved' && changed && <span className="text-xs text-amber-200">Saving returns it to drafting{d.authorization ? ' and clears its publication authorization' : ''}.</span>}
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <div className="text-sm font-medium">Standing</div>
        <div className="flex flex-wrap gap-2">
          {DRAFT_STATUSES.map((s) => {
            const selfApproval = s === 'approved' && d.currentVersionIsMine && !isFounder;
            return (
              <button
                key={s}
                type="button"
                disabled={busy || d.status === s || changed || selfApproval}
                title={selfApproval ? 'Someone other than the author of this version approves it.' : changed ? 'Save or discard your text changes first.' : undefined}
                onClick={() => void act({ action: 'status', status: s, expectedVersion: d.currentVersion }, `Marked ${DRAFT_STATUS_LABEL[s].toLowerCase()}.`)}
                className={`rounded-full border px-3 py-1 text-xs disabled:opacity-40 ${STATUS_CLS[s]}`}
              >
                {DRAFT_STATUS_LABEL[s]}
              </button>
            );
          })}
        </div>
        {d.currentVersionIsMine && !isFounder && <p className="text-xs text-white/45">You wrote this version, so someone else approves it.</p>}
      </div>

      <div className="space-y-2 rounded-xl border border-fuchsia-400/20 bg-fuchsia-400/[0.05] p-4">
        <div className="text-sm font-medium">Publication</div>
        {d.authorization ? (
          <p className="text-sm text-fuchsia-100">
            Authorized for <b>{d.authorization.channel}</b> by {d.authorization.byName ?? 'the founder'} on {day(d.authorization.at)}, for version {d.currentVersion}. Soullab does not send or post it.
          </p>
        ) : (
          <p className="text-sm text-white/55">Not authorized for publication.</p>
        )}
        {isFounder ? (
          d.authorization ? (
            <button type="button" disabled={busy} className={btn} onClick={() => void act({ action: 'withdraw' }, 'Authorization withdrawn.')}>Withdraw authorization</button>
          ) : d.status === 'approved' ? (
            <div className="flex flex-wrap gap-2">
              <input className={`${input} max-w-xs`} placeholder="Channel (e.g. newsletter, a named site)" value={channel} maxLength={limits.channel} onChange={(e) => setChannel(e.target.value)} />
              <button
                type="button"
                disabled={busy || !channel.trim() || changed}
                className={primary}
                onClick={() => void act({ action: 'authorize', channel, expectedVersion: d.currentVersion }, 'Authorized for publication.')}
              >
                Authorize version {d.currentVersion}
              </button>
            </div>
          ) : (
            <p className="text-xs text-white/45">Approve it as drafted first.</p>
          )
        ) : (
          <p className="text-xs text-white/45">Only the founder authorizes publication.</p>
        )}
      </div>

      <div className="space-y-3">
        <div className="text-sm font-medium">Comments</div>
        {d.comments.length === 0 && <p className="text-sm text-white/45">No comments yet.</p>}
        {d.comments.map((c, i) => (
          <div key={`${c.createdAt}-${i}`} className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-sm">
            <div className="mb-1 text-xs text-white/45">{c.authorName ?? 'A team member'} · on v{c.version} · {day(c.createdAt)}</div>
            <div className="whitespace-pre-wrap text-white/80">{c.body}</div>
          </div>
        ))}
        <div className="flex gap-2">
          <textarea className={input} rows={2} placeholder="Add a comment" value={comment} maxLength={limits.comment} onChange={(e) => setComment(e.target.value)} />
          <button type="button" disabled={busy || !comment.trim()} className={primary} onClick={() => void act({ action: 'comment', body: comment }, 'Comment added.')}>Comment</button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-sm font-medium">History</div>
        <div className="flex flex-wrap gap-2">
          {d.versions.map((v) => (
            <button key={v.version} type="button" className={btn} onClick={() => setShowVersion(showVersion === v.version ? null : v.version)}>
              v{v.version} · {v.authorName ?? 'team'} · {day(v.createdAt)}{v.note ? ` · ${v.note}` : ''}
            </button>
          ))}
        </div>
        {viewed && <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/30 p-3 text-xs text-white/70">{viewed.body || '(empty)'}</pre>}
        <ul className="space-y-0.5 text-xs text-white/45">
          {d.events.map((e, i) => (
            <li key={`${e.createdAt}-${i}`}>{day(e.createdAt)} · {e.actorName ?? e.actorRole} · {e.action.replace(/_/g, ' ')}{typeof e.detail.to === 'string' ? ` → ${DRAFT_STATUS_LABEL[e.detail.to as DraftStatus] ?? e.detail.to}` : ''}{typeof e.detail.channel === 'string' ? ` (${e.detail.channel})` : ''}</li>
          ))}
        </ul>
      </div>
      {msg && <p className="text-xs text-teal-200">{msg}</p>}
    </div>
  );
}
