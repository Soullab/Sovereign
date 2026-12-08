/**
 * In-memory stand-in for the few tables the account-creation paths touch.
 * Test support only: members, one-use registration proofs, rate-limit buckets,
 * OAuth links. It records every statement so a test can assert order.
 */

type Row = Record<string, any>;

export interface FakeAuthDb {
  members: Row[];
  proofs: Map<string, Row>;
  oauthLinks: Row[];
  calls: { sql: string; params: unknown[] }[];
  buckets: Map<string, number>;
  /** buckets that have refused a call; a read-only peek sees only these */
  blocked: Set<string>;
  /** member_id -> true when `UPDATE auth_registration_proofs` consumed it */
  query: (sql: string, params?: any[]) => Promise<any>;
  transaction: <T>(fn: (client: { query: FakeAuthDb['query'] }) => Promise<T>) => Promise<T>;
  insertedMembers: () => Row[];
  memberInserts: () => { sql: string; params: unknown[] }[];
  reset: () => void;
}

export function createFakeAuthDb(): FakeAuthDb {
  const db = {} as FakeAuthDb;
  db.members = [];
  db.proofs = new Map();
  db.oauthLinks = [];
  db.calls = [];
  db.buckets = new Map();
  db.blocked = new Set();
  let seq = 0;
  const sessions = new Map<string, Row>();

  const result = (rows: Row[] = []) => ({ rows, rowCount: rows.length });

  db.query = async (sql: string, params: any[] = []) => {
    db.calls.push({ sql, params });

    // --- rate limiter: mirrors check_rate_limit(identifier, type, endpoint, threshold, window)
    if (sql.includes('check_rate_limit')) {
      const [id, type, endpoint, threshold] = params as [string, string, string, number];
      const key = `${type}|${id}|${endpoint}`;
      const count = (db.buckets.get(key) ?? 0) + 1;
      db.buckets.set(key, count);
      const allowed = count < threshold;
      if (!allowed) db.blocked.add(key);
      return result([{ allowed }]);
    }
    if (sql.includes('FROM auth_rate_limits')) {
      const [id, type, endpoint] = params as [string, string, string];
      const key = `${type}|${id}|${endpoint}`;
      if (!db.buckets.has(key)) return result();
      return result([{ blocked_until: db.blocked.has(key) ? new Date(Date.now() + 15 * 60 * 1000) : null }]);
    }
    if (sql.includes('reset_rate_limit')) {
      const [id, type, endpoint] = params as [string, string, string];
      db.buckets.delete(`${type}|${id}|${endpoint}`);
      db.blocked.delete(`${type}|${id}|${endpoint}`);
      return result();
    }

    if (sql.includes('pg_advisory_xact_lock')) return result();

    // --- sessions (register-email reads its own insert back)
    if (sql.includes('INSERT INTO auth_sessions')) {
      const [id, member_id, session_token] = params as string[];
      sessions.set(id, { id, member_id, session_token, revoked: false, expires_at: new Date(Date.now() + 86_400_000) });
      return result();
    }
    if (/FROM auth_sessions/.test(sql)) {
      const row = sessions.get(params[0] as string);
      return result(row ? [row] : []);
    }

    // --- registration proofs
    if (sql.includes('INSERT INTO auth_registration_proofs')) {
      const [id, challenge_id, email, purpose, proof_digest, expires_at] = params as string[];
      db.proofs.set(proof_digest, {
        id, challenge_id, email, purpose, proof_digest, expires_at, consumed_at: null, revoked_at: null,
      });
      return result();
    }
    if (sql.includes('UPDATE auth_registration_proofs')) {
      const [proofId, memberId] = params as string[];
      for (const row of db.proofs.values()) {
        if (row.id === proofId && !row.consumed_at) {
          row.consumed_at = new Date().toISOString();
          row.consumed_by_member_id = memberId;
          return result([{ id: proofId }]);
        }
      }
      return result();
    }
    if (sql.includes('FROM auth_registration_proofs')) {
      const row = db.proofs.get(params[0] as string);
      return result(row ? [row] : []);
    }

    // --- members
    if (/SELECT id FROM members WHERE lower\(email\) = lower\(\$1\)/i.test(sql)) {
      const email = String(params[0]).toLowerCase();
      return result(db.members.filter((m) => m.email && String(m.email).toLowerCase() === email).map((m) => ({ id: m.id })));
    }
    if (/FROM members WHERE lower\(email\) = \$1/i.test(sql)) {
      const email = String(params[0]);
      return result(db.members.filter((m) => m.email && String(m.email).toLowerCase() === email));
    }
    if (/LOWER\(username\)/i.test(sql) && /FROM members/i.test(sql)) {
      const u = String(params[0]).toLowerCase();
      return result(db.members.filter((m) => String(m.username ?? '').toLowerCase() === u).map((m) => ({ id: m.id })));
    }
    if (/^\s*INSERT INTO members/i.test(sql)) {
      const cols = /INSERT INTO members \(([^)]*)\)/i.exec(sql)![1].split(',').map((c) => c.trim());
      const row: Row = { id: `member-${++seq}`, tier: 'free', roles: ['member'] };
      cols.forEach((c, i) => { row[c] = params[i]; });
      db.members.push(row);
      return result([{ ...row }]);
    }

    // --- OAuth links
    if (sql.includes('SELECT 1 FROM oauth_accounts')) return result([{}]);
    if (sql.includes('FROM oauth_accounts oa')) {
      const providerUserId = params[0];
      const link = db.oauthLinks.find((l) => l.provider_user_id === providerUserId);
      const member = link && db.members.find((m) => m.id === link.member_id);
      return result(member ? [{ ...member }] : []);
    }
    if (sql.includes('INSERT INTO oauth_accounts')) {
      const [member_id, provider_user_id, email] = params as string[];
      db.oauthLinks.push({ member_id, provider_user_id, email });
      return result();
    }
    if (sql.includes('FROM oauth_states')) return result([{ id: 1 }]);

    return result();
  };

  db.transaction = async (fn) => fn({ query: db.query });
  db.memberInserts = () => db.calls.filter((c) => /^\s*INSERT INTO members/i.test(c.sql));
  db.insertedMembers = () => db.members;
  db.reset = () => {
    db.members.length = 0;
    db.proofs.clear();
    db.oauthLinks.length = 0;
    db.calls.length = 0;
    db.buckets.clear();
    db.blocked.clear();
    seq = 0;
    sessions.clear();
  };
  return db;
}
