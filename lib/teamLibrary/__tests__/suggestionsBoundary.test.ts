/**
 * Jeeves duplicate and version suggestions (pilot, MKA-10; founder ruling D2, 2026-12-07).
 *
 * D2 permits suggestions only if they work without a model reading content, without any
 * network, and without depending on or bypassing the #1972 retrieval authority. This test
 * demonstrates that separation from the code itself: the suggestions module's full import
 * closure reaches the database client and nothing else that could embed, call a model,
 * fetch, or touch MAIA, the global Library or the retriever. It also pins the pure logic.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { existsSync, readFileSync, statSync } from 'fs';
import path from 'path';

jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: jest.fn(), transaction: jest.fn() }));

import { buildSuggestions, titleStem, VERSION_SIMILARITY } from '../suggestions';

const ROOT = path.resolve(__dirname, '../../..');
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/gm;

function resolveLocal(fromFile: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? path.join(ROOT, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(fromFile), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

describe('Jeeves suggestions boundary (D2)', () => {
  it('reaches only the database client: no embedder, model, network, MAIA, retriever or global Library', () => {
    const entry = path.join(ROOT, 'lib/teamLibrary/suggestions.ts');
    const queue = [entry];
    const seen = new Set<string>();
    const externals = new Set<string>();
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      if (file === entry) {
        expect(source).not.toMatch(/\bfetch\s*\(|https?:\/\//);
        expect(source).not.toMatch(/\b(embed|generateLocalEmbedding|localEmbed)\s*\(/);
      }
      for (const m of source.matchAll(IMPORT_RE)) {
        const spec = m[1] || m[2] || m[3];
        const resolved = resolveLocal(file, spec);
        if (resolved) {
          // Only the suggestions module itself and the database client are allowed in the closure.
          queue.push(resolved);
        } else externals.add(spec);
      }
    }
    const local = [...seen].map((f) => path.relative(ROOT, f));
    expect(local.filter((f) => f !== 'lib/teamLibrary/suggestions.ts' && !f.startsWith('lib/db/'))).toEqual([]);
    for (const spec of externals) {
      expect(spec).not.toMatch(/^(openai|@anthropic-ai|@google|ollama|axios|node-fetch|undici)/);
    }
  });
});

type S = Parameters<typeof buildSuggestions>[0][number];
const src = (id: string, filename: string, created: string, extra: Partial<S> = {}): S => ({
  id, title: filename, original_filename: filename, uploaded_by: 'm', created_at: created, authority_state: 'working',
  text_fingerprint: null, superseded_by_id: null, kind: 'document', ...extra,
});

describe('titleStem', () => {
  it('drops dates, years, version words and numbering', () => {
    expect(titleStem('Launch-Plan_2025_v2-FINAL.docx')).toBe('launch plan');
    expect(titleStem('launch plan (draft 3).pdf')).toBe('launch plan');
    expect(titleStem('decision-2026-pricing-current.txt')).toBe(titleStem('decision-2025-pricing-current.txt'));
  });
});

describe('buildSuggestions', () => {
  it('proposes the later identical-text copy for withdrawal', () => {
    const out = buildSuggestions(
      [src('a', 'brand-voice.md', '2026-12-01', { text_fingerprint: 'f'.repeat(64) }),
       src('b', 'brand-voice-resaved.md', '2026-12-02', { text_fingerprint: 'f'.repeat(64) })],
      new Map(),
    );
    expect(out).toEqual([expect.objectContaining({ type: 'same_text', proposal: 'withdraw_newer_copy', older: expect.objectContaining({ id: 'a' }), newer: expect.objectContaining({ id: 'b' }) })]);
  });

  it('proposes a same-name, similar pair as versions, older superseded by newer', () => {
    const out = buildSuggestions(
      [src('n', 'pricing-2026.txt', '2026-12-03'), src('o', 'pricing-2025.txt', '2026-11-01')],
      new Map([['n:o', VERSION_SIMILARITY - 0.05]]),
    );
    expect(out).toEqual([expect.objectContaining({ type: 'possible_version', proposal: 'mark_older_superseded', older: expect.objectContaining({ id: 'o' }) })]);
  });

  it('proposes nothing for unrelated documents, already-reconciled pairs, or images', () => {
    expect(buildSuggestions([src('a', 'brief.docx', '1'), src('b', 'plan.pdf', '2')], new Map([['a:b', 0.5]]))).toEqual([]);
    expect(buildSuggestions([src('a', 'plan-v1.pdf', '1', { superseded_by_id: 'b' }), src('b', 'plan-v2.pdf', '2')], new Map())).toEqual([]);
    expect(buildSuggestions([src('a', 'hero.png', '1', { kind: 'image_review_copy' }), src('b', 'hero.png', '2', { kind: 'image_review_copy' })], new Map())).toEqual([]);
  });
});
