/**
 * The old global "Ask Jeeves" library routes are closed (Kelly, 2026-12-17: "Yes, close them").
 *
 * Why: /maia/library, /api/library/ask-jeeves, /api/library/stats and /api/library/search answered
 * without sign-in, and ask-jeeves sent library text and questions to Kimi (Moonshot) when
 * MOONSHOT_API_KEY was set. That is not Soullab's sovereignty rule (Claude primary, no other
 * cloud AI) and not "Jeeves stays internal behind MAIA in one voice".
 *
 * The governed way MAIA reads Soullab's papers is the Team Library (lib/teamLibrary). Whether
 * and how a Jeeves place is built on it is a separate founder decision.
 *
 * The old handlers stay in git history. LibraryService is untouched: the oracle's own library
 * frame is still behind its own switch.
 */
import { NextResponse } from 'next/server';

export const OLD_LIBRARY_CLOSED_MESSAGE = 'This page has closed. Ask MAIA in your conversation instead.';

export function oldLibraryClosed() {
  return NextResponse.json(
    { error: OLD_LIBRARY_CLOSED_MESSAGE },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
}
