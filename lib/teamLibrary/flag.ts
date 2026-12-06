/**
 * Team Library feature flag (WU-1, Soullab/Sovereign#2422).
 *
 * Off unless TEAM_LIBRARY_ENABLED is exactly '1'. With the flag off every Team Library
 * route answers 404, so the surface does not exist for anyone.
 */
export function teamLibraryEnabled(): boolean {
  return process.env.TEAM_LIBRARY_ENABLED === '1';
}
