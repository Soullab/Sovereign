import { redirect } from 'next/navigation';
import { canonicalStudioRoute } from '@/lib/writersStudio/canonicalStudioRoute';

/**
 * /writers-studio/rebuild — now one door into the one Studio.
 *
 * Founder direction 2026-12-15 (qualification, #1938 Gate 3: "independently verify BOTH actual entry routes or choose and test one
 * canonical redirect"): every writer enters the Studio at /writers-studio, so the same privacy protections apply however they arrive
 * (Listen here used a different voice path). The WS-CONVERGENCE-01 grammar already defines this crossing as equivalent:
 * /writers-studio/rebuild?… → /writers-studio?mode=write&… with every query parameter carried, so the writer's Work (m),
 * editorial thread and insight action arrive exactly as before. Nothing is read or written here.
 *
 * History: 2026-09-23 this route mounted RebuildStudioClient (the "restoration"). That workspace and the components in this folder
 * stay in place, because the live Studio imports several of them; only this door now leads to /writers-studio.
 */
export const dynamic = 'force-dynamic';

export default async function WriterStudioRebuildPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (Array.isArray(value)) value.forEach((v) => query.append(key, v));
    else if (typeof value === 'string') query.append(key, value);
  }
  redirect(canonicalStudioRoute('/writers-studio/rebuild', query.toString()).href);
}
