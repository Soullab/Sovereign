/**
 * The design record: which repository documents the Team Library may hold, and the
 * manifest that ties an import to one pinned repository version (WU-2, #2422).
 *
 * - Allowlist, not denylist (founder ruling on the WU-2 brief, Q1, 2026-12-05). Anything
 *   not named here is not imported. ops, programme, business, pitch and research are out.
 * - A file with secret-shaped content is refused and reported by path only. Its content
 *   is never stored, logged or shown.
 * - The manifest is derived data: which source holds which path at which version, and the
 *   standing computed for it. It lives beside the originals, not in the database, so WU-2
 *   needs no migration. Older versions simply drop out of the current manifest; nothing is
 *   overwritten and no authority state is changed by an import.
 *
 * Pure: no IO (see manifest.ts for reading and writing).
 */
import type { StandingResult } from './standing';

export const DESIGN_RECORD_FOLDERS = [
  'docs/canon/',
  'docs/design/',
  'docs/specs/',
  'docs/architecture/',
  'docs/governance/',
  'docs/standards/',
] as const;

export const DESIGN_RECORD_FILES = ['docs/PRIORITY_THREAD_LOG.md'] as const;

/** Is this repository path part of the design record? Markdown only, no escapes. */
export function isDesignRecordPath(repoPath: string): boolean {
  if (typeof repoPath !== 'string' || !repoPath.endsWith('.md')) return false;
  if (repoPath.includes('..') || repoPath.startsWith('/') || repoPath.includes('\\') || repoPath.includes('\0')) return false;
  return (DESIGN_RECORD_FILES as readonly string[]).includes(repoPath)
    || DESIGN_RECORD_FOLDERS.some((f) => repoPath.startsWith(f));
}

/** Named patterns only: a hit reports the pattern name, never the matched text. */
const SECRET_SHAPES: Array<[string, RegExp]> = [
  ['private_key_block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ['anthropic_key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['openai_style_key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/],
  ['aws_access_key', /\bAKIA[0-9A-Z]{16}\b/],
  ['github_token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['slack_token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['stripe_live_key', /\b[sr]k_live_[A-Za-z0-9]{16,}/],
  ['url_with_password', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{6,})@/i],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['google_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['sendgrid_key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/],
  ['resend_key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ['huggingface_token', /\bhf_[A-Za-z0-9]{30,}\b/],
  ['bearer_token', /\b(?:Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{24,})/],
  ['secret_assignment', /\b[A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY)[A-Z0-9_]*\s*[=:]\s*["']?([^\s"'`]{12,})/],
];

/** Obvious placeholders in a URL password are not secrets. */
const PLACEHOLDER = /^(?:\$\{?[A-Za-z_]+\}?\}?|<[^>]+>|\[[^\]]+\]|\{\{?[^}]+\}?\}|password|passw0rd|changeme|example\w*|xxx+|\*+|\.\.\.+|your[-_]?\w*|process\.env\.\w+|redacted|placeholder|dummy\w*|test\w*)$/i;
/** Shapes whose captured value is checked against PLACEHOLDER. */
const VALUE_CHECKED = new Set(['url_with_password', 'bearer_token', 'secret_assignment']);

export function secretShapes(text: string): string[] {
  const hits: string[] = [];
  for (const [name, re] of SECRET_SHAPES) {
    const m = re.exec(text);
    if (!m) continue;
    if (VALUE_CHECKED.has(name) && PLACEHOLDER.test(m[1])) continue;
    hits.push(name);
  }
  return hits;
}

export interface ManifestEntry {
  path: string;
  sourceId: string;
  checksum: string;
  standing: StandingResult;
  /** Passages of this document are classified one by one (the priority log). */
  perPassage: boolean;
}

export interface DesignRecordManifest {
  kind: 'team_library_design_record';
  version: 1;
  /** Full 40-character commit the documents were read at. */
  sha: string;
  importedAt: string;
  importedBy: string;
  folders: string[];
  files: string[];
  entries: ManifestEntry[];
  /** Paths refused for secret-shaped content (pattern names only). */
  refused: Array<{ path: string; shapes: string[] }>;
}

export const FULL_SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;

/** A manifest entry is trusted only if its path is in the design record and its ids are well formed. */
export function isValidEntry(e: unknown): e is ManifestEntry {
  const x = e as ManifestEntry;
  return !!x && typeof x === 'object'
    && isDesignRecordPath(x.path)
    && typeof x.sourceId === 'string' && UUID.test(x.sourceId)
    && typeof x.checksum === 'string' && SHA256.test(x.checksum)
    && typeof x.perPassage === 'boolean'
    && !!x.standing && typeof x.standing.standing === 'string' && Array.isArray(x.standing.reasons);
}
