'use client';

/**
 * Team orientation, shown at the top of /admin/marketing-roadmap (#2422).
 *
 *   O1 welcome (first visit; dismissable, reopenable) · O2 "Where we are" · O3 "Yours to do"
 *   O4 "Ask about this work" · O5 "Questions for the founder"
 *
 * Doctrine: no counts, badges, streaks, due dates or urgency anywhere in this panel. Invitations
 * are offers the person may accept, reshape or decline. O4 quotes workspace records with their
 * citations and never guesses; it uses no model.
 */

import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';

const API = '/api/admin/marketing-roadmap/orientation';
/** Remembers in this browser only that the welcome was closed. Nothing is sent anywhere. */
const WELCOME_KEY = 'soullab_marketing_orientation_welcome_closed';

type Response = 'open' | 'accepted' | 'reshaped' | 'declined' | 'done';
const RESPONSE_LABEL: Record<Response, string> = { open: 'Offered', accepted: 'Accepted', reshaped: 'Reshaped', declined: 'Declined', done: 'Done' };

type Where = { lines: string[]; revision: number; changedAt: string; version: string; previous: Array<{ lines: string[]; revision: number; changedAt: string }> };
type Invitation = {
  id: string; title: string; steps: string[]; estimate: string; response: Response; responseNote: string;
  addressedToName?: string | null; mine: boolean; changedAt: string; version: string;
};
type Question = {
  id: string; text: string; origin: 'ask' | 'invitation' | 'direct'; invitationTitle: string | null; answer: string | null;
  answeredAt: string | null; savedAsRecord: boolean; mine: boolean; askedByName?: string | null; askedAt: string; version: string;
};
type Payload = {
  standing: { notice: string };
  welcome: { title: string; lines: string[]; libraryHint: string };
  limits: { whereLines: number; whereLineChars: number; question: number; answer: number; responseNote: number };
  isFounder: boolean;
  state: { where: Where | null; invitations: Invitation[]; questions: Question[] } | null;
  roster?: Array<{ memberId: string; name: string; role: string }> | null;
  stateError: string | null;
};
type Claim = { quote: string; citation: { id: string; kind: string; title: string } };
type Answer = { kind: 'cited'; claims: Claim[] } | { kind: 'not_found'; message: string } | { kind: 'refused'; message: string };

const KIND_LABEL: Record<string, string> = {
  where: 'Where we are', invitation: 'Yours to do', answer: 'Answered question', roadmap: 'Roadmap', draft: 'Drafts', role: 'Team roles',
};

const box = 'rounded-xl border border-white/10 bg-white/[0.02] p-5';
const btn = 'rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5 disabled:opacity-50';
const primary = 'rounded-lg bg-teal-400/20 px-3 py-1.5 text-xs font-medium text-teal-50 hover:bg-teal-400/30 disabled:opacity-50';
const field = 'w-full rounded-lg border border-white/10 bg-black/30 p-2.5 text-sm text-white placeholder-white/30 focus:border-teal-400/50 focus:outline-none';

function when(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  const res = await adminFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: res.ok, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function OrientationPanel() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState('');
  const [welcomeOpen, setWelcomeOpen] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch(API, { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        // The edge answers 403 in plain text; the application answers in JSON.
        const fromEdge = !(res.headers.get('content-type') ?? '').includes('application/json');
        setLoadError(
          fromEdge
            ? 'This part opens on the studio network for now.'
            : 'Sign in with your own account to see orientation for this workspace.',
        );
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setPayload((await res.json()) as Payload);
      setLoadError('');
    } catch {
      setLoadError('Orientation could not be loaded just now. Try Refresh.');
    }
  }, []);

  useEffect(() => {
    void load();
    try {
      setWelcomeOpen(window.localStorage.getItem(WELCOME_KEY) !== '1');
    } catch {
      setWelcomeOpen(true);
    }
  }, [load]);

  const closeWelcome = () => {
    setWelcomeOpen(false);
    try {
      window.localStorage.setItem(WELCOME_KEY, '1');
    } catch {
      /* the welcome simply shows again next time */
    }
  };

  if (loadError) return <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{loadError}</p>;
  if (!payload) return <p className="text-sm text-white/45">Opening orientation…</p>;

  const state = payload.state;

  return (
    <div className="space-y-6">
      {welcomeOpen ? (
        <div className="space-y-3 rounded-xl border border-teal-400/25 bg-teal-400/[0.07] p-5" role="region" aria-label={payload.welcome.title}>
          <h3 className="font-semibold text-teal-100">{payload.welcome.title}</h3>
          {payload.welcome.lines.map((l, i) => (
            <p key={i} className="text-sm text-white/75">{l}</p>
          ))}
          <p className="text-xs text-white/50">{payload.welcome.libraryHint}</p>
          <button type="button" onClick={closeWelcome} className={primary}>Got it</button>
        </div>
      ) : welcomeOpen === null ? null : (
        <button type="button" onClick={() => setWelcomeOpen(true)} className="text-xs text-teal-300/80 underline-offset-2 hover:underline">
          Read the welcome again
        </button>
      )}

      <p className="text-xs text-white/45">{payload.standing.notice}</p>

      {payload.stateError || !state ? (
        <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
          {payload.stateError ?? 'Orientation could not be loaded.'} Try Refresh.
        </p>
      ) : (
        <>
          <WhereWeAre where={state.where} isFounder={payload.isFounder} limits={payload.limits} onSaved={load} />
          <YoursToDo invitations={state.invitations} isFounder={payload.isFounder} roster={payload.roster ?? []} onChanged={load} />
          <Ask onQueued={load} />
          <QuestionsForFounder questions={state.questions} isFounder={payload.isFounder} onChanged={load} />
        </>
      )}
    </div>
  );
}

// ── O2 ────────────────────────────────────────────────────────────────────────

function WhereWeAre({ where, isFounder, limits, onSaved }: { where: Where | null; isFounder: boolean; limits: Payload['limits']; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [lines, setLines] = useState<string[]>(['', '', '']);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const start = () => {
    const current = where?.lines ?? [];
    setLines(Array.from({ length: limits.whereLines }, (_, i) => current[i] ?? ''));
    setEditing(true);
    setMessage('');
  };

  const save = async () => {
    setBusy(true);
    const r = await post({ action: 'where', lines: lines.filter((l) => l.trim()), expectedVersion: where?.version ?? null });
    setBusy(false);
    if (r.ok) {
      setEditing(false);
      await onSaved();
      return;
    }
    setMessage(String(r.body.error ?? 'The note could not be saved.'));
  };

  return (
    <section id="where-we-are" className={box}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-semibold">Where we are</h3>
        {isFounder && !editing && <button type="button" className={btn} onClick={start}>{where ? 'Rewrite' : 'Write'}</button>}
      </div>
      {editing ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <p className="text-xs text-white/45">Up to three plain lines: what this phase is, what is decided, what comes next.</p>
          {lines.map((l, i) => (
            <input key={i} value={l} maxLength={limits.whereLineChars} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? e.target.value : x)))} className={field} aria-label={`Line ${i + 1}`} />
          ))}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save for the team'}</button>
            <button type="button" disabled={busy} className={btn} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : where && where.lines.length ? (
        <div className="space-y-1.5">
          {where.lines.map((l, i) => <p key={i} className="text-white/80">{l}</p>)}
          <p className="pt-1 text-xs text-white/40">Written by the founder · {when(where.changedAt)}</p>
          {where.previous.length > 0 && (
            <details className="text-xs text-white/45">
              <summary className="cursor-pointer">Earlier versions</summary>
              <ul className="mt-2 space-y-2">
                {where.previous.map((p) => (
                  <li key={`${p.revision}-${p.changedAt}`}>
                    <span className="text-white/35">{p.changedAt ? when(p.changedAt) : ''}</span>
                    {p.lines.map((l, i) => <div key={i}>{l}</div>)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <p className="text-sm text-white/50">The founder hasn&apos;t written this yet.</p>
      )}
      {message && <p className="mt-2 text-xs text-rose-200">{message}</p>}
    </section>
  );
}

// ── O3 ────────────────────────────────────────────────────────────────────────

function YoursToDo({ invitations, isFounder, roster, onChanged }: {
  invitations: Invitation[]; isFounder: boolean; roster: NonNullable<Payload['roster']>; onChanged: () => Promise<void>;
}) {
  const mine = invitations.filter((i) => i.mine);
  const offered = isFounder ? invitations.filter((i) => !i.mine) : [];
  return (
    <section className={box}>
      <h3 className="mb-1 font-semibold">Yours to do</h3>
      <p className="mb-4 text-xs text-white/45">Invitations, not assignments. Take them up, reshape them, or say no. There are no deadlines here.</p>
      {mine.length === 0 ? (
        <p className="text-sm text-white/50">Nothing is waiting for you here.</p>
      ) : (
        <div className="space-y-4">{mine.map((inv) => <InvitationCard key={inv.id} inv={inv} onChanged={onChanged} />)}</div>
      )}
      {isFounder && (
        <div className="mt-6 space-y-4 border-t border-white/10 pt-4">
          <InviteForm roster={roster} onCreated={onChanged} />
          {offered.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-white/80">Invitations you have offered</h4>
              {offered.map((inv) => (
                <div key={inv.id} className="rounded-lg border border-white/10 p-3 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-white/85">{inv.title}</span>
                    <span className="text-xs text-white/45">{inv.addressedToName ?? 'A team member'} · {RESPONSE_LABEL[inv.response]} · {when(inv.changedAt)}</span>
                  </div>
                  {inv.responseNote && <p className="mt-1 whitespace-pre-wrap text-xs text-white/60">{inv.responseNote}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function InvitationCard({ inv, onChanged }: { inv: Invitation; onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<'none' | 'reshape' | 'decline' | 'question'>('none');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMessage('');
    const r = await post(body);
    setBusy(false);
    if (r.ok) {
      setMode('none');
      setText('');
      await onChanged();
      if (body.action === 'question') setMessage('Your question is with the founder. The answer will appear under "Questions for the founder".');
      return;
    }
    setMessage(String(r.body.error ?? 'That could not be saved.'));
  };
  const respond = (response: Response, note = '') => act({ action: 'respond', id: inv.id, response, note, expectedVersion: inv.version });

  return (
    <div className="rounded-lg border border-white/10 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-white/90">{inv.title}</span>
        <span className="text-xs text-white/45">{RESPONSE_LABEL[inv.response]} · {inv.estimate}</span>
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-white/75">{inv.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      {inv.responseNote && <p className="mt-2 whitespace-pre-wrap text-xs text-white/55">Your note: {inv.responseNote}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {inv.response !== 'accepted' && inv.response !== 'done' && <button type="button" disabled={busy} className={btn} onClick={() => void respond('accepted')}>I&apos;ll take this up</button>}
        {inv.response !== 'done' && <button type="button" disabled={busy} className={btn} onClick={() => void respond('done')}>Mark done</button>}
        <button type="button" disabled={busy} className={btn} onClick={() => setMode('reshape')}>Reshape it</button>
        {inv.response !== 'declined' && <button type="button" disabled={busy} className={btn} onClick={() => setMode('decline')}>Not for me</button>}
        <button type="button" disabled={busy} className={btn} onClick={() => setMode('question')}>Turn into a question</button>
      </div>
      {mode !== 'none' && (
        <form className="mt-3 space-y-2" onSubmit={(e) => {
          e.preventDefault();
          if (mode === 'question') void act({ action: 'question', text, invitationId: inv.id });
          else void respond(mode === 'reshape' ? 'reshaped' : 'declined', text);
        }}>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className={field}
            placeholder={mode === 'reshape' ? 'How would you shape it instead?' : mode === 'decline' ? 'A word on why, if you like (optional)' : 'What would you like to ask about this?'} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={primary}>{mode === 'question' ? 'Send to the founder\'s questions' : 'Save'}</button>
            <button type="button" disabled={busy} className={btn} onClick={() => setMode('none')}>Cancel</button>
          </div>
        </form>
      )}
      {message && <p className="mt-2 text-xs text-teal-200">{message}</p>}
    </div>
  );
}

function InviteForm({ roster, onCreated }: { roster: NonNullable<Payload['roster']>; onCreated: () => Promise<void> }) {
  const [to, setTo] = useState('');
  const [title, setTitle] = useState('');
  const [steps, setSteps] = useState('');
  const [estimate, setEstimate] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const save = async () => {
    setBusy(true);
    setMessage('');
    const r = await post({ action: 'invite', addressedTo: to, title, estimate, steps: steps.split('\n').map((s) => s.trim()).filter(Boolean) });
    setBusy(false);
    if (r.ok) {
      setTitle(''); setSteps(''); setEstimate('');
      setMessage('Offered. It appears in their workspace; nothing is sent to them.');
      await onCreated();
      return;
    }
    setMessage(String(r.body.error ?? 'The invitation could not be saved.'));
  };

  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h4 className="text-sm font-medium text-white/80">Offer an invitation</h4>
      <select value={to} onChange={(e) => setTo(e.target.value)} className={field} aria-label="Offer to">
        <option value="">Offer to…</option>
        {roster.map((p) => <option key={p.memberId} value={p.memberId}>{p.name}</option>)}
      </select>
      <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} placeholder="What it is, as an invitation" />
      <textarea rows={4} value={steps} onChange={(e) => setSteps(e.target.value)} className={field} placeholder="Plain how-to steps, one per line" />
      <input value={estimate} onChange={(e) => setEstimate(e.target.value)} className={field} placeholder="About how long (e.g. About 30 minutes)" />
      <button type="submit" disabled={busy || !to} className={primary}>{busy ? 'Saving…' : 'Offer'}</button>
      {message && <p className="text-xs text-teal-200">{message}</p>}
    </form>
  );
}

// ── O4 ────────────────────────────────────────────────────────────────────────

function Ask({ onQueued }: { onQueued: () => Promise<void> }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [asked, setAsked] = useState('');

  const ask = async () => {
    setBusy(true);
    setMessage('');
    setAnswer(null);
    setAsked(question);
    const r = await post({ action: 'ask', question });
    setBusy(false);
    if (!r.ok) {
      setMessage(String(r.body.error ?? 'That could not be answered just now.'));
      return;
    }
    const a = r.body.answer as Answer;
    setAnswer(a);
    if (a.kind === 'not_found') await onQueued();
  };

  return (
    <section className={box}>
      <h3 className="mb-1 font-semibold">Ask about this work</h3>
      <p className="mb-3 text-xs text-white/45">Searches what is written in this workspace and shows the exact words it found, each with where it came from.</p>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (question.trim()) void ask(); }}>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} className={field} placeholder="e.g. What is phase one about?" />
        <button type="submit" disabled={busy || !question.trim()} className={primary}>{busy ? 'Looking…' : 'Ask'}</button>
      </form>
      {message && <p className="mt-2 text-xs text-rose-200">{message}</p>}
      {answer?.kind === 'cited' && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-white/45">Found in the workspace. Check that it fits your question.</p>
          {answer.claims.map((c) => (
            <blockquote key={c.citation.id} className="border-l-2 border-teal-400/40 pl-3">
              <p className="text-sm text-white/80">{c.quote}</p>
              <cite className="mt-1 block text-xs not-italic text-teal-200/70">From {KIND_LABEL[c.citation.kind] ?? c.citation.kind} · {c.citation.title}</cite>
            </blockquote>
          ))}
          <SendToFounder question={asked} onSent={onQueued} />
        </div>
      )}
      {answer && answer.kind !== 'cited' && <p className="mt-4 text-sm text-white/75">{answer.message}</p>}
    </section>
  );
}

/** F7: under every search result, the question can still go to the founder. */
function SendToFounder({ question, onSent }: { question: string; onSent: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [message, setMessage] = useState('');
  if (state === 'sent') return <p className="text-xs text-teal-200/80">Your question is with the founder. The answer will appear under "Questions for the founder".</p>;
  const send = async () => {
    setState('busy');
    setMessage('');
    const r = await post({ action: 'question', text: question });
    if (r.ok) {
      setState('sent');
      await onSent();
      return;
    }
    setState('idle');
    setMessage(String(r.body.error ?? 'Your question could not be sent just now.'));
  };
  return (
    <div className="pt-1">
      <button type="button" disabled={state === 'busy'} onClick={() => void send()} className={btn}>Not what you needed? Send it to the founder</button>
      {message && <p className="mt-2 text-xs text-rose-200">{message}</p>}
    </div>
  );
}

// ── O5 ────────────────────────────────────────────────────────────────────────

function QuestionsForFounder({ questions, isFounder, onChanged }: { questions: Question[]; isFounder: boolean; onChanged: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const ask = async () => {
    setBusy(true);
    setMessage('');
    const r = await post({ action: 'question', text });
    setBusy(false);
    if (r.ok) {
      setText('');
      await onChanged();
      return;
    }
    setMessage(String(r.body.error ?? 'Your question could not be saved.'));
  };

  return (
    <section className={box}>
      <h3 className="mb-1 font-semibold">Questions for the founder</h3>
      <p className="mb-3 text-xs text-white/45">
        {isFounder ? 'Questions from the team. Answer in your own time; each answer is seen only by the person who asked.' : 'Your questions, with the founder\'s answers in place when they come.'}
      </p>
      {questions.length === 0 ? (
        <p className="text-sm text-white/50">No questions here yet.</p>
      ) : (
        <div className="space-y-3">{questions.map((q) => <QuestionCard key={q.id} q={q} isFounder={isFounder} onChanged={onChanged} />)}</div>
      )}
      {!isFounder && (
        <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void ask(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} className={field} placeholder="Ask the founder directly" />
          <button type="submit" disabled={busy || !text.trim()} className={primary}>Add</button>
        </form>
      )}
      {message && <p className="mt-2 text-xs text-rose-200">{message}</p>}
    </section>
  );
}

function QuestionCard({ q, isFounder, onChanged }: { q: Question; isFounder: boolean; onChanged: () => Promise<void> }) {
  const [answer, setAnswer] = useState(q.answer ?? '');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const save = async () => {
    setBusy(true);
    setMessage('');
    const r = await post({ action: 'answer', id: q.id, answer, saveAsRecord: false, expectedVersion: q.version });
    setBusy(false);
    if (r.ok) {
      setEditing(false);
      await onChanged();
      return;
    }
    setMessage(String(r.body.error ?? 'The answer could not be saved.'));
  };

  return (
    <div className="rounded-lg border border-white/10 p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="whitespace-pre-wrap text-white/85">{q.text}</span>
        <span className="text-xs text-white/40">{isFounder && q.askedByName ? `${q.askedByName} · ` : ''}{when(q.askedAt)}</span>
      </div>
      {q.invitationTitle && <p className="mt-1 text-xs text-white/45">About: {q.invitationTitle}</p>}
      {q.answer && !editing && (
        <div className="mt-2 border-l-2 border-teal-400/40 pl-3">
          <p className="whitespace-pre-wrap text-white/80">{q.answer}</p>
          <p className="mt-1 text-xs text-white/40">The founder{q.answeredAt ? ` · ${when(q.answeredAt)}` : ''}{q.savedAsRecord ? ' · kept as a workspace record' : ''}</p>
        </div>
      )}
      {!q.answer && !isFounder && <p className="mt-2 text-xs text-white/45">With the founder.</p>}
      {isFounder && !editing && (
        <button type="button" className={`${btn} mt-3`} onClick={() => { setEditing(true); setAnswer(q.answer ?? ''); }}>
          {q.answer ? 'Change answer' : 'Answer'}
        </button>
      )}
      {isFounder && editing && (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} className={field} />
          <p className="text-xs text-white/50">Your answer is seen only by the person who asked.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !answer.trim()} className={primary}>Save answer</button>
            <button type="button" disabled={busy} className={btn} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
      {message && <p className="mt-2 text-xs text-rose-200">{message}</p>}
    </div>
  );
}
