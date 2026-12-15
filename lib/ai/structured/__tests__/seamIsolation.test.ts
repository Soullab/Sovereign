/**
 * AIN-STRUCTURED-INFERENCE-SEAM-01 — what the seam must not touch or become.
 *
 * Comments are stripped before every source check: these modules DISCUSS the
 * vendor they must not import, and a check that counted prose would pass or fail
 * for the wrong reason.
 */

import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const src = (p: string) => strip(readFileSync(join(ROOT, p), 'utf8'));

/**
 * Plain-text seam baseline after the founder-accepted SERVING-IDENTITY / R2
 * amendment. R2 deliberately changed modelService.ts, sovereignRouter.ts and
 * lib/ai/types.ts to carry live serving truth; claudeClient.ts remained byte-
 * identical. The completed R2 head was later canonicalized and R2P1 closed
 * after real cloud/local/fallback witnessing. This pin moves to that governed
 * R2 state, not to an arbitrary later canonical tip.
 */
const CANONICAL = '0ecff4ebacca0d6dd727ddbfe7000e5dbed37f48';

describe('only the adapter may name the vendor', () => {
  it('the neutral types import no SDK', () => {
    expect(src('lib/ai/structured/types.ts')).not.toMatch(/from\s+'@anthropic-ai\/sdk'/);
  });

  it('the router imports no SDK, even lazily by static import', () => {
    expect(src('lib/ai/structured/router.ts')).not.toMatch(/from\s+'@anthropic-ai\/sdk'/);
  });

  it('the router runs no model-selection policy over a structured request', () => {
    expect(src('lib/ai/structured/router.ts')).not.toContain('selectClaudeModel');
    expect(src('lib/ai/structured/anthropicStructuredAdapter.ts')).not.toContain('selectClaudeModel');
  });

  it('the adapter is allowlisted as an approved adapter, not grandfathered', () => {
    const allow = JSON.parse(readFileSync(
      join(ROOT, 'scripts/anthropic-import-allowlist.json'), 'utf8'));
    expect(allow.approved.files).toContain('lib/ai/structured/anthropicStructuredAdapter.ts');
    expect(allow.grandfathered.files)
      .not.toContain('lib/ai/structured/anthropicStructuredAdapter.ts');
  });

  it('no cognitive surface was grandfathered by this lane', () => {
    const allow = JSON.parse(readFileSync(
      join(ROOT, 'scripts/anthropic-import-allowlist.json'), 'utf8'));
    for (const f of ['lib/manuscript/structure/maiaReader.ts', 'lib/manuscript/ask/askReader.ts']) {
      expect(allow.grandfathered.files).not.toContain(f);
      expect(allow.approved.files).not.toContain(f);
    }
  });
});

describe('the existing plain-text seam is untouched', () => {
  it.each([
    'lib/ai/modelService.ts',
    'lib/ai/sovereignRouter.ts',
    'lib/ai/claudeClient.ts',
    'lib/ai/types.ts',
  ])('%s is byte-identical to canonical', (p) => {
    const now = execSync(`git hash-object ${JSON.stringify(p)}`, { cwd: ROOT }).toString().trim();
    const was = execSync(`git rev-parse ${CANONICAL}:${JSON.stringify(p)}`, { cwd: ROOT })
      .toString().trim();
    expect(now).toBe(was);
  });
});

/**
 * WHAT THIS BLOCK USED TO ASSERT, AND WHY IT NOW ASSERTS SOMETHING ELSE.
 *
 * While the seam was an unmerged PR carrying no caller, custody could be stated
 * as "the whole diff against canonical is confined to `lib/ai/structured/`".
 * That premise was the PR's own — "no caller is migrated in this PR" — and the
 * first caller migration is precisely the change that retires it. Kept as
 * written, it would have to enumerate every file of whatever feature lane a
 * migration happens to land on, and would fail for the wrong reason.
 *
 * The invariant worth keeping is the one it was really protecting, and it
 * outlives the PR: A CALLER MIGRATION MUST BEND THE CALLER TO THE SEAM, NEVER
 * THE SEAM TO THE CALLER. A migration that "worked" by loosening the router, or
 * by teaching the adapter about one caller's shape, would have migrated nothing
 * — it would have moved the vendor coupling one file inward. So the seam's four
 * source files are pinned byte-identical.
 *
 * Its tests are deliberately NOT pinned: each new caller adds its own proof, and
 * that is the seam being used, not altered.
 *
 * ── AMENDED 2026-09-08 · AIN-STRUCTURED-PROVENANCE-01 ─────────────────────
 *
 * The pin used to name the seam's MERGE commit, as though the seam could never
 * legitimately change. Then it did: `provenance.model` recorded the model
 * REQUESTED, which is correct and load-bearing, and Encounter's G8 witness
 * needed a second fact — the model the provider REPORTS as having answered.
 * The repair was additive and founder-authorized, and this guard failed.
 *
 * ⭐ IT WAS RIGHT TO FAIL. It was not a stale test; it was a constitutional stop
 * asking *who authorized the seam itself to change?* — a question that now has
 * an answer. The correct response was never to weaken the pin, and never to
 * teach it to guess:
 *
 *   ⛔ no caller exception · ⛔ no branch-name inspection · ⛔ no
 *   "if this change belongs to the seam lane, skip the byte comparison"
 *
 * Any of those would gut the instrument. Instead the BASELINE MOVES, and moving
 * it is itself a governed act:
 *
 *   ordinary caller work        → the byte pin is immovable
 *   governed seam amendment     → the founder may move the baseline,
 *                                 and the pin is immovable again
 *
 * THE AMENDED INVARIANT: a caller migration must bend the caller to the governed
 * structured-inference seam, never the seam to the caller. The seam itself may
 * change only through an explicitly authorized amendment of its governing
 * contract. Such an amendment establishes a new governed seam baseline; moving
 * that baseline is itself a governed act, never an automatic test repair.
 */

/** Historical evidence: the commit that first merged the seam. Never deleted. */
const ORIGINAL_SEAM_MERGE = '8b31d931c2ca4349b08fa49428b2e93508f47613';

/**
 * The ACTIVE pin. Founder-authorized 2026-12-15 ("Yes, make it default"): the provider cache is opt-in. types.ts gains
 * `providerCache`; the adapter sends no cache marker of any kind unless a request sets it to true, and `noCache: true`
 * still wins (sanctuaryNoCache.test.ts). policy.ts and router.ts are unchanged. Prior governed baseline:
 * f43528843a00b99e029f2f9ea23d2f4981d7871e (2026-12-15).
 *
 * Previous pin's note, kept: founder-authorized 2026-12-15 ("Yes, skip caching"): Sanctuary turns carry no provider cache marker.
 * types.ts gains the optional `noCache` flag; the adapter sends neither system breaks nor the history marker when it is
 * true (sanctuaryNoCache.test.ts). Absent or false, every request is byte-for-byte as under the prior pin. policy.ts and
 * router.ts are unchanged. Prior governed baseline: 661d8c037a8c16b0f801658944ea5c81690a9724 (2026-12-15).
 *
 * Previous pin's note, kept: founder-authorized 2026-12-15 ("Yes, allow it"), conversation-history caching: when a request carries
 * earlier turns, the adapter marks its last message cacheable (the words unchanged); a single-message request goes up the
 * wire exactly as before (anthropicHistoryCache.test.ts). This amendment changed only anthropicStructuredAdapter.ts; the
 * other three seam files are byte-identical to the prior pin. Prior governed baseline:
 * 47c5dd2cd19e18cbd88198d825bf7ff497ee0402 (2026-12-15).
 *
 * Previous pin's note, kept: founder-authorized 2026-12-15 ("Yes, move it"), Writer's Studio prompt caching: the request may carry
 * optional `cacheBreaks` (character offsets into `system`; the text sent is unchanged) and the result's usage may report
 * cached input tokens. The founder was told this also accepts the router state from 1103bcdfc (2026-10-26), which had
 * already left the prior pin. Prior governed baseline: 8ea119d52cbf0d79ab641943930cf0b294bbfbb1 (2026-10-02).
 *
 * Previous pin's note, kept: founder-authorized 2026-10-02 (editorial disclosure repair).
 * The governed amendment extends the shared structured-inference result with a
 * dispatch observation and preserves the adapter wrapper that classifies whether
 * a provider response was observed. The router carries that fact without vendor
 * imports; policy.ts is unchanged. Prior governed baseline:
 * c4f96c853ba9246546383a93875b4ae5519e8c1b (2026-09-18).
 *
 * The authorization is narrow and worth stating exactly: **those four seam-file
 * states at this commit** constitute the new governed baseline. The commit also
 * carries witness-side work, and no unrelated file gains constitutional status
 * by having travelled in the same commit — this guard resolves four paths.
 */
const GOVERNED_SEAM_BASELINE = '396b049c37d9c10a50f08f0c55633859352f1666';

describe('callers bend to the seam, never the seam to a caller', () => {
  it.each([
    'lib/ai/structured/types.ts',
    'lib/ai/structured/policy.ts',
    'lib/ai/structured/router.ts',
    'lib/ai/structured/anthropicStructuredAdapter.ts',
  ])('%s is byte-identical to the governed seam baseline', (p) => {
    const now = execSync(`git hash-object ${JSON.stringify(p)}`, { cwd: ROOT }).toString().trim();
    const was = execSync(`git rev-parse ${GOVERNED_SEAM_BASELINE}:${JSON.stringify(p)}`, { cwd: ROOT })
      .toString().trim();
    expect(now).toBe(was);
  });

  it('the original merge is preserved as history, and the baseline has genuinely moved', () => {
    /* Both facts matter. Deleting the original would erase the evidence that the
       seam once shipped unamended; letting the two be equal would mean no
       governed amendment ever happened. */
    expect(ORIGINAL_SEAM_MERGE).toBe('8b31d931c2ca4349b08fa49428b2e93508f47613');
    expect(GOVERNED_SEAM_BASELINE).not.toBe(ORIGINAL_SEAM_MERGE);
  });

  it('⛔ the pin is unconditional — no caller, lane or branch may talk it out of comparing', () => {
    /* A pin that can be talked out of is not a pin.
     *
     * The first version of this control scanned the whole file for words like
     * "branch" and "skip" — and failed on ITS OWN TITLE AND ITS OWN PATTERN.
     * That is the ratified C21 lesson for the fifth time in this lane: a scan
     * that reads prose fails on the file documenting its own compliance.
     *
     * So it asserts the actual property instead: the body that performs the byte
     * comparison contains no branch of any kind. It hashes, it resolves, it
     * expects. There is nowhere for an exception to live. */
    const self = readFileSync(join(ROOT, 'lib/ai/structured/__tests__/seamIsolation.test.ts'), 'utf8');
    const marker = "'%s is byte-identical to the governed seam baseline'";
    const start = self.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const body = self.slice(start, self.indexOf('});', start));
    expect(body).toMatch(/git hash-object/);
    expect(body).toMatch(/GOVERNED_SEAM_BASELINE/);
    expect(body).not.toMatch(/\bif\b|\?\.|\|\||&&|process\.env|return\b/);
  });

  /* The seam's whole point is that a caller cannot name its provider. A
     migration that reintroduced an injectable client would have kept the
     coupling and merely renamed it. */
  it.each([
    'lib/manuscript/structure/maiaReader.ts',
    'lib/manuscript/ask/askReader.ts',
  ])('%s takes no client and names no provider', (p) => {
    const text = src(p);
    expect(text).not.toMatch(/from\s+'@anthropic-ai\/sdk'/);
    expect(text).not.toMatch(/client\?:/);
    expect(text).not.toContain('new Anthropic(');
  });
});
