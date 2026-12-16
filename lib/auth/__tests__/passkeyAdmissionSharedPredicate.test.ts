/**
 * The two routes must share ONE admission predicate.
 *
 * The defect this repair closed was not only that a prefix admitted without an
 * invite — it was that `check` and `register` each carried their own copy of
 * the logic and had DRIFTED, so `check` promised an admission `register` would
 * (or would not) honour. Repairing the drift without removing the duplication
 * would fix today's divergence and leave tomorrow's free to reappear.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

/** Source with comments removed, so prose describing a pattern is not mistaken
 *  for the pattern itself. */
const code = (rel: string) =>
  read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const CHECK = 'app/api/members/check/route.ts';
const REGISTER = 'app/api/members/register/route.ts';
const EXPRESS_CHECK = 'apps/api/src/routes/members/check.ts';

describe('one predicate, two routes', () => {
  it.each([CHECK, REGISTER])('%s imports the shared admission module', (rel) => {
    expect(read(rel)).toMatch(/from\s*'@\/lib\/auth\/passkeyAdmission'/);
  });

  it.each([CHECK, REGISTER])('%s calls resolveAdmission', (rel) => {
    expect(read(rel)).toMatch(/resolveAdmission\(/);
  });

  it.each([CHECK, REGISTER])('%s no longer defines a local admission predicate', (rel) => {
    const src = code(rel);
    expect(src).not.toMatch(/function\s+isAdminPasskey/);
    expect(src).not.toMatch(/adminPrefixes\s*=/);
  });

  it('register no longer treats a missing invite as acceptable', () => {
    expect(code(REGISTER)).not.toMatch(/that's fine\s*-\s*continue/);
  });

  it('check never reports a valid invite without one existing', () => {
    const src = code(CHECK);
    // The only `inviteStatus: 'valid'` in CODE may sit inside the `admit` branch.
    const validMentions = src.match(/inviteStatus:\s*'valid'/g) ?? [];
    expect(validMentions).toHaveLength(1);
    const idx = src.indexOf("inviteStatus: 'valid'");
    const admitIdx = src.indexOf("admission.kind === 'admit'");
    expect(admitIdx).toBeGreaterThan(-1);
    expect(idx).toBeGreaterThan(admitIdx);
  });

  it('the format predicate is named as a format predicate', () => {
    const mod = code('lib/auth/passkeyAdmission.ts');
    expect(mod).toMatch(/export function hasAcceptedPasskeyFormat/);
    expect(mod).not.toMatch(/export function isAdminPasskey/);
  });

  it('registration still sets no role or tier from the passkey', () => {
    // The row is written by the shared helper; the route supplies the columns.
    const src = code(REGISTER);
    const call = src.slice(src.indexOf('insertMemberWithProvenEmail(client'), src.indexOf('returning: ['));
    expect(call.length).toBeGreaterThan(0);
    expect(call).toMatch(/passkey:/);
    expect(call).not.toMatch(/\broles\b/);
    expect(call).not.toMatch(/\btier\b/);

    // The helper's own INSERT names only the columns it was given plus the proven email.
    const helper = code('lib/auth/memberCreation.ts');
    const insert = helper.slice(helper.indexOf('INSERT INTO members'), helper.indexOf('RETURNING'));
    expect(insert.length).toBeGreaterThan(0);
    expect(insert).not.toMatch(/\broles\b/);
    expect(insert).not.toMatch(/\btier\b/);
  });

  it('public check surfaces do not disclose member identity fields', () => {
    for (const rel of [CHECK, EXPRESS_CHECK]) {
      const src = code(rel);
      expect(src).not.toMatch(/\busername\s*:/);
      expect(src).not.toMatch(/\bname\s*:/);
      expect(src).not.toMatch(/inviter(Name|Username)\s*:/);
    }
  });

  it('the standalone MAIA API has no format-only passkey authorization', () => {
    const src = code(EXPRESS_CHECK);
    expect(src).not.toMatch(/function\s+isAdminPasskey/);
    expect(src).not.toMatch(/adminPrefixes\s*=/);
    expect(src).not.toMatch(/isAdminPasskey\(/);
  });

  it('both public check surfaces carry abuse control', () => {
    expect(code(CHECK)).toMatch(/checkRateLimit\(/);
    expect(code(EXPRESS_CHECK)).toMatch(/allowCheckAttempt\(/);
  });

  it('public check surfaces are non-cacheable and the standalone API has a global ceiling', () => {
    expect(code(CHECK)).toMatch(/Cache-Control/);
    expect(code(EXPRESS_CHECK)).toMatch(/Cache-Control/);
    expect(code(EXPRESS_CHECK)).toMatch(/CHECK_GLOBAL_MAX/);
  });

  it('member routes do not log submitted passkey values', () => {
    for (const rel of [CHECK, REGISTER, EXPRESS_CHECK]) {
      const src = code(rel);
      expect(src).not.toMatch(/console\.(log|warn|error)[^\n]*(normalizedPasskey|passkey=\$\{passkey\})/);
    }
  });

});
