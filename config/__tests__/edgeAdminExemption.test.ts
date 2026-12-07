/**
 * The edge's admin exemption (Caddyfile, `@r7017_outside_admin`) is a list of exact paths the
 * founder has ruled reachable from outside the LAN and Tailscale. Every other admin path stays
 * LAN/Tailscale-only. This test pins that list, so any widening fails here until it is ruled
 * and recorded.
 *
 * Rulings: MKT-CC-02 (2026-11-30), #2422 (2026-12-05), F8 (2026-12-06).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RULED_EXEMPT = [
  '/admin/marketing-roadmap',
  '/api/admin/marketing-roadmap',
  '/api/admin/marketing-roadmap/growth',
  '/api/admin/marketing-roadmap/team',
  '/api/admin/marketing-roadmap/orientation',
  '/api/admin/marketing-roadmap/drafts',
  '/admin/income-model',
  '/api/admin/income-model',
  '/admin/creative-field',
  '/api/admin/creative-field',
];

function outsideAdminBlock(): string {
  const caddy = readFileSync(join(process.cwd(), 'Caddyfile'), 'utf8');
  const start = caddy.indexOf('@r7017_outside_admin {');
  expect(start).toBeGreaterThan(-1);
  const end = caddy.indexOf('\n    }', start);
  return caddy.slice(start, end);
}

function exemptPaths(block: string): string[] {
  return block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('not path '))
    .flatMap((l) => l.slice('not path '.length).trim().split(/\s+/));
}

describe('edge admin exemption (Caddyfile @r7017_outside_admin)', () => {
  it('exempts exactly the ruled paths, no more and no fewer', () => {
    expect([...exemptPaths(outsideAdminBlock())].sort()).toEqual([...RULED_EXEMPT].sort());
  });

  it('exempts no path by wildcard', () => {
    for (const p of exemptPaths(outsideAdminBlock())) expect(p).not.toMatch(/[*?]/);
  });

  it('keeps the Team Library LAN/Tailscale-only', () => {
    for (const p of exemptPaths(outsideAdminBlock())) expect(p).not.toMatch(/team-library/);
  });

  it('still refuses every other admin path from outside', () => {
    const block = outsideAdminBlock();
    expect(block).toMatch(/path \/api\/admin \/api\/admin\/\* \/admin \/admin\/\*/);
    expect(block).toMatch(/not remote_ip 100\.64\.0\.0\/10 192\.168\.4\.0\/24 127\.0\.0\.1\/32 ::1\/128/);
  });
});
