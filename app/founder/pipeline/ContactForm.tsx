'use client';

import { useEffect, useState } from 'react';
import { createPayload, formValues, updatePayload, type ContactFormValues } from '@/lib/founder/contactForm';
import type { ContactType, OpsContact, PipelineStage } from '@/lib/founder/types';

const TYPES: ContactType[] = ['lead', 'beta_tester', 'practitioner', 'partner', 'press', 'other'];

const FIELD =
  'mt-1 w-full rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-canvas)] px-3 py-2 text-sm text-[var(--sl-text-primary)]';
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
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
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4">
      <form
        onSubmit={save}
        role="dialog"
        aria-modal="true"
        aria-label={contact ? 'Edit contact' : 'Add contact'}
        className="my-8 w-full max-w-md space-y-3 rounded-xl border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-5"
      >
        <h2 className="text-lg font-semibold text-[var(--sl-text-primary)]">
          {contact ? 'Edit contact' : 'Add contact'}
        </h2>

        <label className={LABEL}>
          Name
          <input className={FIELD} value={values.name} onChange={set('name')} autoFocus />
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

        {error && <p role="alert" className="text-sm text-[var(--sl-state-error)]">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-[var(--sl-text-muted)]">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[var(--sl-accent-admin)] px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
