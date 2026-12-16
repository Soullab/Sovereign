'use client';

import { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import type { OpsContact, PipelineStage } from '@/lib/founder/types';
import ContactForm from './ContactForm';

const STAGES: { key: PipelineStage; label: string; color: string }[] = [
  { key: 'new', label: 'New', color: 'var(--sl-text-muted)' },
  { key: 'contacted', label: 'Contacted', color: 'var(--sl-state-info)' },
  { key: 'exploring', label: 'Exploring', color: 'var(--sl-accent-admin)' },
  { key: 'committed', label: 'Committed', color: 'var(--sl-state-success)' },
  { key: 'active', label: 'Active', color: 'var(--sl-state-success)' },
  { key: 'churned', label: 'Churned', color: 'var(--sl-state-error)' },
];

export default function PipelinePage() {
  const [contacts, setContacts] = useState<OpsContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // undefined = closed, null = adding, contact = editing
  const [editing, setEditing] = useState<OpsContact | null | undefined>(undefined);

  useEffect(() => {
    fetch('/api/founder/contacts?limit=1000')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(d => setContacts(d.contacts || []))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  const saved = (contact: OpsContact) => {
    setContacts(list =>
      list.some(c => c.id === contact.id)
        ? list.map(c => (c.id === contact.id ? contact : c))
        : [contact, ...list],
    );
    setEditing(undefined);
  };

  const byStage = (stage: PipelineStage) => contacts.filter(c => c.pipeline_stage === stage);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--sl-text-primary)]">Pipeline</h1>
          <p className="text-sm text-[var(--sl-text-muted)]">Leads, partners, practitioners, beta testers</p>
        </div>
        <button type="button" onClick={() => setEditing(null)} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--sl-accent-admin)] text-white text-sm font-medium hover:opacity-90 transition-opacity">
          <Plus className="w-4 h-4" />
          Add Contact
        </button>
      </div>

      {failed && (
        <p role="alert" className="text-sm text-[var(--sl-state-error)]">
          Contacts could not be loaded. Check that you are signed in with a founder account.
        </p>
      )}

      {loading ? (
        <p className="text-sm text-[var(--sl-text-muted)]">Loading pipeline...</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {STAGES.map(stage => {
            const stageContacts = byStage(stage.key);
            return (
              <div key={stage.key} className="min-h-[200px]">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.color }} />
                    <span className="text-xs font-semibold text-[var(--sl-text-secondary)] uppercase tracking-wider">
                      {stage.label}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--sl-text-muted)]">{stageContacts.length}</span>
                </div>

                <div className="space-y-2">
                  {stageContacts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--sl-border-subtle)] p-4 text-center">
                      <p className="text-xs text-[var(--sl-text-muted)]">Empty</p>
                    </div>
                  ) : (
                    stageContacts.map(c => (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() => setEditing(c)}
                        className="block w-full text-left rounded-lg border border-[var(--sl-border-subtle)] bg-[var(--sl-bg-surface)] p-3 hover:border-[var(--sl-accent-admin)] transition-colors"
                      >
                        <p className="text-sm font-medium text-[var(--sl-text-primary)] truncate">
                          <span className="sr-only">Edit </span>{c.name}
                        </p>
                        {c.email && (
                          <p className="text-xs text-[var(--sl-text-muted)] truncate">{c.email}</p>
                        )}
                        <div className="flex items-center gap-2 mt-2">
                          <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--sl-bg-elevated)] text-[var(--sl-text-muted)]">
                            {c.contact_type}
                          </span>
                          {c.intent && (
                            <span className="text-xs text-[var(--sl-text-muted)]">{c.intent}</span>
                          )}
                        </div>
                        {c.next_action && (
                          <p className="text-xs text-[var(--sl-accent-admin)] mt-2 truncate">
                            Next: {c.next_action}
                          </p>
                        )}
                        {c.next_action_date && (
                          <p className="text-xs text-[var(--sl-text-muted)] mt-1">
                            Due {c.next_action_date.slice(0, 10)}
                          </p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing !== undefined && (
        <ContactForm
          key={editing?.id ?? 'new'}
          contact={editing}
          stages={STAGES}
          onSaved={saved}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}
