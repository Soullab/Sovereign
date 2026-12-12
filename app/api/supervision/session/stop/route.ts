/**
 * Stop Clinical Supervision Session
 * POST /api/supervision/session/stop
 *
 * Stops an active session and triggers analysis pipeline.
 *
 * Owner-only (PRACTITIONER-SESSION-OWNERSHIP-01). The check comes FIRST: before the segment-gate flush
 * (which writes a transcript segment), before the assembler is started and before the session is
 * stopped, so a session that is not the caller's has none of those done to it. It answers the same 404
 * as an absent id.
 */

export const dynamic = 'force-dynamic';
export const revalidate = false;

import { NextRequest, NextResponse } from 'next/server';
import {
  stopSession,
  getSession,
  updateSession,
  enqueueJob,
  getTranscript,
  addTranscriptSegment,
  getRecentTranscriptTexts,
} from '@/lib/supervision/SupervisionStore';
import { analyzeSession } from '@/lib/supervision/ClinicalSupervisionEngine';
import { runSessionSynthesis } from '@/lib/supervision/SessionSynthesizer';
import { runAssembly } from '@/lib/supervision/transcriptAssembler';
import { flushPendingCandidate } from '@/lib/supervision/segmentGate';
import { isLikelyPhantomDuplicate } from '@/lib/scribe/transcriptCleaner';
import { requireSessionMember } from '@/lib/auth/requireSessionMember';
import { requireOwnedSession } from '@/lib/auth/requireOwnedSession';

interface StopSessionRequest {
  sessionId: string;
  triggerAnalysis?: boolean; // Default true
  totalDurationMs?: number;
  speakerCount?: number;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionMember(request);
    if ('error' in actor) return actor.error;
    const body: StopSessionRequest = await request.json();

    if (!body.sessionId) {
      return NextResponse.json({
        success: false,
        error: 'sessionId is required'
      }, { status: 400 });
    }

    const owned = await requireOwnedSession(actor.memberId, body.sessionId);
    if ('error' in owned) return owned.error;

    // Stop the session
    const session = await stopSession(body.sessionId);

    // Phase A.2 — flush any pending candidate from the segment gate so an
    // in-flight utterance isn't dropped silently when the session closes.
    // Runs before assembly so the assembler sees the complete final picture.
    try {
      const flushDecision = flushPendingCandidate(body.sessionId);
      if (flushDecision.shouldFinalize && flushDecision.finalText) {
        const recentTexts = await getRecentTranscriptTexts(body.sessionId, 5);
        if (!isLikelyPhantomDuplicate(flushDecision.finalText, recentTexts)) {
          await addTranscriptSegment({
            sessionId: body.sessionId,
            speaker: flushDecision.speaker ?? 'unknown',
            speakerConfidence: 0.8,
            startMs: flushDecision.finalStartMs ?? 0,
            endMs: flushDecision.finalEndMs ?? 0,
            text: flushDecision.finalText,
            transcriptionConfidence: 0.9,
            chunkIndex: flushDecision.finalChunkIndex ?? -1,
          });
          console.log(
            `[SegmentGate] Flushed pending candidate on stop (${flushDecision.reason}): ${flushDecision.finalText.length} chars`
          );
        } else {
          console.log(
            `[SegmentGate] Flushed candidate suppressed as duplicate at stop: ${flushDecision.finalText.length} chars`
          );
        }
      }
    } catch (flushErr) {
      console.error('[SegmentGate] Flush-on-stop failed (non-fatal):', flushErr);
    }

    // Fire-and-forget transcript assembly — must not block the stop response
    runAssembly(body.sessionId).catch(err =>
      console.error('[Assembler] Post-stop assembly failed:', err)
    );

    if (!session) {
      // Check if session exists but is already stopped
      const existingSession = await getSession(body.sessionId);
      if (existingSession) {
        // Idempotent: already stopped is success (handles double-click, retries)
        return NextResponse.json({
          success: true,
          session: {
            id: existingSession.id,
            endedAt: existingSession.ended_at,
            processingStatus: existingSession.processing_status
          },
          analysisQueued: false,
          alreadyStopped: true
        });
      }

      return NextResponse.json({
        success: false,
        error: 'Session not found'
      }, { status: 404 });
    }

    // Update with additional metadata
    if (body.totalDurationMs || body.speakerCount) {
      await updateSession(body.sessionId, {
        total_duration_ms: body.totalDurationMs,
        speaker_count: body.speakerCount
      });
    }

    console.log(`🛑 [SUPERVISION] Session stopped: ${session.id}`);

    // Trigger analysis if requested (default: true). A session started with
    // Session Support Off (metadata.sessionSupport === false) is never analysed,
    // whatever the client sends.
    const supportOff = (session.metadata as Record<string, unknown> | undefined)?.sessionSupport === false;
    const triggerAnalysis = body.triggerAnalysis !== false && !supportOff;
    let analysisQueued = false;

    // If not triggering analysis, mark as complete immediately
    if (!triggerAnalysis) {
      await updateSession(body.sessionId, { processing_status: 'complete' });
    } else if (triggerAnalysis) {
      // Get transcript for analysis
      const transcript = await getTranscript(body.sessionId);

      if (transcript.length > 0) {
        // Update status
        await updateSession(body.sessionId, { processing_status: 'analyzing' });

        // Queue analysis jobs
        await Promise.all([
          enqueueJob({ sessionId: body.sessionId, jobType: 'analyze_patterns', priority: 3 }),
          enqueueJob({ sessionId: body.sessionId, jobType: 'analyze_countertransference', priority: 3 }),
          enqueueJob({ sessionId: body.sessionId, jobType: 'analyze_interventions', priority: 4 }),
          enqueueJob({ sessionId: body.sessionId, jobType: 'detect_ruptures', priority: 2 }),
          enqueueJob({ sessionId: body.sessionId, jobType: 'generate_documentation', priority: 5 })
        ]);

        analysisQueued = true;
        console.log(`📊 [SUPERVISION] Analysis jobs queued for session ${session.id}`);

        // For immediate feedback, run quick analysis inline
        // (Full analysis happens via job queue for longer sessions)
        if (transcript.length <= 100) {
          try {
            const insights = await analyzeSession(body.sessionId, transcript);

            // Generate session essence (Fathom-like summary)
            const essence = await runSessionSynthesis(body.sessionId);

            await updateSession(body.sessionId, { processing_status: 'complete' });

            return NextResponse.json({
              success: true,
              session: {
                id: session.id,
                endedAt: session.ended_at,
                processingStatus: 'complete',
                transcriptSegments: transcript.length,
                hasEssence: !!essence
              },
              insights: insights.map(i => ({
                type: i.insight_type,
                content: i.content,
                significance: i.significance
              })),
              essence: essence ? {
                title: essence.title,
                coreInsight: essence.coreInsight,
                themes: essence.themes
              } : null
            });
          } catch (analysisError) {
            console.error('Analysis error (non-fatal):', analysisError);
            // Continue - analysis will be retried via job queue
          }
        } else {
          // For longer sessions, also queue the synthesis job
          await enqueueJob({
            sessionId: body.sessionId,
            jobType: 'generate_summary',
            priority: 6 // Run after other analysis jobs complete
          });
        }
      } else {
        console.log(`⚠️ [SUPERVISION] No transcript segments for session ${session.id}`);
      }
    }

    // Get updated session to return correct status
    const updatedSession = await getSession(body.sessionId);

    return NextResponse.json({
      success: true,
      session: {
        id: session.id,
        endedAt: updatedSession?.ended_at || session.ended_at,
        processingStatus: updatedSession?.processing_status || 'complete'
      },
      analysisQueued
    });

  } catch (error) {
    console.error('🔴 [SUPERVISION] Error stopping session:', error);

    return NextResponse.json({
      success: false,
      error: 'Failed to stop session'
    }, { status: 500 });
  }
}
