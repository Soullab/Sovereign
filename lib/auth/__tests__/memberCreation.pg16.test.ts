/**
 * Physical PostgreSQL 16 acceptance for member creation. FICTIONAL DATA ONLY, explicit opt-in.
 *
 * Two creations for one email, running at the same time, must produce exactly one member, and the
 * creation that loses must leave its registration proof unspent. The members table here has NO unique
 * index on email (as in the real schema), so the only thing that can stop the second insert is the
 * advisory lock plus the duplicate check inside insertMemberWithProvenEmail.
 *
 * Run against a disposable loopback database named `member_creation_fictional`, owned by the role
 * `fict`, that this test may fill and truncate:
 *
 *   MEMBER_CREATION_PG16=fictional-only \
 *   DATABASE_URL=postgresql://fict@127.0.0.1:<port>/member_creation_fictional \
 *   npx jest lib/auth/__tests__/memberCreation.pg16.test.ts --runInBand
 *
 * Without MEMBER_CREATION_PG16=fictional-only the suite is skipped. It refuses to run against any
 * other database name or role.
 */
import { Client } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { insertMemberWithProvenEmail, MemberCreationRefused } from '../memberCreation';
import { issueRegistrationProof } from '../registrationProof';

const active = process.env.MEMBER_CREATION_PG16 === 'fictional-only';
const physical = active ? describe : describe.skip;

const EMAIL = 'ada@example.invalid';

let admin: Client;
const openClients: Client[] = [];

async function connect(name: string): Promise<Client> {
  const client = new Client({ connectionString: process.env.DATABASE_URL, application_name: name });
  await client.connect();
  openClients.push(client);
  return client;
}

const wrap = (client: Client) => ({
  query: (sql: string, params?: unknown[]) => client.query(sql, params as unknown[]),
}) as unknown as Parameters<typeof insertMemberWithProvenEmail>[0];

async function newProof(email: string): Promise<string> {
  const challengeId = randomUUID();
  await admin.query(
    `INSERT INTO auth_email_challenges (id, email, purpose, code_digest, request_key_digest, status, expires_at)
     VALUES ($1, $2, 'authenticate', $3, $4, 'accepted', now() + interval '15 minutes')`,
    [challengeId, email.toLowerCase(), 'a'.repeat(64), randomBytes(32).toString('hex')],
  );
  return (await issueRegistrationProof(wrap(admin), { challengeId, email })).proof;
}

const columns = (tag: string) => ({
  passkey: `PK-${tag}`,
  username: `user_${tag}`,
  password_hash: 'x',
  name: `Member ${tag}`,
  onboarding_step: 'faq',
});

async function waitUntilBlockedOnLock(pid: number): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { rows } = await admin.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1', [pid]);
    if (rows[0]?.wait_event_type === 'Lock') return;
    if (Date.now() > deadline) throw new Error('the second creation never blocked on the email lock');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const backendPid = async (client: Client): Promise<number> =>
  (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;

physical('member creation on actual PostgreSQL 16', () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('FICTIONAL_PG16_DATABASE_URL_REQUIRED');
    admin = await connect('member_creation_fictional_only_admin');
    const id = await admin.query("SELECT current_database() AS db, current_user AS usr, current_setting('server_version') AS ver");
    if (id.rows[0]?.db !== 'member_creation_fictional' || id.rows[0]?.usr !== 'fict') {
      throw new Error('REFUSE_WRONG_DATABASE_IDENTITY');
    }
    await admin.query(`
      DROP TABLE IF EXISTS auth_registration_proofs, auth_email_challenges, members CASCADE;
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      CREATE TABLE members (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT,
        username TEXT,
        passkey TEXT,
        password_hash TEXT,
        name TEXT,
        onboarding_step TEXT,
        onboarded BOOLEAN NOT NULL DEFAULT false,
        tier TEXT DEFAULT 'free',
        roles TEXT[] DEFAULT ARRAY['member']
      );
    `);
    // The real tables for challenges and one-use proofs.
    await admin.query(readFileSync(path.join(process.cwd(), 'database/migrations/20261028000001_auth_return_01.sql'), 'utf8'));
  });

  beforeEach(async () => {
    await admin.query('TRUNCATE auth_registration_proofs, auth_email_challenges, members CASCADE');
  });

  afterAll(async () => {
    await Promise.all(openClients.map((c) => c.end().catch(() => undefined)));
  });

  it('the schema has no unique index on email, so the lock and check are what is under test', async () => {
    const { rows } = await admin.query(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'members' AND indexdef ILIKE '%email%'`,
    );
    expect(rows).toHaveLength(0);
  });

  it('CONTROL: check-then-insert with no lock, interleaved the same way, makes two members', async () => {
    const a = await connect('control_a');
    const b = await connect('control_b');
    await a.query('BEGIN');
    await b.query('BEGIN');
    expect((await a.query('SELECT id FROM members WHERE lower(email) = lower($1)', [EMAIL])).rows).toHaveLength(0);
    expect((await b.query('SELECT id FROM members WHERE lower(email) = lower($1)', [EMAIL])).rows).toHaveLength(0);
    await a.query('INSERT INTO members (email, username) VALUES ($1, $2)', [EMAIL, 'a']);
    await b.query('INSERT INTO members (email, username) VALUES ($1, $2)', [EMAIL, 'b']);
    await a.query('COMMIT');
    await b.query('COMMIT');
    const { rows } = await admin.query('SELECT count(*)::int AS n FROM members WHERE lower(email) = $1', [EMAIL]);
    expect(rows[0].n).toBe(2);
  });

  it('two creations for one email, forced to overlap: exactly one member; the loser is refused and its proof stays unspent', async () => {
    const proofA = await newProof(EMAIL);
    const proofB = await newProof(EMAIL);
    const a = await connect('creation_a');
    const b = await connect('creation_b');
    const pidB = await backendPid(b);
    await a.query('BEGIN');
    await b.query('BEGIN');

    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let reachedGate!: () => void;
    const aAtGate = new Promise<void>((resolve) => { reachedGate = resolve; });

    // A holds the email lock, has validated its proof and found no duplicate, and pauses before its insert.
    const creationA = insertMemberWithProvenEmail(wrap(a), {
      email: EMAIL,
      proof: { kind: 'registration-proof', proof: proofA },
      columns: columns('a'),
      returning: ['username'],
      beforeInsert: async () => { reachedGate(); await gate; },
    });
    await aAtGate;

    // B starts now. It must wait on the same email lock rather than see "no duplicate".
    const creationB = insertMemberWithProvenEmail(wrap(b), {
      email: EMAIL.toUpperCase(),
      proof: { kind: 'registration-proof', proof: proofB },
      columns: columns('b'),
      returning: ['username'],
    }).then(() => 'created' as const, (error: unknown) => error);
    await waitUntilBlockedOnLock(pidB);

    release();
    const memberA = await creationA;
    await a.query('COMMIT');

    const outcomeB = await creationB;
    expect(outcomeB).toBeInstanceOf(MemberCreationRefused);
    expect((outcomeB as MemberCreationRefused).code).toBe('ACCOUNT_CREATION_REFUSED');
    await b.query('ROLLBACK');

    const members = await admin.query('SELECT id, email FROM members WHERE lower(email) = $1', [EMAIL]);
    expect(members.rows).toHaveLength(1);
    expect(members.rows[0].id).toBe(memberA.id);

    const proofs = await admin.query(
      'SELECT consumed_at, consumed_by_member_id FROM auth_registration_proofs ORDER BY created_at, id',
    );
    const consumed = proofs.rows.filter((row) => row.consumed_at !== null);
    const unspent = proofs.rows.filter((row) => row.consumed_at === null);
    expect(consumed).toHaveLength(1);
    expect(consumed[0].consumed_by_member_id).toBe(memberA.id);
    expect(unspent).toHaveLength(1);
    expect(unspent[0].consumed_by_member_id).toBeNull();
  });

  it('eight simultaneous creations (mixed case, eight proofs): one member, seven refused, seven proofs unspent', async () => {
    const attempts = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => ({
        i,
        client: await connect(`stress_${i}`),
        proof: await newProof(EMAIL),
        email: i % 2 ? EMAIL.toUpperCase() : EMAIL,
      })),
    );
    const settled = await Promise.allSettled(
      attempts.map(async ({ i, client, proof, email }) => {
        await client.query('BEGIN');
        try {
          const member = await insertMemberWithProvenEmail(wrap(client), {
            email,
            proof: { kind: 'registration-proof', proof },
            columns: columns(String(i)),
            returning: ['username'],
          });
          await client.query('COMMIT');
          return member;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }),
    );
    const created = settled.filter((s): s is PromiseFulfilledResult<{ id: string }> => s.status === 'fulfilled');
    const refused = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(7);
    for (const r of refused) expect(r.reason).toBeInstanceOf(MemberCreationRefused);

    const members = await admin.query('SELECT id FROM members WHERE lower(email) = $1', [EMAIL]);
    expect(members.rows).toHaveLength(1);

    const spent = await admin.query('SELECT count(*)::int AS n FROM auth_registration_proofs WHERE consumed_at IS NOT NULL');
    const unspent = await admin.query('SELECT count(*)::int AS n FROM auth_registration_proofs WHERE consumed_at IS NULL');
    expect(spent.rows[0].n).toBe(1);
    expect(unspent.rows[0].n).toBe(7);
  });

  it('a proof is one-use under concurrency too: the same proof in two creations makes one member', async () => {
    const proof = await newProof(EMAIL);
    const clients = await Promise.all([connect('same_proof_a'), connect('same_proof_b')]);
    const settled = await Promise.allSettled(
      clients.map(async (client, i) => {
        await client.query('BEGIN');
        try {
          const member = await insertMemberWithProvenEmail(wrap(client), {
            email: EMAIL,
            proof: { kind: 'registration-proof', proof },
            columns: columns(`s${i}`),
            returning: ['username'],
          });
          await client.query('COMMIT');
          return member;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }),
    );
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
    const members = await admin.query('SELECT id FROM members WHERE lower(email) = $1', [EMAIL]);
    expect(members.rows).toHaveLength(1);
  });
});
