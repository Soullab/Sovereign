/**
 * The team invitation page does not create accounts. A signed-in member accepts; anyone else is sent to sign in
 * by emailed code and returns to the invitation. Source-level check of the client and its server twin.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const client = read('components/team/InviteAcceptClient.tsx');
const registerRoute = read('app/api/team/invite/[token]/register/route.ts');
const acceptRoute = read('app/api/team/invite/[token]/route.ts');

describe('team invitation client', () => {
  it('has no registration form and does not post to /register', () => {
    expect(client).not.toContain('/register');
    expect(client).not.toContain('type="password"');
    expect(client).not.toContain('Create account & join');
  });

  it('sends a person without a session to the emailed-code sign-in and back, with no email in the URL', () => {
    expect(client).toContain('/signin?method=code&next=');
    expect(client).not.toMatch(/signin[^\n]*email=/);
    expect(client).toContain("d.code === 'SIGN_IN_REQUIRED'");
  });
});

describe('team invitation server', () => {
  it('the /register path serves the accept handler and writes no member', () => {
    expect(registerRoute).toMatch(/export \{ POST \} from '\.\.\/route'/);
    expect(registerRoute).not.toMatch(/INSERT INTO members|insertMemberWithProvenEmail|createSession|hashPassword/);
  });

  it('accept answers 401 with a stable code when there is no session', () => {
    const post = acceptRoute.slice(acceptRoute.indexOf('export async function POST'));
    expect(post.indexOf("code: 'SIGN_IN_REQUIRED'")).toBeGreaterThan(-1);
    expect(post.indexOf("code: 'SIGN_IN_REQUIRED'")).toBeLessThan(post.indexOf('FROM team_invites'));
  });
});
