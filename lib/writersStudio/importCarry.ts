/**
 * What an import carries into its new Work (WS beta case study 2026-12-13).
 *
 * - the spark the member chose to hold ("purpose"), and
 * - the program whose door the member imported at (its own link chose it, ?path=…), so a College Essay import is a
 *   College Essay Work, exactly as Begin would make it.
 *
 * Only these are sent. A program's recommended settings are sent only when the member ticks them at Begin (F19); import
 * does not show them, so it never sends them. The server alone decides whether the Work may join a program students may
 * use (age attestation, #1900); a refusal throws, and the caller tells the member plainly that the manuscript is saved.
 */
export type ImportCarryFetch = (url: string, init?: RequestInit) => Promise<Response>;

export function importCarryPatch(spark: string | null, programId: string | null): { purpose?: string; studioPath?: string } | null {
  const patch: { purpose?: string; studioPath?: string } = {};
  if (spark !== null) patch.purpose = spark;
  if (programId !== null) patch.studioPath = programId;
  return Object.keys(patch).length > 0 ? patch : null;
}

export async function carryImportIntoWork(
  apiFetch: ImportCarryFetch,
  manuscriptId: string,
  spark: string | null,
  programId: string | null,
): Promise<void> {
  const patch = importCarryPatch(spark, programId);
  if (!patch) return;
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
