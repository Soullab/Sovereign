/**
 * Who may open the internal marketing workspace.
 *
 * Founder rulings, 2026-12-05 (Soullab/Sovereign#2422):
 *   - R5: one new least-privilege admin role, "admin support", for the marketing team.
 *   - Scope: "Full marketing workspace": the marketing roadmap, the Writer's Studio growth
 *     panel, the Creative Field, the income model, and every future marketing-lane surface.
 *     Not the member directory, monitoring, role grants, or member and Sanctuary data.
 *
 * Every marketing-lane route admits exactly this list, so a new marketing surface that uses
 * it carries the ruling automatically. `admin_support` is deliberately NOT in
 * ALL_ADMIN_ROLES (the default of checkAdminAuth), so the routes that pass no role list
 * keep refusing it. `operations` stays because removing it was not ruled.
 *
 * Kept in its own module, apart from adminAuth.ts, so route tests that mock adminAuth
 * still see the real list.
 */
import type { AdminRole } from '@/lib/admin/adminAuth';

export const MARKETING_WORKSPACE_ROLES: AdminRole[] = ['founder', 'cto', 'operations', 'admin_support'];
