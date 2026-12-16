import { createPayload, formValues, updatePayload } from '../contactForm';
import type { OpsContact } from '../types';

const contact: OpsContact = {
  id: 'c1',
  name: 'Test Person',
  email: 'test@example.com',
  contact_type: 'partner',
  pipeline_stage: 'exploring',
  source: null,
  intent: null,
  member_id: null,
  notes: null,
  last_contacted: null,
  next_action: 'Send the outline',
  next_action_date: '2026-12-20T12:00:00.000Z',
  metadata: {},
  deleted_at: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

describe('founder contact form payloads', () => {
  it('sends nothing when nothing changed', () => {
    expect(updatePayload(contact, formValues(contact))).toEqual({});
  });

  it('sends only the changed fields, storing the day at noon UTC', () => {
    const values = { ...formValues(contact), next_action_date: '2027-01-05' };
    expect(updatePayload(contact, values)).toEqual({
      next_action_date: '2027-01-05T12:00:00.000Z',
    });
  });

  it('clears a field with null', () => {
    const values = { ...formValues(contact), next_action: '  ', next_action_date: '', email: '' };
    expect(updatePayload(contact, values)).toEqual({
      next_action: null,
      next_action_date: null,
      email: null,
    });
  });

  it('leaves blank fields out of a new contact', () => {
    const values = { ...formValues(null), name: '  New Person ', next_action_date: '2026-12-22' };
    expect(createPayload(values)).toEqual({
      name: 'New Person',
      contact_type: 'lead',
      pipeline_stage: 'new',
      next_action_date: '2026-12-22T12:00:00.000Z',
    });
  });
});
