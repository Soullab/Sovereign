import type { RefusalCheck } from './harness';

/**
 * Refusal 03 — Request identity is never taken from a client-asserted claim.
 *
 * The identity resolver derives the member id ONLY from a validated
 * auth_sessions credential (session cookie or x-session-token). A bare
 * x-member-id / maia_member_id claim is honoured only if it matches the verified
 * session; a mismatch is rejected as impersonation. No request body is read.
 *
 * Re-anchored 2026-11-29 (LM-03): `0f726b4db` (2026-10-26) moved the session
 * lookup into `sessionCredentialAuthority.ts`, which also fails closed when two
 * presented credentials name different members. The three claims are unchanged.
 * The detector now follows identity into that module instead of matching the
 * retired `verifiedMemberId` local.
 */

const RESOLVER = 'lib/auth/getMemberFromRequest.ts';
const AUTHORITY = 'lib/auth/sessionCredentialAuthority.ts';

export const check: RefusalCheck = {
  id: 'R03',
  refusal: 'Request identity is never trusted from a client-asserted claim (body userId / bare header)',
  grade: 'A',
  enforcedBy: 'lib/auth/getMemberFromRequest.ts + lib/auth/sessionCredentialAuthority.ts — identity resolved only from a current, unrevoked auth_sessions token',
  evidence: 'authority ← resolveSessionCredentialAuthority (auth_sessions, revoked = FALSE, expires_at > NOW()); !authority.ok → null; no credential → ok:false; claim !== authority.memberId → null',
  violationAttempted: 'find identity being assigned from a non-session source, a missing no-session/impersonation guard, or a request-body read in the resolver',
  passingAuthorizes: 'the identity resolver derives member id only from a validated session credential',
  passingDoesNotAuthorize: 'that every route USES this resolver — route-level adoption is a separate check; this proves only the resolver never trusts a bare claim',
  hostileForkMustChange: 'make the resolver assign identity from the request body / a bare header, or delete the impersonation guard — visible diff',

  run(io) {
    const src = io.read(RESOLVER);
    const auth = io.read(AUTHORITY);

    // 1. Identity comes only from the session-credential authority, which reads only
    //    a current, unrevoked auth_sessions row. Every `authority` binding in the
    //    resolver is that call, every non-null return is authority.memberId, and the
    //    authority's memberId is the auth_sessions row's member_id.
    const bindings = [...src.matchAll(/const\s+authority\s*=\s*([^;(]+)\(/g)].map((m) => m[1].trim());
    const badBindings = bindings.filter((b) => b !== 'await resolveSessionCredentialAuthority');
    const returns = [...src.matchAll(/return\s+([^;]+);/g)].map((m) => m[1].trim());
    const badReturns = returns.filter(
      (r) => r !== 'null' && r !== 'authority.memberId' && r !== 'authority.ok ? authority.memberId : null',
    );
    const sessionOnly =
      /FROM\s+auth_sessions\s+s/.test(auth) &&
      /s\.session_token\s*=\s*\$1/.test(auth) &&
      /s\.revoked\s*=\s*FALSE/.test(auth) &&
      /s\.expires_at\s*>\s*NOW\(\)/.test(auth) &&
      /memberId:\s*authority\.member_id/.test(auth);
    if (bindings.length === 0 || returns.length === 0) {
      io.fail('No session-authority binding found', 'resolver shape changed — re-audit');
    } else if (badBindings.length > 0 || badReturns.length > 0) {
      io.fail('Identity assigned from a non-session source', [...badBindings, ...badReturns].join(' | '));
    } else if (!sessionOnly) {
      io.fail('Session authority no longer reads only a current, unrevoked auth_sessions row', 're-audit sessionCredentialAuthority');
    } else {
      io.pass(
        'Identity assigned only from session token / null',
        `${bindings.length} authority bindings, ${returns.length} returns, auth_sessions-only lookup`,
      );
    }

    // 2. No verified session → returns null (never falls through to a claim).
    if (
      /if\s*\(\s*!authority\.ok\s*\)\s*return\s+null/.test(src) &&
      /if\s*\(\s*tokens\.length\s*===\s*0\s*\)\s*return\s*\{\s*ok:\s*false/.test(auth) &&
      /if\s*\(\s*!row\s*\)\s*return\s*\{\s*ok:\s*false/.test(auth)
    ) {
      io.pass('Returns null when there is no verified session');
    } else {
      io.fail('Missing "no verified session → null" guard');
    }

    // 3. Mismatched identity claim is rejected as impersonation.
    //    Structural match: the `claim !== authority.memberId` guard block returns
    //    null at its first exit (non-greedy, robust to the console.warn between),
    //    and two credentials naming different members fail closed.
    if (
      /claims\.some\(\s*\(?\s*claim\s*\)?\s*=>\s*claim\s*!==\s*authority\.memberId\s*\)\s*\)\s*\{[\s\S]*?return\s+null/.test(src) &&
      /authority\.member_id\s*!==\s*row\.member_id\s*\)\s*\{\s*return\s*\{\s*ok:\s*false/.test(auth)
    ) {
      io.pass('Rejects mismatched identity claim (impersonation guard)');
    } else {
      io.fail('Missing impersonation-rejection guard');
    }

    // 4. Neither the resolver nor the authority reads a request body / json payload.
    if (/\.json\s*\(\s*\)|request\.body|req\.body|body\.userId/.test(src + '\n' + auth)) {
      io.fail('Request body referenced in identity resolver', 'possible body-derived identity');
    } else {
      io.pass('No request body read in identity resolver');
    }
  },
};
