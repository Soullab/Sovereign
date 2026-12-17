/**
 * In-memory stand-in for the exact SQL issued by the payment-authority code
 * (#1819). An unrecognised statement throws, so a code change that adds an
 * unmodelled write fails the suite instead of passing silently.
 *
 * transaction() snapshots state and restores it on throw, modelling ROLLBACK.
 */

export interface FakeMember {
  id: string;
  email: string | null;
  tier: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_active: boolean;
  subscription_expires_at: Date | null;
}

export interface FakeIntent {
  stripe_session_id: string;
  kind: string;
  member_id: string | null;
  client_id: string | null;
  practitioner_id: string | null;
  tier: string;
  billing_interval: string;
  amount_cents: number;
  completed_at: string | null;
}

export interface FakeEvent {
  event_id: string;
  endpoint: string;
  event_type: string;
  processed_at: string | null;
  outcome: string | null;
  detail: string | null;
}

export interface FakeState {
  members: Record<string, FakeMember>;
  intents: Record<string, FakeIntent>;
  events: Record<string, FakeEvent>;
  practitionerClients: Array<{ id: string; practitioner_id: string; member_id: string | null; relationship_status: string; email: string }>;
  practitioners: Array<{ id: string; slug: string; member_id: string | null; stripe_connect_enabled: boolean }>;
}

export function emptyState(): FakeState {
  return { members: {}, intents: {}, events: {}, practitionerClients: [], practitioners: [] };
}

export function member(id: string, extra: Partial<FakeMember> = {}): FakeMember {
  return {
    id,
    email: `${id}@example.test`,
    tier: 'free',
    stripe_customer_id: null,
    stripe_subscription_id: null,
    subscription_active: false,
    subscription_expires_at: null,
    ...extra,
  };
}

const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim();
const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length });

export function makeFakeDb(state: FakeState, opts: { failOn?: RegExp } = {}) {
  const statements: string[] = [];

  async function run(sqlRaw: string, p: unknown[] = []) {
    const sql = norm(sqlRaw);
    statements.push(sql);
    if (opts.failOn && opts.failOn.test(sql)) {
      throw new Error('simulated database failure');
    }

    // --- webhook ledger
    if (sql.startsWith('INSERT INTO stripe_webhook_events')) {
      const key = `${p[1]}:${p[0]}`;
      if (!state.events[key]) {
        state.events[key] = { event_id: p[0] as string, endpoint: p[1] as string, event_type: p[2] as string, processed_at: null, outcome: null, detail: null };
      }
      return rows([]);
    }
    if (sql.startsWith('SELECT processed_at FROM stripe_webhook_events')) {
      const e = state.events[`${p[0]}:${p[1]}`];
      return rows(e ? [{ processed_at: e.processed_at }] : []);
    }
    if (sql.startsWith('UPDATE stripe_webhook_events SET processed_at')) {
      const e = state.events[`${p[0]}:${p[1]}`];
      if (e) { e.processed_at = 'now'; e.outcome = p[2] as string; e.detail = (p[3] as string) ?? null; }
      return rows([]);
    }

    // --- checkout intents
    if (sql.startsWith('INSERT INTO stripe_checkout_intents')) {
      const id = p[0] as string;
      if (state.intents[id]) throw new Error('duplicate key');
      state.intents[id] = {
        stripe_session_id: id, kind: p[1] as string, member_id: p[2] as string | null,
        client_id: p[3] as string | null, practitioner_id: p[4] as string | null,
        tier: p[5] as string, billing_interval: p[6] as string, amount_cents: p[7] as number,
        completed_at: null,
      };
      return rows([]);
    }
    if (sql.startsWith('SELECT stripe_session_id, kind, member_id')) {
      const i = state.intents[p[0] as string];
      return rows(i ? [{ ...i }] : []);
    }
    if (sql.startsWith('UPDATE stripe_checkout_intents SET completed_at')) {
      const i = state.intents[p[0] as string];
      if (i && !i.completed_at) i.completed_at = 'now';
      return rows([]);
    }

    // --- members (reads)
    if (sql.startsWith('SELECT email, stripe_customer_id, stripe_subscription_id, subscription_active FROM members WHERE id = $1')) {
      const m = state.members[p[0] as string];
      return rows(m ? [{ email: m.email, stripe_customer_id: m.stripe_customer_id, stripe_subscription_id: m.stripe_subscription_id, subscription_active: m.subscription_active }] : []);
    }
    if (sql.startsWith('SELECT stripe_customer_id FROM members WHERE id = $1')) {
      const m = state.members[p[0] as string];
      return rows(m ? [{ stripe_customer_id: m.stripe_customer_id }] : []);
    }
    if (sql.startsWith('SELECT id FROM members WHERE stripe_customer_id = $1 AND id <> $2')) {
      return rows(Object.values(state.members).filter((m) => m.stripe_customer_id === p[0] && m.id !== p[1]).map((m) => ({ id: m.id })));
    }
    if (sql.startsWith('SELECT id FROM members WHERE stripe_subscription_id = $1 AND stripe_customer_id = $2')) {
      return rows(Object.values(state.members).filter((m) => m.stripe_subscription_id === p[0] && m.stripe_customer_id === p[1]).map((m) => ({ id: m.id })));
    }

    // --- members (writes)
    if (sql.startsWith('UPDATE members SET tier = $1, stripe_customer_id = $2')) {
      const m = state.members[p[4] as string];
      if (m) Object.assign(m, { tier: p[0], stripe_customer_id: p[1], stripe_subscription_id: p[2], subscription_active: true, subscription_expires_at: p[3] });
      return rows([]);
    }
    if (sql.startsWith('UPDATE members SET subscription_active = $1, subscription_expires_at = $2')) {
      const m = state.members[p[2] as string];
      if (m) Object.assign(m, { subscription_active: p[0], subscription_expires_at: p[1] });
      return rows([]);
    }
    if (sql.startsWith('SELECT tier FROM members WHERE id = $1')) {
      const m = state.members[p[0] as string];
      return rows(m ? [{ tier: m.tier }] : []);
    }
    if (sql.startsWith('SELECT tier FROM stripe_checkout_intents WHERE member_id = $1')) {
      const done = Object.values(state.intents).filter(
        (i) => i.member_id === p[0] && i.kind === 'membership' && i.completed_at
      );
      return rows(done.length ? [{ tier: done[done.length - 1].tier }] : []);
    }
    if (sql.startsWith('UPDATE members SET tier = $1, subscription_active = true')) {
      const m = state.members[p[2] as string];
      if (m && m.stripe_subscription_id === p[3]) Object.assign(m, { tier: p[0], subscription_active: true, subscription_expires_at: p[1] });
      return rows([]);
    }
    if (sql.startsWith("UPDATE members SET tier = 'free'")) {
      const m = state.members[p[0] as string];
      const unlink = /stripe_subscription_id\s*=\s*NULL/i.test(sql);
      if (m && m.stripe_subscription_id === p[1]) Object.assign(m, { tier: 'free', subscription_active: false, subscription_expires_at: null, ...(unlink ? { stripe_subscription_id: null } : {}) });
      return rows([]);
    }
    if (sql.startsWith('UPDATE members SET subscription_active = $1, updated_at')) {
      const m = state.members[p[1] as string];
      if (m) m.subscription_active = p[0] as boolean;
      return rows([]);
    }

    // --- practitioners
    if (sql.startsWith('SELECT stripe_connect_id FROM practitioners WHERE id = $1')) {
      return rows(state.practitioners.filter((x) => x.id === p[0]).map(() => ({ stripe_connect_id: 'acct_test_fictional' })));
    }
    if (sql.startsWith('SELECT * FROM client_subscriptions WHERE client_id = $1')) {
      return rows([]);
    }
    if (sql.startsWith('SELECT id, member_id, stripe_connect_enabled FROM practitioners WHERE slug = $1') ||
        sql.startsWith('SELECT id, member_id FROM practitioners WHERE slug = $1')) {
      return rows(state.practitioners.filter((x) => x.slug === p[0]));
    }
    if (sql.startsWith("SELECT id FROM practitioner_clients WHERE practitioner_id = $1 AND relationship_status = 'active' AND id = $2")) {
      return rows(state.practitionerClients.filter((c) => c.practitioner_id === p[0] && c.relationship_status === 'active' && c.id === p[1]).map((c) => ({ id: c.id })));
    }
    if (sql.startsWith("SELECT id FROM practitioner_clients WHERE practitioner_id = $1 AND relationship_status = 'active' AND member_id = $2")) {
      return rows(state.practitionerClients.filter((c) => c.practitioner_id === p[0] && c.relationship_status === 'active' && c.member_id === p[1]).map((c) => ({ id: c.id })));
    }
    if (sql.startsWith('SELECT id, email FROM practitioner_clients WHERE id = $1 AND practitioner_id = $2')) {
      return rows(state.practitionerClients.filter((c) => c.id === p[0] && c.practitioner_id === p[1]).map((c) => ({ id: c.id, email: c.email })));
    }

    throw new Error(`fake db: unmodelled statement: ${sql.slice(0, 120)}`);
  }

  const query = jest.fn((sql: string, params?: unknown[]) => run(sql, params));
  const transaction = jest.fn(async (cb: (c: { query: typeof run }) => Promise<unknown>) => {
    const snapshot = JSON.parse(JSON.stringify(state)) as FakeState;
    try {
      return await cb({ query: run });
    } catch (error) {
      Object.assign(state, snapshot);
      throw error;
    }
  });

  return { query, transaction, statements };
}
