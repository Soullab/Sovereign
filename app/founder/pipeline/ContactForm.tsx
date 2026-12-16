'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { createPayload, formValues, updatePayload, type ContactFormValues } from '@/lib/founder/contactForm';
import type { ContactType, OpsContact, PipelineStage } from '@/lib/founder/types';

const TYPES: ContactType[] = ['lead', 'beta_tester', 'practitioner', 'partner', 'press', 'other'];

const FIELD =
  'mt-1 w-full rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-canvas)] px-3 py-2 text-base text-[var(--sl-text-primary)] [color-scheme:dark] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--sl-accent-admin)]';
const LABEL = 'block text-xs font-medium text-[var(--sl-text-secondary)]';

interface Props {
  /** null adds a new contact. */
  contact: OpsContact | null;
  stages: { key: PipelineStage; label: string }[];
  onSaved: (contact: OpsContact) => void;
  onClose: () => void;
}

export default function ContactForm({ contact, stages, onSaved, onClose }: Props) {
  const [values, setValues] = useState<ContactFormValues>(() => formValues(contact));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key: keyof ContactFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues(v => ({ ...v, [key]: e.target.value }));

  // A native modal dialog makes the board behind it inert and returns focus on close.
  const dialog = useRef<HTMLDialogElement>(null);
  // Layout effect: close() must run while the dialog is still in the page, or focus is not returned.
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    el?.querySelector('input')?.focus();
    return () => el?.close();
  }, []);

  // Closing waits for a save in flight, so its result is never lost or misapplied.
  const dismiss = () => { if (!saving) onClose(); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!values.name.trim()) { setError('A name is required.'); return; }

    const body = contact ? updatePayload(contact, values) : createPayload(values);
    if (contact && Object.keys(body).length === 0) { onClose(); return; }

    setSaving(true);
    setError('');
    try {
      const res = await fetch(
        contact ? `/api/founder/contacts/${contact.id}` : '/api/founder/contacts',
        {
          method: contact ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.contact) throw new Error(data.error || `Not saved (${res.status})`);
      onSaved(data.contact as OpsContact);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Not saved');
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label={contact ? 'Edit contact' : 'Add contact'}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); dismiss(); } }}
      onCancel={e => { e.preventDefault(); dismiss(); }}
      className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-0 backdrop:bg-black/60"
    >
      <form onSubmit={save} className="space-y-3 p-5">
        <h2 className="text-lg font-semibold text-[var(--sl-text-primary)]">
          {contact ? 'Edit contact' : 'Add contact'}
        </h2>

        <label className={LABEL}>
          Name
          <input className={FIELD} value={values.name} onChange={set('name')} />
        </label>
        <label className={LABEL}>
          Email
          <input className={FIELD} type="email" value={values.email} onChange={set('email')} />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className={LABEL}>
            Type
            <select className={FIELD} value={values.contact_type} onChange={set('contact_type')}>
              {TYPES.map(t => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
            </select>
          </label>
          <label className={LABEL}>
            Stage
            <select className={FIELD} value={values.pipeline_stage} onChange={set('pipeline_stage')}>
              {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        </div>

        <label className={LABEL}>
          Next action
          <input className={FIELD} value={values.next_action} onChange={set('next_action')} />
        </label>
        <label className={LABEL}>
          Next action date
          <input className={FIELD} type="date" value={values.next_action_date} onChange={set('next_action_date')} />
        </label>
        <label className={LABEL}>
          Notes
          <textarea className={FIELD} rows={3} value={values.notes} onChange={set('notes')} />
        </label>

        {(contact?.member_id || contact?.source === 'source-custody-migration') && (
          <p className="text-xs text-[var(--sl-text-muted)]">
            This contact is tied to access or mailing lists. Changing Type or Stage can change what this person can reach and which emails they get.
          </p>
        )}

        {error && <p role="alert" className="text-sm text-[var(--sl-state-error)]">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={dismiss} aria-disabled={saving} className="min-h-[44px] rounded-lg px-4 text-sm text-[var(--sl-text-muted)] aria-disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sl-accent-admin)]">
            Cancel
          </button>
          <button
            type="submit"
            aria-disabled={saving}
            className="min-h-[44px] rounded-lg bg-[var(--sl-accent-admin)] px-4 text-sm font-medium text-[var(--sl-bg-canvas)] aria-disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sl-accent-admin)]"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
