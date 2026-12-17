// app/api/library/ask-jeeves/route.ts
// Closed 2026-12-17: the old global library routes answered without sign-in. See lib/library/closedRoutes.ts.
import { oldLibraryClosed } from '@/lib/library/closedRoutes';

export const dynamic = 'force-dynamic';

export const GET = oldLibraryClosed;
export const POST = oldLibraryClosed;
