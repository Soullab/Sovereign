/**
 * Marketing planning rows share `ops_tasks` with the founder's own tasks, told apart by
 * `metadata.source`. They belong to their admin pages (/admin/marketing-roadmap,
 * /admin/income-model), never to a founder task list. This is the one list of those sources, so
 * every founder surface that reads `ops_tasks` excludes the same rows (#2422, workspace review Q3).
 *
 * Each entry mirrors the exported source constant of its state module; a test pins them.
 */
export const MARKETING_PLANNING_SOURCES = [
  'marketing-roadmap', // lib/marketing/roadmapState.ts
  'income-model', // lib/marketing/incomeModelState.ts
  'team-roles', // lib/marketing/teamRolesState.ts
  'team-orientation', // lib/marketing/teamOrientationState.ts
  'writers-growth', // lib/marketing/writersGrowthState.ts
] as const;

/** SQL condition on an `ops_tasks` row (optionally aliased) that keeps marketing planning rows out. */
export function notMarketingPlanning(alias?: string): string {
  const col = alias ? `${alias}.metadata` : 'metadata';
  const list = MARKETING_PLANNING_SOURCES.map((s) => `'${s}'`).join(', ');
  return `COALESCE(${col}->>'source', '') NOT IN (${list})`;
}
