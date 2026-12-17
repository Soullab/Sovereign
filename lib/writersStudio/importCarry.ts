/**
 * What an import carries into its new Work (WS beta case study 2026-12-13).
 *
 * - the spark the member chose to hold ("purpose"), and
 * - the program whose door the member imported at (its own link chose it, ?path=…), so a College Essay import is a
 *   College Essay Work, exactly as Begin would make it.
 *
 * The import page shows the program and its recommended setting exactly as Begin does: the member may keep the Work out
 * of the program, and the setting is sent only while they keep it ticked (F19). Nothing joins silently. The server alone
 * decides whether the Work may join a program students may
 * use (age attestation, #1900); a refusal throws, and the caller tells the member plainly that the manuscript is saved.
 */
import { declaredSanctuaryPosture } from '@/lib/sanctuary/currentClientPosture';
export type ImportCarryFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface ImportProgramChoice {
  /** The program the member kept for this import, or null when they chose ordinary writing (or there was no program door). */
  programId: string | null;
  /** True only while the member keeps the program's recommended "pause MAIA's revisions" ticked. */
  revisionsPausedConfirmed: boolean;
}

type ImportCarryPatch = { purpose?: string; form?: string; studioPath?: string; maiaRevisionsPaused?: true; carriedFrom?: 'opening'; sanctuary?: boolean | 'no_live_settings' };

export function importCarryPatch(spark: string | null, choice: ImportProgramChoice, form: string | null = null): ImportCarryPatch | null {
  const patch: ImportCarryPatch = {};
  if (spark !== null) patch.purpose = spark;
  if (form !== null) patch.form = form;
  if (choice.programId !== null) {
    patch.studioPath = choice.programId;
    if (choice.revisionsPausedConfirmed) patch.maiaRevisionsPaused = true;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export async function carryImportIntoWork(
  apiFetch: ImportCarryFetch,
  manuscriptId: string,
  spark: string | null,
  choice: ImportProgramChoice,
  /** The spark came from New Work's conversation: the server keeps it only in Ordinary, asked again at this save. */
  fromOpening = false,
  form: string | null = null,
): Promise<void> {
  const base = importCarryPatch(spark, choice, form);
  if (!base) return;
  // The form always comes from the opening, so it always goes through the server's posture check.
  const patch: ImportCarryPatch = (fromOpening && spark !== null) || form !== null ? { ...base, carriedFrom: 'opening', ...declaredSanctuaryPosture() } : base;
  const listing = await apiFetch('/api/sovereign/living-works');
  const body = await listing.json().catch(() => null) as { works?: { id: string; expressions?: { expressionId: string }[] }[] } | null;
  const work = body?.works?.find((w) => (w.expressions ?? []).some((e) => e.expressionId === manuscriptId));
  if (!work) throw new Error('work for import');
  const response = await apiFetch('/api/sovereign/living-works/' + work.id, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) throw new Error('import carry:' + response.status);
}
