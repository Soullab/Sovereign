/**
 * EDGE-DRIFT-01 · scripts/edge-drift-check.sh and its pre-deploy gate wiring.
 * Every case runs on disposable fixture Caddyfiles in a temp dir: no Docker,
 * no network, no production host, no member data.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const CHECK = path.join(ROOT, 'scripts/edge-drift-check.sh');
const GATE = path.join(ROOT, 'scripts/pre-deploy-gate.sh');

const hold = (name: string, p: string) =>
  `    @${name} path ${p}\n    handle @${name} {\n        respond "Endpoint disabled" 403 {\n            close\n        }\n    }\n`;

const CANON =
  `# canonical header\n(deny_disabled_routes) {\n    # HOLD A · reason kept private\n${hold('hold_a', '/api/a')}\n${hold('hold_b', '/api/b')}}\n\nexample.test {\n    import deny_disabled_routes\n    reverse_proxy app:3000\n}\n`;

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'edge-drift-test-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function files(live: string, canonical = CANON, served = live) {
  const f = { served: path.join(dir, 'served'), host: path.join(dir, 'host'), canonical: path.join(dir, 'canonical') };
  writeFileSync(f.served, served); writeFileSync(f.host, live); writeFileSync(f.canonical, canonical);
  return f;
}
function check(f: { served: string; host: string; canonical: string }) {
  const r = spawnSync('bash', [CHECK, '--served', f.served, '--host', f.host, '--canonical', f.canonical], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim() };
}
function gate(f: { served: string; host: string; canonical: string }, extraEnv: Record<string, string> = {}) {
  const r = spawnSync('bash', [GATE, 'edge'], {
    encoding: 'utf8',
    env: { ...process.env, EDGE_SERVED_FILE: f.served, EDGE_HOST_FILE: f.host, EDGE_CANONICAL_FILE: f.canonical, ...extraEnv },
  });
  return { code: r.status, err: r.stderr };
}

describe('edge-drift-check.sh', () => {
  test('identical files → MATCH (exit 0)', () => {
    const r = check(files(CANON));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^EDGE_DRIFT=MATCH /);
  });

  test('comment-only and blank-line changes → MATCH', () => {
    const live = CANON.replace('# HOLD A · reason kept private', '# reworded comment').replace('\n\nexample', '\n\n\nexample');
    expect(check(files(live)).code).toBe(0);
  });

  test('a removed hold → LIVE_MISSING_CANONICAL_RULES (exit 20), names the matcher', () => {
    const r = check(files(CANON.replace(hold('hold_b', '/api/b'), '')));
    expect(r.code).toBe(20);
    expect(r.out).toMatch(/LIVE_MISSING_CANONICAL_RULES missing=hold_b/);
  });

  test('a live-only added hold → LIVE_HAS_UNCOMMITTED_RULES (exit 10)', () => {
    const live = CANON.replace('(deny_disabled_routes) {\n', `(deny_disabled_routes) {\n${hold('hold_new', '/api/new')}`);
    const r = check(files(live));
    expect(r.code).toBe(10);
    expect(r.out).toMatch(/extra=hold_new/);
  });

  test('a hold weakened in place → LIVE_RULES_DIFFER (exit 21)', () => {
    expect(check(files(CANON.replace('path /api/b', 'path /api/b-renamed'))).code).toBe(21);
  });

  test('an added hold does not mask a weakened one → LIVE_RULES_DIFFER, not "uncommitted"', () => {
    const weakenedA = hold('hold_a', '/api/a').replace('respond "Endpoint disabled" 403', 'respond "ok" 200');
    const live = CANON
      .replace(hold('hold_a', '/api/a'), weakenedA)
      .replace('(deny_disabled_routes) {\n', `(deny_disabled_routes) {\n${hold('hold_new', '/api/new')}`);
    expect(live).toContain('respond "ok" 200');
    expect(check(files(live)).code).toBe(21);
  });

  test('container serving a different file than the checkout → SERVED_DIFFERS_FROM_HOST (exit 22)', () => {
    expect(check(files(CANON, CANON, CANON.replace(hold('hold_a', '/api/a'), ''))).code).toBe(22);
  });

  test('an unreadable or empty input → UNKNOWN (exit 30), never a match', () => {
    const f = files(CANON);
    expect(check({ ...f, canonical: path.join(dir, 'does-not-exist') }).code).toBe(30);
    writeFileSync(f.canonical, '');
    expect(check(f).code).toBe(30);
  });

  test('output carries matcher names and hashes only: no paths, no comments', () => {
    const r = check(files(CANON.replace(hold('hold_b', '/api/b'), '')));
    expect(r.out).not.toMatch(/\/api\//);
    expect(r.out).not.toMatch(/reason kept private/);
  });
});

describe('pre-deploy-gate.sh edge (Gate 4)', () => {
  test('MATCH passes', () => {
    expect(gate(files(CANON)).code).toBe(0);
  });

  test('a missing hold BLOCKS', () => {
    const g = gate(files(CANON.replace(hold('hold_b', '/api/b'), '')));
    expect(g.code).not.toBe(0);
    expect(g.err).toMatch(/gate:BLOCK/);
  });

  test('a live-only addition WARNS but passes (emergency holds stay possible)', () => {
    const live = CANON.replace('(deny_disabled_routes) {\n', `(deny_disabled_routes) {\n${hold('hold_new', '/api/new')}`);
    const g = gate(files(live));
    expect(g.code).toBe(0);
    expect(g.err).toMatch(/gate:warn/);
  });

  test('UNKNOWN BLOCKS unless EDGE_DRIFT_ACK is set, which is announced', () => {
    const f = { ...files(CANON), canonical: path.join(dir, 'does-not-exist') };
    expect(gate(f).code).not.toBe(0);
    const acked = gate(f, { EDGE_DRIFT_ACK: 'github outage, recorded on #1913' });
    expect(acked.code).toBe(0);
    expect(acked.err).toMatch(/EDGE_DRIFT_ACK set/);
  });
});
