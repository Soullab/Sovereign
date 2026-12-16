/**
 * Founder contact form <-> /api/founder/contacts payloads.
 *
 * next_action_date is TIMESTAMPTZ but the founder picks a calendar day. It is
 * stored at noon UTC so the day reads back the same in every US time zone.
 */

import type { ContactType, OpsContact, PipelineStage } from './types';

export interface ContactFormValues {
  name: string;
  email: string;
  contact_type: ContactType;
  pipeline_stage: PipelineStage;
  next_action: string;
  /** YYYY-MM-DD, or '' for none. */
  next_action_date: string;
  notes: string;
}

export function formValues(contact: OpsContact | null): ContactFormValues {
  return {
    name: contact?.name ?? '',
    email: contact?.email ?? '',
    contact_type: contact?.contact_type ?? 'lead',
    pipeline_stage: contact?.pipeline_stage ?? 'new',
    next_action: contact?.next_action ?? '',
    next_action_date: contact?.next_action_date?.slice(0, 10) ?? '',
    notes: contact?.notes ?? '',
  };
}

const toStored = (day: string): string => `${day}T12:00:00.000Z`;

/** Body for POST: blank fields are left out. */
export function createPayload(values: ContactFormValues): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(values)) {
    const value = raw.trim();
    if (value) out[key] = key === 'next_action_date' ? toStored(value) : value;
  }
  return out;
}

/** Body for PATCH: only what changed; a cleared field is sent as null. */
export function updatePayload(
  contact: OpsContact,
  values: ContactFormValues,
): Record<string, string | null> {
  const before = formValues(contact);
  const out: Record<string, string | null> = {};
  for (const key of Object.keys(values) as (keyof ContactFormValues)[]) {
    const value = values[key].trim();
    if (value === before[key].trim()) continue;
    if (!value) out[key] = null;
    else out[key] = key === 'next_action_date' ? toStored(value) : value;
  }
  return out;
}
