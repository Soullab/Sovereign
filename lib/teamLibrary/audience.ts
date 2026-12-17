import { ALL_ADMIN_ROLES, type AdminRole } from '@/lib/admin/adminAuth';
import { TEAM_LIBRARY_READERS } from '@/lib/teamLibrary/readers';

/**
 * The Team Library routes authenticate against this list, then decide with
 * canReadTeamLibrary(): a signed-in admin who may not read gets 403 (known, not
 * permitted) instead of 401 (not signed in).
 */
export const TEAM_LIBRARY_AUDIENCE: AdminRole[] = Array.from(new Set<AdminRole>([...ALL_ADMIN_ROLES, ...TEAM_LIBRARY_READERS]));
