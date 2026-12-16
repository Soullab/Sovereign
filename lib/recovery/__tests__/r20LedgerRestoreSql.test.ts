/**
 * R20 ledger → governed restore (R20, #1793).
 *
 * restore-governed.sh must take deletion authority from the independent R20
 * ledger, not only from the restore target, and must refuse when the ledger is
 * missing, unauthenticated or stale.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { renderLedgerRestoreSql, sqlLiteral, ledgerRestoreSql } from '../r20LedgerRestoreSql';

const restoreScript = fs.readFileSync(path.join(process.cwd(), 'scripts/restore-governed.sh'), 'utf8');

const envelope: any = {
  protocol: 'soullab.r20.deletion-ledger.v1',
  generation: 3,
  captured_at: '2026-12-07T20:00:00.000Z',
  payload_sha256: 'x',
  hmac_sha256: 'y',
  payload: {
    manifests: [{ id: '00000000-0000-4000-8000-000000000001', reason_class: 'sanctuary_purge', incident_ref: null,
      authorized_by: 'member:sanctuary_close', executed_at: '2026-12-07T20:00:00.000Z', created_at: '2026-12-07T20:00:00.000Z',
      note: "it's content-free" }],
    scopes: [{ id: '00000000-0000-4000-8000-000000000002', manifest_id: '00000000-0000-4000-8000-000000000001',
      table_name: 'conversation_turns', session_id: 'session_fictional_1', member_id: null, window_start: null,
      window_end: '2026-12-07T20:00:00.000Z' }],
    tombstones: [{ id: '00000000-0000-4000-8000-000000000003', manifest_id: '00000000-0000-4000-8000-000000000001',
      object_kind: 'episodic_memories', object_id: '41', tombstoned_at: '2026-12-07T20:00:00.000Z' }],
  },
};

describe('sqlLiteral', () => {
  it('quotes and escapes; NULL stays NULL', () => {
    expect(sqlLiteral(null)).toBe('NULL');
    expect(sqlLiteral("a'b")).toBe("'a''b'");
  });
  it('refuses NUL bytes and non-strings', () => {
    expect(() => sqlLiteral('a\u0000b')).toThrow();
    expect(() => sqlLiteral(5 as any)).toThrow();
  });
});

describe('renderLedgerRestoreSql', () => {
  const sql = renderLedgerRestoreSql(envelope, 'a'.repeat(64));
  it('fixes string quoting before any literal, whatever the target cluster sets', () => {
    const lines = sql.split('\n');
    expect(lines.indexOf('SET standard_conforming_strings = on;')).toBe(1);
  });
  it('loads every ledger row into session-temporary tables only', () => {
    expect(sql).toContain('CREATE TEMP TABLE r20_ledger_manifests');
    expect(sql).toContain('CREATE TEMP TABLE r20_ledger_scopes');
    expect(sql).toContain('CREATE TEMP TABLE r20_ledger_tombstones');
    expect(sql).toContain("'session_fictional_1'");
    expect(sql).toContain("'episodic_memories', '41'");
    expect(sql).toContain("'it''s content-free'");
    expect(sql).not.toMatch(/INSERT INTO (public\.)?(deletion_manifests|deletion_manifest_scopes|provenance_tombstones)\b/);
    expect(sql).not.toMatch(/\b(BEGIN|COMMIT|START TRANSACTION)\s*;/);
  });
  it('carries the generation for the restore report', () => {
    expect(sql).toContain('INSERT INTO r20_ledger_meta VALUES (3,');
  });
});

describe('ledgerRestoreSql fails closed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r20-ledger-test-'));
  const paths = { ledgerFile: path.join(dir, 'l.json'), highWaterFile: path.join(dir, 'h.json'), keyFile: path.join(dir, 'k') };
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('when the key is unavailable', () => {
    expect(() => ledgerRestoreSql(paths)).toThrow('R20_LEDGER_KEY_UNAVAILABLE');
  });
  it('when the ledger is missing', () => {
    fs.writeFileSync(paths.keyFile, 'ab'.repeat(32));
    expect(() => ledgerRestoreSql(paths)).toThrow('R20_LEDGER_MISSING');
  });
  it('when the ledger is not authentic', () => {
    fs.writeFileSync(paths.ledgerFile, JSON.stringify(envelope));
    fs.writeFileSync(paths.highWaterFile, JSON.stringify({ protocol: 'soullab.r20.deletion-high-water.v1', generation: 3, ledger_sha256: 'a'.repeat(64), updated_at: 'x', hmac_sha256: 'b'.repeat(64) }));
    expect(() => ledgerRestoreSql(paths)).toThrow('R20_LEDGER_HMAC_INVALID');
  });
});

describe('restore-governed.sh consumes the independent ledger', () => {
  it('requires a verified ledger before touching the target', () => {
    expect(restoreScript).toContain('scripts/r20-ledger-restore-sql.ts');
    expect(restoreScript).toContain('deletion ledger missing, unauthenticated or stale');
    expect(restoreScript).toMatch(/r20-ledger-restore-sql\.ts[\s\S]+PSQL_ATOMIC\[@\]/);
  });
  it('refuses a ledger older than the dump or target deletion records, then merges before the sweep', () => {
    expect(restoreScript).toContain('deletion ledger is older than the restored or live deletion records');
    expect(restoreScript).toContain('deletion ledger is older than the restored or live tombstones');
    expect(restoreScript).toMatch(/cat "\$LEDGER_SQL_FILE"[\s\S]+stream_governed_dump[\s\S]+FROM pg_temp\.r20_ledger_manifests[\s\S]+restore sweep complete/);
  });
  it('offers no waiver of the ledger requirement', () => {
    expect(restoreScript).not.toMatch(/R20_LEDGER_(WAIVE|SKIP|OPTIONAL|BYPASS)/);
  });
});

describe('restore-governed.sh never lets a tombstoned id be reissued (#1793 finding 1)', () => {
  const sweep = restoreScript.indexOf('USING provenance_tombstones p');
  const advance = restoreScript.indexOf('  emit_sequence_advance\n', sweep);
  const fn = restoreScript.indexOf('emit_sequence_advance() {');

  it('advances each tombstoned table id sequence past its highest tombstoned id', () => {
    expect(advance).toBeGreaterThan(-1);
    expect(fn).toBeGreaterThan(-1);
    const block = restoreScript.slice(fn, fn + 2000);
    expect(block).toMatch(/pg_get_serial_sequence/);
    expect(block).toMatch(/max\(object_id::bigint\)/);
    expect(block).toMatch(/PERFORM setval\(seq, cur, true\)/);
    // Never moves a sequence backwards.
    expect(block).toMatch(/GREATEST\(last_value/);
  });

  it('runs inside the restore transaction, after the tombstone sweep', () => {
    expect(sweep).toBeGreaterThan(-1);
    expect(advance).toBeGreaterThan(sweep);
    expect(advance).toBeLessThan(restoreScript.indexOf('"${PSQL_ATOMIC[@]}"', advance));
  });

  it('a refused (rolled-back) restore puts the live sequence values back and re-advances', () => {
    // Sequences are not transactional: the dump's setval survives a rollback.
    const save = restoreScript.indexOf('SEQ_SAVE_FILE="$(mktemp');
    expect(save).toBeGreaterThan(-1);
    expect(save).toBeLessThan(restoreScript.indexOf('stream_governed_dump\n', fn));
    expect(restoreScript).toMatch(/GREATEST\(%s, \(SELECT last_value FROM %I\.%I\)\)/);
    expect(restoreScript).toMatch(/"\$\{PSQL_ATOMIC\[@\]\}" >\/dev\/null \|\| \{[\s\S]{0,200}cat "\$SEQ_SAVE_FILE"; emit_sequence_advance;/);
  });
});

describe('restore-governed.sh re-applies Sanctuary session-content clears (#1793 round 2, A)', () => {
  const at = restoreScript.indexOf('Re-apply Sanctuary session-content clears');
  it('clears maia_sessions content for every content_cleared record, idempotently', () => {
    expect(at).toBeGreaterThan(-1);
    const block = restoreScript.slice(at, at + 1600);
    expect(block).toMatch(/UPDATE public\.maia_sessions s\s+SET conversation_history = NULL, summary = NULL, themes = NULL/);
    expect(block).toMatch(/s\.themes IS NOT NULL/);
    expect(block).toMatch(/p\.object_kind = 'maia_sessions:content_cleared'/);
    expect(block).toMatch(/p\.object_id = s\.id::text/);
  });
  it('runs after the ledger merge and sweep, inside the restore transaction', () => {
    expect(at).toBeGreaterThan(restoreScript.indexOf('USING provenance_tombstones p'));
    expect(at).toBeLessThan(restoreScript.indexOf('"${PSQL_ATOMIC[@]}"', at));
  });
  it('the re-apply kind names no table, so the row sweep skips it', () => {
    expect(restoreScript).toMatch(/IF to_regclass\('public\.' \|\| ts\.object_kind\) IS NULL THEN CONTINUE; END IF;/);
  });
});

describe('restore-governed.sh re-applies Writer journey-answer withdrawals (#1793 W7)', () => {
  const at = restoreScript.indexOf('Re-apply Writer journey-answer withdrawals');
  const block = restoreScript.slice(at, at + 2400);
  it('withdraws every recorded answer again, only where the dump shows it live', () => {
    expect(at).toBeGreaterThan(-1);
    expect(block).toMatch(/UPDATE public\.writer_studio_journey_answers w\s+SET withdrawn_at = COALESCE\(d\.executed_at, now\(\)\)/);
    expect(block).toMatch(/p\.object_kind = 'writer_studio_journey_answers:withdrawn'\s+AND p\.object_id = w\.id::text\s+AND w\.withdrawn_at IS NULL/);
  });
  it('hides the author\'s own Co-Lab copy again, and nobody else\'s message', () => {
    expect(block).toMatch(/UPDATE public\.team_messages tm\s+SET deleted_at = now\(\), deleted_by = w\.member_id/);
    expect(block).toMatch(/tm\.id = w\.colab_message_id\s+AND tm\.sender_id = w\.member_id\s+AND tm\.deleted_at IS NULL/);
  });
  it('runs after the sweep, inside the restore transaction', () => {
    expect(at).toBeGreaterThan(restoreScript.indexOf('Re-apply Sanctuary session-content clears'));
    expect(at).toBeLessThan(restoreScript.indexOf('"${PSQL_ATOMIC[@]}"', at));
  });
});
