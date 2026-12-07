'use client';

/**
 * Meeting review, Stage 1b (#1895). Contract: docs/design/contracts/session-room-meeting.md.
 *
 * The people who held a meeting come back to it together: they say who said what, decide
 * what was decided, keep their own notes, and each answers for themselves about their words.
 * MAIA is not part of this page yet.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Check, Loader2, Lock, Users } from 'lucide-react';
import { apiFetch } from '@/lib/http/apiBase';
import type { MeetingView, OwnAnswer, MeetingPurpose, TurnView, ContributionView, SinceLastMet } from '@/lib/meetingReview/policy';

const PURPOSE_COPY: Record<MeetingPurpose, { title: string; detail: string }> = {
  join: { title: 'Take part in this review', detail: 'You see the meeting record and can work on it with the others.' },
  retain_transcript: { title: 'Keep my words in the record', detail: 'Your lines stay in the shared record for the people who were there.' },
  maia_attendance: { title: 'MAIA may read my words', detail: 'Recorded now for when MAIA joins meeting reviews. Everyone’s yes is needed before she reads anything.' },
  share_artifact: { title: 'Carry what I accept into Co-Lab', detail: 'Recorded now for when decisions can move into your Co-Lab.' },
};
const PURPOSES: MeetingPurpose[] = ['join', 'retain_transcript', 'maia_attendance', 'share_artifact'];

const KIND_COPY = { decision: 'Decision', commitment: 'Commitment', open_question: 'Open question' } as const;

const REFUSAL_COPY: Record<string, string> = {
  not_joined: 'Choose “Take part in this review” first.',
  depends_on_unshared_turn: 'Choose lines everyone can see.',
  invalid_basis: 'Say what this rests on: pick lines from the record, or say why it stands on its own.',
  invalid_text: 'Add some words first.',
  already_imported: 'This meeting already has its record.',
  empty_record: 'Paste the meeting first.',
  record_too_large: 'That record is longer than one meeting review holds.',
  unknown_participant: 'That person is not in this meeting’s Co-Lab.',
  grant_exists: 'That person already has a request open.',
  note_not_found: 'That note is already gone.',
  not_permitted: 'That change belongs to someone else.',
};

export default function MeetingReviewPage() {
  const encounterId = useParams<{ encounterId: string }>()?.encounterId ?? '';
  const router = useRouter();
  const [meeting, setMeeting] = useState<MeetingView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/studio/encounters/${encounterId}/meeting`);
    if (!res.ok) { setState('missing'); return; }
    const data = await res.json();
    setMeeting(data.meeting);
    setState('ready');
  }, [encounterId]);

  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async (payload: Record<string, unknown>, success?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/studio/encounters/${encounterId}/meeting`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(REFUSAL_COPY[data.refusal] ?? 'That didn’t go through. Try again in a moment.');
        return false;
      }
      if (data.meeting) setMeeting(data.meeting);
      if (success) setNotice(success);
      return true;
    } finally {
      setBusy(false);
    }
  }, [encounterId]);

  if (state === 'loading') {
    return <Shell><div className="flex justify-center py-24"><Loader2 className="w-6 h-6 text-slate-500 animate-spin" /></div></Shell>;
  }
  if (state === 'missing' || !meeting) {
    return (
      <Shell>
        <div className="py-24 text-center space-y-3">
          <p className="text-slate-300">This meeting opens for the people who were there.</p>
          <button onClick={() => (window.history.length > 1 ? router.back() : router.push('/maia'))} className="text-sm text-amber-400 hover:underline">Go back</button>
        </div>
      </Shell>
    );
  }

  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;

  return (
    <Shell>
      <header className="flex items-center gap-3 mb-6">
        <button onClick={() => (window.history.length > 1 ? router.back() : router.push('/maia'))} aria-label="Back" className="text-slate-500 hover:text-slate-300">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-white text-lg font-medium truncate">{meeting.title}</h1>
          <p className="text-xs text-slate-500">Meeting review · {meeting.participants.map((p) => p.displayName).join(', ')}</p>
        </div>
      </header>

      {notice && (
        <div role="status" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">{notice}</div>
      )}

      <HowThisWorks />

      {me && <ChoicesCard meeting={meeting} busy={busy} act={act} />}

      {meeting.viewer.kind === 'grantee' && (
        <p className="mb-6 text-sm text-slate-400">You were given review access by everyone who was there. You see the shared record and what was decided.</p>
      )}

      {(meeting.viewer.kind === 'grantee' || me?.joined) && (
        <>
          {meeting.sinceLastMet && <SinceWeLastMet since={meeting.sinceLastMet} />}
          <IntentionCard meeting={meeting} busy={busy} act={act} />
          <WhoHasAnswered meeting={meeting} />
          {me && !meeting.hasRecord && <BringMeeting busy={busy} act={act} />}
          {meeting.hasRecord && (
            <RecordSection meeting={meeting} busy={busy} act={act} selected={selected} setSelected={setSelected} />
          )}
          <DecisionsSection meeting={meeting} busy={busy} act={act} selected={selected} clearSelected={() => setSelected([])} />
          <NotesSection meeting={meeting} busy={busy} act={act} />
          {me && <AccessSection meeting={meeting} busy={busy} act={act} />}
          <p className="mt-10 text-xs text-slate-500">MAIA joins meeting reviews in a later step. Everything here is your team’s own work.</p>
        </>
      )}
    </Shell>
  );
}

type Act = (payload: Record<string, unknown>, success?: string) => Promise<boolean>;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#1a1a2e]">
      <div className="max-w-3xl mx-auto px-4 py-6 pb-32">{children}</div>
    </div>
  );
}

function Card({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-slate-200">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Button({ children, onClick, disabled, tone = 'plain' }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; tone?: 'plain' | 'primary' | 'quiet' }) {
  const tones = {
    primary: 'bg-amber-500/90 text-slate-950 hover:bg-amber-400',
    plain: 'border border-slate-700 text-slate-200 hover:border-slate-500',
    quiet: 'text-slate-400 hover:text-slate-200',
  };
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`rounded-lg px-3 py-1.5 text-sm transition-colors disabled:opacity-50 ${tones[tone]}`}>
      {children}
    </button>
  );
}

// ─── How this review works (S2 disclosure) ───────────────────────────────────

/**
 * Every line here is checked against the code (meeting store, policy, account deletion).
 * Keep it to what the code does today; widen it only with the code.
 */
function HowThisWorks() {
  const [open, setOpen] = useState(false);
  return (
    <Card
      title="How this review works"
      aside={<button onClick={() => setOpen(!open)} className="text-xs text-slate-400 hover:text-slate-200">{open ? 'Hide' : 'Show'}</button>}
    >
      <p className="text-xs text-slate-400">A people-only review: the people who were there read the record and decide together.</p>
      {open && (
        <ul className="mt-3 space-y-1.5 text-xs text-slate-400 list-disc pl-4">
          <li>The record is for the people who were there, plus anyone from your Co-Lab you all agree to invite.</li>
          <li>The meeting is kept as lines, one per speaker. A line joins the shared record once someone matches it to its speaker and that speaker says yes to keeping their words.</li>
          <li>You can withdraw your words at any time. The lines matched to you leave the record for everyone, along with anything that rested on them.</li>
          <li>Your notes stay private until you share one, and you can delete any note you wrote.</li>
          <li>You can leave a meeting at any time. Your private notes and your intention leave with you, along with proposals of yours the group has yet to accept and your latest wording on items still open. Review requests still waiting close, and anyone can ask again. What the group accepted stays with the group. Your words stay in the record, and you can withdraw them at any time, before or after you leave.</li>
          <li>When you close your Soullab account, you leave every meeting in the same way, your words are withdrawn, and all your notes are removed.</li>
        </ul>
      )}
    </Card>
  );
}

// ─── Since we last met, and the intention ────────────────────────────────────

const SINCE_KIND_COPY = { decision: 'Decided', commitment: 'Committed', open_question: 'Still open' } as const;

function SinceWeLastMet({ since }: { since: SinceLastMet }) {
  return (
    <Card title="Since we last met">
      <p className="mb-2 text-xs text-slate-500">From “{since.title}”: what the group accepted, and the questions it left open.</p>
      <ul className="space-y-2">
        {since.items.map((i) => (
          <li key={i.id} className="rounded-lg border border-slate-800 px-3 py-2">
            <p className="text-xs text-slate-500">
              {SINCE_KIND_COPY[i.kind]}
              {i.acceptedByName && <> · accepted by <span className="text-slate-300">{i.acceptedByName}</span></>}
            </p>
            <p className="mt-1 text-sm text-slate-100">{i.text}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function IntentionCard({ meeting, busy, act }: { meeting: MeetingView; busy: boolean; act: Act }) {
  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(meeting.intention?.text ?? '');
  if (!me && !meeting.intention) return null;
  return (
    <Card title="Our intention">
      {meeting.intention && !editing && (
        <>
          <p className="whitespace-pre-wrap text-sm text-slate-100">{meeting.intention.text}</p>
          <p className="mt-1 text-xs text-slate-500">Set by {meeting.intention.setByName}</p>
        </>
      )}
      {!meeting.intention && !editing && (
        <p className="text-xs text-slate-500">Say in a sentence what the group means to do with this meeting.</p>
      )}
      {me && !editing && (
        <div className="mt-2"><Button tone="quiet" disabled={busy} onClick={() => { setText(meeting.intention?.text ?? ''); setEditing(true); }}>{meeting.intention ? 'Change it' : 'Add an intention'}</Button></div>
      )}
      {me && editing && (
        <div className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} placeholder="What we mean to do with this meeting" className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />
          <div className="flex justify-end gap-2">
            <Button tone="quiet" onClick={() => setEditing(false)}>Close</Button>
            <Button tone="primary" disabled={busy} onClick={async () => { if (await act({ action: 'intention', text }, text.trim() ? 'Intention saved.' : 'Intention cleared.')) setEditing(false); }}>Save</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── Your choices ────────────────────────────────────────────────────────────

const ANSWER_COPY: Record<OwnAnswer, string> = { yes: 'Yes', no: 'No for now', withdrawn: 'Withdrawn', not_yet: 'Waiting for you' };

function ChoicesCard({ meeting, busy, act }: { meeting: MeetingView; busy: boolean; act: Act }) {
  const mine = meeting.myConsent!;
  const joined = mine.join === 'yes';
  const [open, setOpen] = useState(!joined);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // After leaving, the person can still withdraw their words (a separate choice, F1).
  const left = mine.join === 'withdrawn';
  const shown = joined ? PURPOSES
    : left && mine.retain_transcript === 'yes' ? (['join', 'retain_transcript'] as MeetingPurpose[])
    : (['join'] as MeetingPurpose[]);

  return (
    <Card
      title="Your choices for this meeting"
      aside={joined ? <button onClick={() => setOpen(!open)} className="text-xs text-slate-400 hover:text-slate-200">{open ? 'Hide' : 'Show'}</button> : null}
    >
      {!open && <p className="text-xs text-slate-500">Only you see your answers. Others see that you have answered.</p>}
      {open && (
        <div className="space-y-3">
          {shown.map((p) => (
            <div key={p} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-slate-200">{PURPOSE_COPY[p].title}</p>
                <p className="text-xs text-slate-500">{PURPOSE_COPY[p].detail}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-slate-400">{p === 'join' && left ? 'You left' : ANSWER_COPY[mine[p]]}</span>
                {(mine[p] === 'not_yet' || mine[p] === 'no') && (
                  <Button tone="primary" disabled={busy} onClick={() => act({ action: 'consent', purpose: p, answer: 'grant' })}>Yes</Button>
                )}
                {mine[p] === 'not_yet' && (
                  <Button disabled={busy} onClick={() => act({ action: 'consent', purpose: p, answer: 'refuse' })}>No</Button>
                )}
                {mine[p] === 'yes' && p === 'retain_transcript' && (
                  <Button tone="quiet" disabled={busy} onClick={() => setConfirming(true)}>Withdraw my words</Button>
                )}
                {mine[p] === 'yes' && p === 'join' && (
                  <Button tone="quiet" disabled={busy} onClick={() => setLeaving(true)}>Leave this meeting</Button>
                )}
                {mine[p] === 'yes' && p !== 'retain_transcript' && p !== 'join' && (
                  <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'consent', purpose: p, answer: 'revoke' })}>Withdraw</Button>
                )}
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500">Only you see your answers. Others see that you have answered. Declining is an ordinary choice.</p>
          {leaving && (
            <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-300 space-y-2">
              <p>Your private notes and your intention leave with you, along with proposals of yours the group has yet to accept and your latest wording on items still open.</p>
              <p>Review requests still waiting close, and anyone can ask again. Reviewers already agreed keep their access.</p>
              <p>Anything only you accepted goes back to the group as a proposal. What the group accepted stays with the group.</p>
              <p>Your words stay in the record. You can withdraw them now or at any later time.</p>
              <p>This is final for this meeting.</p>
              <div className="flex gap-2">
                <Button tone="primary" disabled={busy} onClick={async () => { if (await act({ action: 'consent', purpose: 'join', answer: 'revoke' }, 'You have left this meeting.')) setLeaving(false); }}>Leave this meeting</Button>
                <Button tone="quiet" onClick={() => setLeaving(false)}>Stay</Button>
              </div>
            </div>
          )}
          {confirming && (
            <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-300 space-y-2">
              <p>Your lines leave the record for everyone and show as “withdrawn by the speaker”.</p>
              <p>Any decision that rested on your lines is set aside, even when it is worded differently. Someone can write it again in their own words.</p>
              <p>This is final for this meeting.</p>
              <div className="flex gap-2">
                <Button tone="primary" disabled={busy} onClick={async () => { if (await act({ action: 'consent', purpose: 'retain_transcript', answer: 'revoke' }, 'Your words are withdrawn.')) setConfirming(false); }}>Withdraw my words</Button>
                <Button tone="quiet" onClick={() => setConfirming(false)}>Keep them</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function WhoHasAnswered({ meeting }: { meeting: MeetingView }) {
  return (
    <Card title="Who has answered" aside={<Users className="w-4 h-4 text-slate-500" />}>
      <ul className="flex flex-wrap gap-2">
        {meeting.consent.map((c) => (
          <li key={c.participantId} className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">
            {c.displayName} · {c.notYet.length === 0 ? 'answered' : `${c.answered.length} of ${c.answered.length + c.notYet.length} answered`}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ─── Bring a meeting ─────────────────────────────────────────────────────────

function BringMeeting({ busy, act }: { busy: boolean; act: Act }) {
  const [text, setText] = useState('');
  return (
    <Card title="Bring a meeting">
      <p className="mb-2 text-xs text-slate-500">Paste the notes or transcript, one line per speaker, like “Ada: let’s start with the cover”. You see it first; each person’s lines join the shared record once they say yes to keeping their words.</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-200 placeholder:text-slate-600"
        placeholder={'Ada: Welcome, everyone.\nBram: I have the launch dates.'}
      />
      <div className="mt-2 flex justify-end">
        <Button tone="primary" disabled={busy || !text.trim()} onClick={() => act({ action: 'import', text }, 'The meeting is here. Now match each speaker to a person.')}>Bring it in</Button>
      </div>
    </Card>
  );
}

// ─── The record ──────────────────────────────────────────────────────────────

const STATUS_COPY = { claimed: 'matched', corrected: 'corrected', confirmed: 'confirmed by them' } as const;

function RecordSection({ meeting, busy, act, selected, setSelected }: { meeting: MeetingView; busy: boolean; act: Act; selected: string[]; setSelected: (v: string[]) => void }) {
  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;
  const unmatched = useMemo(() => {
    const byLabel = new Map<string, string[]>();
    for (const t of meeting.turns) {
      if (t.state === 'withdrawn' || t.speaker) continue;
      const key = t.label ?? '(no name)';
      byLabel.set(key, [...(byLabel.get(key) ?? []), t.id]);
    }
    return [...byLabel.entries()];
  }, [meeting.turns]);

  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <Card title="The record">
      {me && unmatched.length > 0 && (
        <div className="mb-4 rounded-lg border border-slate-700 p-3 space-y-2">
          <p className="text-xs text-slate-400">Match each speaker name to a person yourselves.</p>
          {unmatched.map(([label, ids]) => (
            <div key={label} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-300">“{label}”</span>
              <span className="text-xs text-slate-500">{ids.length} line{ids.length === 1 ? '' : 's'} →</span>
              <select
                disabled={busy}
                defaultValue=""
                onChange={(e) => e.target.value && act({ action: 'speaker', turnIds: ids, participantId: e.target.value })}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200"
                aria-label={`Who is ${label}`}
              >
                <option value="">Choose a person</option>
                {meeting.participants.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {meeting.heldCount > 0 && (
        <p className="mb-3 text-xs text-slate-500">{meeting.heldCount} line{meeting.heldCount === 1 ? ' is' : 's are'} held back: someone once matched to {meeting.heldCount === 1 ? 'it' : 'them'} withdrew their words or left.{me ? ` Anything resting on ${meeting.heldCount === 1 ? 'it' : 'them'} can be written again in your own words.` : ''}</p>
      )}
      {meeting.waitingCount > 0 && (
        <p className="mb-3 text-xs text-slate-500">{meeting.waitingCount} more line{meeting.waitingCount === 1 ? '' : 's'} will appear once their speakers say yes to keeping their words.</p>
      )}

      <ol className="space-y-2">
        {meeting.turns.map((t) => (
          <TurnRow key={t.id} turn={t} meeting={meeting} busy={busy} act={act} selectable={!!me && t.state === 'shared'} checked={selected.includes(t.id)} onToggle={() => toggle(t.id)} />
        ))}
      </ol>
      {me && selected.length > 0 && (
        <p className="mt-3 text-xs text-amber-300">{selected.length} line{selected.length === 1 ? '' : 's'} chosen. Write what was decided below.</p>
      )}
    </Card>
  );
}

function TurnRow({ turn, meeting, busy, act, selectable, checked, onToggle }: { turn: TurnView; meeting: MeetingView; busy: boolean; act: Act; selectable: boolean; checked: boolean; onToggle: () => void }) {
  const [fixing, setFixing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;

  if (turn.state === 'withdrawn') {
    return <li className="rounded-lg border border-dashed border-slate-800 px-3 py-2 text-xs italic text-slate-500">Withdrawn by the speaker</li>;
  }
  const mineToConfirm = me && turn.speaker?.participantId === me.participantId && turn.speaker.status !== 'confirmed';
  // F4: someone once named for this line, now matched to another person, can say so themselves.
  const myName = me ? meeting.participants.find((p) => p.id === me.participantId)?.displayName : undefined;
  const lastEntry = turn.history[turn.history.length - 1];
  const canRelease = !!me && !!turn.speaker && turn.speaker.participantId !== me.participantId && !!myName
    && turn.history.some((h) => h.speakerName === myName) && !(lastEntry && lastEntry.byName === myName && lastEntry.speakerName !== myName);
  return (
    <li className={`rounded-lg border px-3 py-2 ${checked ? 'border-amber-500/50 bg-amber-500/5' : 'border-slate-800'}`}>
      <div className="flex items-start gap-3">
        {selectable && (
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label="Use this line" className="mt-1 accent-amber-500" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 text-xs">
            <span className="text-slate-500">{turn.index + 1}</span>
            {turn.speaker
              ? <span className="text-slate-200">{turn.speaker.displayName}</span>
              : <span className="text-slate-400">“{turn.label ?? 'no name'}”, not matched yet</span>}
            {turn.speaker && <button onClick={() => setShowHistory(!showHistory)} className="text-slate-500 hover:text-slate-300">{STATUS_COPY[turn.speaker.status]}</button>}
            {turn.state === 'only_you' && <span className="inline-flex items-center gap-1 text-slate-500"><Lock className="w-3 h-3" />only you see this yet</span>}
          </div>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{turn.text}</p>
          {showHistory && turn.history.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
              {turn.history.map((h, i) => <li key={i}>{h.speakerName} · {STATUS_COPY[h.status]} by {h.byName}</li>)}
            </ul>
          )}
          {me && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {mineToConfirm && <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'confirm_speaker', turnId: turn.id })}><span className="inline-flex items-center gap-1"><Check className="w-3 h-3" />That’s me</span></Button>}
              {turn.speaker && !fixing && <Button tone="quiet" disabled={busy} onClick={() => setFixing(true)}>This was someone else</Button>}
              {canRelease && <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'speaker', turnIds: [turn.id], participantId: turn.speaker!.participantId }, `Noted: this line is ${turn.speaker!.displayName}’s.`)}>It was {turn.speaker!.displayName}’s line</Button>}
              {fixing && (
                <select
                  autoFocus
                  defaultValue=""
                  onChange={async (e) => { if (e.target.value && await act({ action: 'speaker', turnIds: [turn.id], participantId: e.target.value })) setFixing(false); }}
                  onBlur={() => setFixing(false)}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200"
                  aria-label="Who said this"
                >
                  <option value="">Who said this?</option>
                  {meeting.participants.filter((p) => p.id !== turn.speaker?.participantId).map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                </select>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

// ─── Decisions ───────────────────────────────────────────────────────────────

function DecisionsSection({ meeting, busy, act, selected, clearSelected }: { meeting: MeetingView; busy: boolean; act: Act; selected: string[]; clearSelected: () => void }) {
  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;
  const held = meeting.contributions.filter((c) => c.held);
  const live = meeting.contributions.filter((c) => !c.held);
  const accepted = live.filter((c) => c.status === 'accepted');
  const proposed = live.filter((c) => c.status === 'proposed' && c.kind !== 'open_question');
  const questions = live.filter((c) => c.status === 'proposed' && c.kind === 'open_question');
  const setAside = live.filter((c) => c.status === 'quarantined');

  return (
    <Card title="What we decided">
      {accepted.length === 0 && proposed.length === 0 && <p className="mb-3 text-xs text-slate-500">Decisions appear here once someone writes one and a person accepts it.</p>}
      <ul className="space-y-2">
        {accepted.map((c) => <ContributionRow key={c.id} c={c} />)}
      </ul>

      {proposed.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-xs uppercase tracking-wide text-slate-500">Proposed</h3>
          <ul className="space-y-2">
            {proposed.map((c) => (
              <ContributionRow key={c.id} c={c}>
                {me && (
                  <div className="mt-2 flex gap-2">
                    <Button tone="primary" disabled={busy} onClick={() => act({ action: 'accept', contributionId: c.id }, `Recorded as decided, accepted by ${me.displayName}.`)}>We decided this</Button>
                    <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'decline', contributionId: c.id })}>Not now</Button>
                  </div>
                )}
              </ContributionRow>
            ))}
          </ul>
        </div>
      )}

      {questions.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-xs uppercase tracking-wide text-slate-500">Open questions</h3>
          <ul className="space-y-2">
            {questions.map((c) => (
              <ContributionRow key={c.id} c={c}>
                {me && <div className="mt-2"><Button tone="quiet" disabled={busy} onClick={() => act({ action: 'decline', contributionId: c.id })}>Settled</Button></div>}
              </ContributionRow>
            ))}
          </ul>
        </div>
      )}

      {me && setAside.map((c) => <SetAside key={c.id} c={c} busy={busy} act={act} />)}
      {held.map((c) => <SetAside key={c.id} c={c} busy={busy} act={act} held canWrite={!!me} />)}

      {me && <Propose busy={busy} act={act} selected={selected} clearSelected={clearSelected} />}
    </Card>
  );
}

function ContributionRow({ c, children }: { c: ContributionView; children?: React.ReactNode }) {
  return (
    <li className="rounded-lg border border-slate-800 px-3 py-2">
      <p className="text-xs text-slate-500">
        {KIND_COPY[c.kind]}
        {c.status === 'accepted' && c.acceptedByName && <> · accepted by <span className="text-slate-300">{c.acceptedByName}</span></>}
        {c.status === 'proposed' && <> · written by {c.authoredByName}</>}
        {c.basis === 'derived' && c.dependsOn.length > 0 && <> · from line{c.dependsOn.length === 1 ? '' : 's'} {c.dependsOn.map((i) => i + 1).join(', ')}</>}
        {c.basis === 'independent' && <> · stands on its own</>}
      </p>
      <p className="mt-1 text-sm text-slate-100">{c.text}</p>
      {c.basis === 'independent' && c.basisNote && <p className="mt-1 text-xs text-slate-400">Basis: {c.basisNote}</p>}
      {children}
    </li>
  );
}

function SetAside({ c, busy, act, held = false, canWrite = true }: { c: ContributionView; busy: boolean; act: Act; held?: boolean; canWrite?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [basisNote, setBasisNote] = useState('');
  return (
    <div className="mt-4 rounded-lg border border-dashed border-slate-700 p-3 text-sm">
      {held
        ? <p className="text-slate-300">A {KIND_COPY[c.kind].toLowerCase()}{c.acceptedByName ? `, accepted by ${c.acceptedByName},` : ''} rests on a line that is held back, so it is held with it.</p>
        : <p className="text-slate-300">A {KIND_COPY[c.kind].toLowerCase()} rested on words that were withdrawn, so it is set aside for everyone.</p>}
      {canWrite && <p className="text-xs text-slate-500">Anyone here can write it again in their own words, on their own grounds.</p>}
      {canWrite && !open && <div className="mt-2"><Button disabled={busy} onClick={() => setOpen(true)}>Write it in my own words</Button></div>}
      {open && (
        <div className="mt-3 space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="In your own words" className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />
          <input value={basisNote} onChange={(e) => setBasisNote(e.target.value)} placeholder="Why it stands on its own" className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />
          <div className="flex gap-2">
            <Button tone="primary" disabled={busy || !text.trim() || !basisNote.trim()} onClick={async () => { if (await act({ action: 'revise', contributionId: c.id, text, basis: 'independent', dependsOn: [], basisNote }, 'Written again. It becomes a decision once someone accepts it.')) setOpen(false); }}>Propose it</Button>
            <Button tone="quiet" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Propose({ busy, act, selected, clearSelected }: { busy: boolean; act: Act; selected: string[]; clearSelected: () => void }) {
  const [kind, setKind] = useState<'decision' | 'commitment' | 'open_question'>('decision');
  const [text, setText] = useState('');
  const [basisNote, setBasisNote] = useState('');
  const fromLines = selected.length > 0;
  return (
    <div className="mt-5 border-t border-slate-800 pt-4 space-y-2">
      <div className="flex flex-wrap gap-2">
        {(['decision', 'commitment', 'open_question'] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`rounded-full px-3 py-1 text-xs ${kind === k ? 'bg-slate-700 text-white' : 'border border-slate-700 text-slate-400'}`}>{KIND_COPY[k]}</button>
        ))}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={kind === 'open_question' ? 'What is still open?' : 'What was decided?'} className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />
      {fromLines
        ? <p className="text-xs text-slate-400">From {selected.length} chosen line{selected.length === 1 ? '' : 's'} in the record.</p>
        : <input value={basisNote} onChange={(e) => setBasisNote(e.target.value)} placeholder="Choose lines in the record, or say what this rests on" className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />}
      <div className="flex justify-end">
        <Button
          tone="primary"
          disabled={busy || !text.trim() || (!fromLines && !basisNote.trim())}
          onClick={async () => {
            const ok = await act(
              { action: 'propose', kind, text, basis: fromLines ? 'derived' : 'independent', dependsOn: fromLines ? selected : [], basisNote: fromLines ? '' : basisNote },
              kind === 'open_question' ? 'Added to open questions.' : 'Proposed. It becomes a decision once someone accepts it.',
            );
            if (ok) { setText(''); setBasisNote(''); clearSelected(); }
          }}
        >
          Propose
        </Button>
      </div>
    </div>
  );
}

// ─── Notes ───────────────────────────────────────────────────────────────────

function NotesSection({ meeting, busy, act }: { meeting: MeetingView; busy: boolean; act: Act }) {
  const me = meeting.viewer.kind === 'participant' ? meeting.viewer : null;
  const [body, setBody] = useState('');
  const mine = meeting.notes.filter((n) => n.mine && n.visibility === 'private');
  const shared = meeting.notes.filter((n) => n.visibility === 'shared');
  return (
    <>
      {me && (
        <Card title="My notes" aside={<Lock className="w-4 h-4 text-slate-500" />}>
          <p className="mb-2 text-xs text-slate-500">Private to you. Share one with the group whenever you choose.</p>
          <ul className="space-y-2">
            {mine.map((n) => (
              <li key={n.id} className="rounded-lg border border-slate-800 px-3 py-2">
                <p className="whitespace-pre-wrap text-sm text-slate-200">{n.body}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'share_note', noteId: n.id }, 'Shared with the group as your note.')}>Share with the group</Button>
                  <DeleteNote noteId={n.id} busy={busy} act={act} />
                </div>
              </li>
            ))}
          </ul>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="A thought for yourself" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 text-sm text-slate-200" />
          <div className="mt-2 flex justify-end">
            <Button disabled={busy || !body.trim()} onClick={async () => { if (await act({ action: 'note', body, visibility: 'private' })) setBody(''); }}>Keep note</Button>
          </div>
        </Card>
      )}
      {shared.length > 0 && (
        <Card title="Shared notes">
          <ul className="space-y-2">
            {shared.map((n) => (
              <li key={n.id} className="rounded-lg border border-slate-800 px-3 py-2">
                <p className="text-xs text-slate-500">{n.authorName}</p>
                <p className="whitespace-pre-wrap text-sm text-slate-200">{n.body}</p>
                {me && n.mine && <div className="mt-1"><DeleteNote noteId={n.id} busy={busy} act={act} /></div>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function DeleteNote({ noteId, busy, act }: { noteId: string; busy: boolean; act: Act }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) return <Button tone="quiet" disabled={busy} onClick={() => setConfirming(true)}>Delete</Button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-slate-400">
      This removes the note from the meeting.
      <Button tone="primary" disabled={busy} onClick={async () => { if (await act({ action: 'delete_note', noteId }, 'Note deleted.')) setConfirming(false); }}>Delete note</Button>
      <Button tone="quiet" onClick={() => setConfirming(false)}>Keep it</Button>
    </span>
  );
}

// ─── Review access ───────────────────────────────────────────────────────────

function AccessSection({ meeting, busy, act }: { meeting: MeetingView; busy: boolean; act: Act }) {
  const [username, setUsername] = useState('');
  return (
    <Card title="Who else may review">
      <p className="mb-2 text-xs text-slate-500">Someone from your Co-Lab who wasn’t there can review once everyone who was there agrees.</p>
      <ul className="space-y-2">
        {meeting.grants.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 px-3 py-2 text-sm">
            <span className="text-slate-200">{g.recipientName} <span className="text-xs text-slate-500">· {g.active ? 'can review' : `${g.approvedCount} of ${g.participantCount} agreed`}</span></span>
            {g.myApproval !== 'approve' && <Button disabled={busy} onClick={() => act({ action: 'grant_decision', grantId: g.id, decision: 'approve' })}>Agree</Button>}
            {g.myApproval === 'approve' && <Button tone="quiet" disabled={busy} onClick={() => act({ action: 'grant_decision', grantId: g.id, decision: 'decline' })}>Take back my agreement</Button>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Their username" className="flex-1 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-sm text-slate-200" />
        <Button disabled={busy || !username.trim()} onClick={async () => { if (await act({ action: 'grant', username }, 'Asked. They can review once everyone agrees.')) setUsername(''); }}>Ask the group</Button>
      </div>
    </Card>
  );
}
