/**
 * POST /api/team/invite/[token]/register — retained path, no account creation.
 *
 * An account is created in one place only: the emailed-code flow (email-code, then verify, then
 * register-email). Accepting a team invitation acts on the signed-in member, so this path serves the
 * same handler as POST /api/team/invite/[token]: it needs a session, and the signed-in member's email
 * must equal the invited email.
 */
export { POST } from '../route';

export const dynamic = 'force-dynamic';
