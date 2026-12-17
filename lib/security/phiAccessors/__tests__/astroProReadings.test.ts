/**
 * astro_pro_readings accessor, real crypto (no mock cipher, so the AAD binding
 * is genuinely proven). Mirrors lib/security/__tests__/practitionerClientNotes.test.ts.
 */
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { generateKey, clearKeyCache } from '@/lib/security/phiEncryption';
import { decryptReadingContent, encryptReadingContent } from '../astroProReadings';

const ROW = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const OTHER_ROW = '33333333-3333-4333-8333-333333333333';
const OTHER_OWNER = '99999999-9999-4999-8999-999999999999';
const ORIGINAL = process.env.PHI_ENCRYPTION_KEY;

beforeAll(() => { process.env.PHI_ENCRYPTION_KEY = generateKey(); clearKeyCache(); });
afterAll(() => {
  if (ORIGINAL === undefined) delete process.env.PHI_ENCRYPTION_KEY; else process.env.PHI_ENCRYPTION_KEY = ORIGINAL;
  clearKeyCache();
});

const doc = JSON.stringify({ v: 1, blocks: [{ id: 'a', kind: 'text', text: 'Her Moon in the eighth carries the grief of the autumn.' }] });

describe('astroProReadings accessor', () => {
  it('round-trips the document and stores no plaintext', () => {
    const { contentEnc, contentEncMeta } = encryptReadingContent(doc, { rowId: ROW, ownerMemberId: OWNER });
    expect(contentEnc).not.toContain('grief');
    expect(contentEncMeta).not.toContain('grief');
    expect(decryptReadingContent(contentEnc, contentEncMeta, { rowId: ROW, ownerMemberId: OWNER })).toBe(doc);
  });
  it('accepts metadata already parsed (as jsonb returns it)', () => {
    const { contentEnc, contentEncMeta } = encryptReadingContent(doc, { rowId: ROW, ownerMemberId: OWNER });
    expect(decryptReadingContent(contentEnc, JSON.parse(contentEncMeta), { rowId: ROW, ownerMemberId: OWNER })).toBe(doc);
  });
  it('fails when the row id differs (ciphertext moved to another row)', () => {
    const { contentEnc, contentEncMeta } = encryptReadingContent(doc, { rowId: ROW, ownerMemberId: OWNER });
    expect(() => decryptReadingContent(contentEnc, contentEncMeta, { rowId: OTHER_ROW, ownerMemberId: OWNER })).toThrow();
  });
  it('fails when the owner differs (ciphertext moved to another owner)', () => {
    const { contentEnc, contentEncMeta } = encryptReadingContent(doc, { rowId: ROW, ownerMemberId: OWNER });
    expect(() => decryptReadingContent(contentEnc, contentEncMeta, { rowId: ROW, ownerMemberId: OTHER_OWNER })).toThrow();
  });
  it('fails on tampered ciphertext rather than returning anything', () => {
    const { contentEnc, contentEncMeta } = encryptReadingContent(doc, { rowId: ROW, ownerMemberId: OWNER });
    const tampered = (contentEnc[0] === 'A' ? 'B' : 'A') + contentEnc.slice(1);
    expect(() => decryptReadingContent(tampered, contentEncMeta, { rowId: ROW, ownerMemberId: OWNER })).toThrow();
  });
});
