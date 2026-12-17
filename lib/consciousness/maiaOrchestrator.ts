// @ts-nocheck - Consciousness prototype with nullable inference issues (needs refactoring)
// backend: lib/consciousness/maiaOrchestrator.ts

/**
 * MAIA CONSCIOUSNESS ORCHESTRATOR
 *
 * Central fail-soft consciousness coordination system that combines:
 * - Safe Gebser analysis (consciousness structure detection)
 * - Safe elemental field analysis
 * - Conversational elemental intelligence (phase-based tracking)
 * - Local MAIA response generation
 *
 * This orchestrator ensures MAIA always responds even if individual
 * consciousness layers fail. Each layer is wrapped in safe interfaces
 * that return null on error instead of throwing.
 */

import { randomUUID } from 'crypto';
import { safeGebserAnalysis } from '@/lib/consciousness/safe-gebser';
import { safeElementalFieldState, safeElementalFieldSummary } from '@/lib/consciousness/safe-elemental-field';
import { ConversationalElementalIntelligence } from '@/lib/consciousness/conversational-elemental-intelligence';
import { getMaiaResponse } from '@/lib/sovereign/maiaService';
import { getConversationContext, ConversationContext } from '@/lib/consciousness/conversationContext';
import { claudeDevOrchestration, type DevModeContext, type ClaudeDevAnalysis } from '@/lib/development/claude-dev-orchestration';
import { MemoryBundleService, type MemoryBundle } from '@/lib/memory/MemoryBundle';
import { MemoryWritebackService, type MemoryMode } from '@/lib/memory/MemoryWriteback';
import { resolveMemoryMode, logMemoryGateDenial } from '@/lib/memory/MemoryGate';
import { containsSensitiveData } from '@/lib/memory/sensitivePatterns';
import { getMCPConsciousnessIntegration, type OracleContextEnrichment } from '@/lib/mcp/integrations';
import {
  retrieveGovernedKnowledge,
  formatGovernedKnowledgeAddendum,
  type GovernedRetrievalHit,
} from '@/lib/ain/knowledge/GovernedRetrievalService';
import { teamLibraryMaterialForTurn, type TurnMaterial } from '@/lib/teamLibrary/turnRetrieval';
import { computeFacetDecision, type FacetDecisionPacket } from '@/lib/consciousness/FacetDecisionLoop';
import { logAgentRun, logIntegrationPass } from '@/lib/services/corpusCallosumService';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import { recordConsentState } from '@/lib/provenance/consentState';

// ─── Recall Quality Helpers ───────────────────────────────────────────────────
function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

/**
 * Content-free scalar (0-100) measuring recall health.
 * Weights: crossShare 45%, semanticRate 30%, bundleScore 20%, breakthroughs 5%
 */
function computeRecallQuality(stats: {
  turnsRetrieved: number;
  turnsCrossSession?: number;
  semanticHits: number;
  breakthroughsFound: number;
}, bundleChars: number): number {
  const turns = Math.max(1, stats.turnsRetrieved || 0);

  // how much recall came from prior sessions
  const crossShare = clamp01((stats.turnsCrossSession ?? 0) / turns);

  // how "semantic" the recall was (vector hits per turn retrieved)
  const semanticRate = clamp01((stats.semanticHits ?? 0) / turns);

  // saturate around ~1200 chars
  const bundleScore = clamp01(bundleChars / 1200);

  const breakthroughScore = clamp01((stats.breakthroughsFound ?? 0) / 3);

  // 0..100
  const score01 =
    0.45 * crossShare +
    0.30 * semanticRate +
    0.20 * bundleScore +
    0.05 * breakthroughScore;

  return Math.round(score01 * 100);
}

/**
 * Content-free scalar (0-100) estimating "bloat risk":
 * high when bundleChars is large but semantic retrieval is weak.
 */
function computeBloatRisk(stats: {
  turnsRetrieved: number;
  semanticHits: number;
  turnsCrossSession?: number;
}, bundleChars: number): number {
  const turns = Math.max(1, stats.turnsRetrieved || 0);

  const semanticRate = clamp01((stats.semanticHits ?? 0) / turns);
  const crossShare = clamp01((stats.turnsCrossSession ?? 0) / turns);

  // saturate around ~2000 chars for bloat-risk
  const charsScore = clamp01(bundleChars / 2000);

  // high penalty when semanticRate is low
  const semanticPenalty = 1 - semanticRate;

  // tiny penalty when it's not cross-session
  const crossPenalty = 1 - crossShare;

  const risk01 =
    0.60 * charsScore +
    0.30 * semanticPenalty +
    0.10 * crossPenalty;

  return Math.round(clamp01(risk01) * 100);
}

export interface MaiaConsciousnessInput {
  message: string;
  userId: string;
  sessionId: string;
  exchangeId?: string;
  conversationHistory?: any[];
  meta?: { explorerId?: string; userId?: string; sessionId?: string; [key: string]: any };
  context?: any;
  // Route/profile tracing for corpus callosum filtering
  originRoute?: string;              // e.g. '/api/sovereign/app/maia', '/api/between/chat'
  processingProfileOverride?: string; // Override computed profile (e.g. 'BETWEEN')
}

export interface ConsciousnessAnalysis {
  gebserStructure?: any;
  elementalField?: any;
  elementalFieldSummary?: any;
  conversationalElemental?: {
    context: any;
    phaseInfo: any;
  };
  analysisMetadata: {
    layersSuccessful: string[];
    layersFailed: string[];
    totalLayers: number;
    successRate: number;
  };
}

export interface MaiaConsciousnessResponse {
  message: string;
  consciousness: ConsciousnessAnalysis;
  route: {
    endpoint: string;
    type: string;
    operational: boolean;
    mode: string;
    safeMode: boolean;
  };
  session: {
    id: string;
  };
  metadata: any;
  /**
   * Present only when the turn used Team Library material. Post-turn writers that derive
   * personal memory from the answer must skip such a turn; the ledger links it to sources.
   */
  teamLibrary?: { sourceIds: string[] };
}

/**
 * Initialize conversational elemental intelligence (singleton)
 */
let conversationalElementalIntelligence: ConversationalElementalIntelligence | null = null;

function getConversationalElementalIntelligence(): ConversationalElementalIntelligence {
  if (!conversationalElementalIntelligence) {
    conversationalElementalIntelligence = new ConversationalElementalIntelligence();
  }
  return conversationalElementalIntelligence;
}

/**
 * Generate MAIA response with full consciousness analysis
 *
 * This is the main function that orchestrates all consciousness layers
 * and generates MAIA's response. Each layer is fail-safe.
 */
/**
 * Adaptive complexity analysis - determines which consciousness layers are needed
 */
function analyzeMessageComplexity(message: string, conversationHistory: any[] = []): {
  level: 'simple' | 'moderate' | 'complex' | 'profound';
  requiredLayers: string[];
  reasoning: string;
} {
  const msgLower = message.toLowerCase();
  const msgWords = message.split(/\s+/).length;

  // Simple greetings and basic interactions
  const simplePatterns = [
    /^(hi|hello|hey|thanks|thank you|yes|no|ok|okay)\.?$/i,
    /^(good morning|good evening|good night)\.?$/i,
    /^(how are you|what's up)(\?)?$/i
  ];

  // Moderate complexity - questions requiring thoughtful responses
  const moderatePatterns = [
    /\b(how|what|why|when|where|explain|help me understand)\b/i,
    /\b(question|problem|issue|challenge)\b/i
  ];

  // Complex - deep personal, philosophical, or technical topics
  const complexPatterns = [
    /\b(meaning|purpose|consciousness|spiritual|philosophy|existence|soul)\b/i,
    /\b(anxiety|depression|trauma|healing|growth|transformation)\b/i,
    /\b(relationship|love|family|career|life direction)\b/i
  ];

  // Profound - existential, mystical, or highly technical queries
  const profoundPatterns = [
    /\b(reality|truth|awakening|enlightenment|transcendence|wisdom)\b/i,
    /\b(quantum|consciousness field|elemental|sacred)\b/i,
    /\b(paradox|mystery|divine|cosmos|universe)\b/i
  ];

  // Check patterns and word count
  if (msgWords <= 5 && simplePatterns.some(pattern => pattern.test(message))) {
    return {
      level: 'simple',
      requiredLayers: ['maia-core'], // Only core MAIA response
      reasoning: 'Simple greeting or basic interaction - minimal processing needed'
    };
  }

  if (profoundPatterns.some(pattern => pattern.test(msgLower)) || msgWords > 50) {
    return {
      level: 'profound',
      requiredLayers: ['maia-core', 'gebser-analysis', 'elemental-field', 'elemental-field-summary', 'conversational-elemental'],
      reasoning: 'Deep philosophical/spiritual topic - full consciousness analysis beneficial'
    };
  }

  if (complexPatterns.some(pattern => pattern.test(msgLower)) || msgWords > 25) {
    return {
      level: 'complex',
      requiredLayers: ['maia-core', 'gebser-analysis', 'elemental-field'],
      reasoning: 'Personal/complex topic - consciousness awareness helpful'
    };
  }

  if (moderatePatterns.some(pattern => pattern.test(msgLower)) || msgWords > 10) {
    return {
      level: 'moderate',
      requiredLayers: ['maia-core', 'gebser-analysis'],
      reasoning: 'Thoughtful question - light consciousness analysis valuable'
    };
  }

  return {
    level: 'simple',
    requiredLayers: ['maia-core'],
    reasoning: 'Default to simple processing for efficiency'
  };
}

/**
 * Internal sentinel — sanctuary skip is not an error and must not be logged as one.
 * CONVERGENCE-01 Cut 1A.
 */
class SanctuarySkip extends Error {}

export async function generateMaiaTurn(input: MaiaConsciousnessInput): Promise<MaiaConsciousnessResponse> {
  const { message, userId, sessionId, exchangeId, conversationHistory = [], meta = {}, context = {}, originRoute, processingProfileOverride } = input;

  // 📊 Generate traceId for memory audit trail (use existing if provided, else create new)
  const traceId = (meta as any).traceId || randomUUID();

  // 🧠 MAIA-PAI CONVERSATIONAL KERNEL: Initialize conversation context
  const conversationContext = getConversationContext(sessionId);
  conversationContext.updateConversationDepth(message);

  // Get MAIA-PAI depth configuration for this conversation
  const depthConfig = conversationContext.getDepthConfig('adaptive');

  console.log(`🌀 MAIA-PAI Context: ${conversationContext.getSpine().conversationDepth} depth | Turn ${conversationContext.getSpine().messageCount} | Trust: ${(conversationContext.getSpine().trustLevel * 100).toFixed(0)}%`);
  console.log(`🎭 Response config: ${depthConfig.maxTokens} tokens max | Style: ${depthConfig.responseStyle}`);

  // 🎯 PERFORMANCE PROFILING: Track each major stage for optimization
  const performanceProfile = {
    totalDuration: 0,
    stages: {
      initialization: 0,
      complexityAnalysis: 0,
      maiaPaiKernel: 0,
      maiaCore: 0,
      gebserAnalysis: 0,
      elementalField: 0,
      elementalSummary: 0,
      conversationalElemental: 0,
      compilation: 0
    }
  };

  // 🧠 ADAPTIVE INTELLIGENCE: Analyze message complexity first
  const complexityStartTime = Date.now();
  const complexityAnalysis = analyzeMessageComplexity(message, conversationHistory);
  performanceProfile.stages.complexityAnalysis = Date.now() - complexityStartTime;
  console.log(`🎯 Message complexity: ${complexityAnalysis.level} | Required layers: ${complexityAnalysis.requiredLayers.join(', ')}`);
  console.log(`💭 Reasoning: ${complexityAnalysis.reasoning}`);

  // 🌀 FACET DECISION LOOP: Spiralogic circulatory governor
  // Determines active facet, integrity risks, and response posture
  //
  // 🔒 SANCTUARY GATE (CONVERGENCE-01 Cut 1A, the one authorized /between touch).
  //
  // computeFacetDecision derives active facet, integrity risks, handoff readiness and
  // language hints FROM THE MEMBER'S MESSAGE. On a sanctuary turn that derivation must not
  // happen at all — not computed, not logged, not handed downstream. The lane's sovereignty
  // invariant is that the orientation contract is absolutely null under sanctuary, and the
  // service boundary enforces it again; this gate stops the derivation at its source rather
  // than relying on the downstream refusal alone.
  //
  // Hoisted here from its original site below (the predicate is unchanged and depends on
  // nothing computed in between) so the gate can precede the computation.
  const isSanctuary = (meta as any)?.sanctuary === true;

  let facetDecision: FacetDecisionPacket | null = null;
  if (isSanctuary) {
    console.log('🔒 [Sanctuary] Facet decision skipped — no orientation derived this turn');
  }
  try {
    if (isSanctuary) throw new SanctuarySkip();
    facetDecision = computeFacetDecision(
      message,
      conversationHistory.map(h => ({ role: h.role || 'user', content: h.content || '' })),
      undefined // previousFacet - could be tracked in session
    );
    console.log(`🌀 Facet Decision: ${facetDecision.activeFacet} | Posture: ${facetDecision.posture}`);
    if (facetDecision.integrityFlags.water_rush_risk) {
      console.log(`⚠️ INTEGRITY: Water rush risk detected`);
    }
    if (facetDecision.integrityFlags.threshold_collapse_risk) {
      console.log(`⚠️ INTEGRITY: Threshold collapse risk detected`);
    }
    if (facetDecision.handoff) {
      console.log(`🔄 Handoff ready: ${facetDecision.handoff.from} → ${facetDecision.handoff.to}`);
    }
  } catch (error) {
    if (!(error instanceof SanctuarySkip)) {
      console.warn('Facet decision computation failed (continuing without):', error);
    }
  }

  // 🚀 CLAUDE DEVELOPMENT MODE: Initialize development analysis context
  const devModeContext: DevModeContext = {
    sessionId,
    currentInput: message,
    conversationHistory,
    orchestrationConfig: {
      type: 'primary', // Will be determined by MAIA's orchestrator
      engines: [], // Will be populated by multi-engine orchestra
      layer: 'consciousness' // Default layer for orchestration
    },
    maiaState: {
      awarenessLevel: 'everyday', // Will be detected by awareness adapter
      elementalResonance: 'balanced', // Will be determined by elemental analysis
      foreplayPhase: Math.min(conversationHistory.length + 1, 4),
      relationshipDepth: conversationContext.getSpine().trustLevel
    }
  };

  // 🔍 DEVELOPMENT MODE ANALYSIS (only in development with flag enabled)
  let claudeDevAnalysis: ClaudeDevAnalysis | null = null;
  if (process.env.NODE_ENV === 'development' && process.env.CLAUDE_DEV_ORCHESTRATION === 'true') {
    try {
      claudeDevAnalysis = await claudeDevOrchestration.performCompleteAnalysis(devModeContext);
      if (claudeDevAnalysis) {
        console.log('🔬 Claude Dev Analysis Active:');
        console.log(`   Orchestration: ${claudeDevAnalysis.orchestrationOptimization.currentPattern} (confidence: ${claudeDevAnalysis.orchestrationOptimization.confidenceScore})`);
        console.log(`   Voice: ${claudeDevAnalysis.promptEnhancement.voiceCalibration}`);
        console.log(`   Flow: Phase ${claudeDevAnalysis.conversationFlow.maiaPreForeplayPhase}, ${claudeDevAnalysis.conversationFlow.questionQuality} questions`);
      }
    } catch (error) {
      console.warn('Claude dev analysis failed, continuing normally:', error);
    }
  }

  // Track which layers succeed/fail for diagnostics + performance timing
  const layersSuccessful: string[] = [];
  const layersFailed: string[] = [];
  const layerTimings: { [key: string]: number } = {};
  const orchestrationStartTime = Date.now();

  // 🌀 MAIA-PAI THROUGHLINE REFLEX: Pre-response analysis
  const maiaPaiStartTime = Date.now();
  const throughline = conversationContext.calculateThroughline();
  const stakes = conversationContext.assessStakes();
  const contextPrompt = conversationContext.generateContextPrompt();
  performanceProfile.stages.maiaPaiKernel = Date.now() - maiaPaiStartTime;

  console.log(`🎯 THROUGHLINE REFLEX: "${throughline}"`);
  console.log(`🔥 STAKES ASSESSMENT: "${stakes}"`);

  // 🧠 MEMORY BUNDLE: Retrieve ranked context from multiple buckets
  // Server-side allowlist guard: client can request, but server decides
  const modeResolution = resolveMemoryMode(userId, (meta as any)?.memoryMode);
  const memoryMode = modeResolution.effective;

  console.log('🧠 [MemoryGate] modes', {
    userId,
    requestedMode: modeResolution.requested,
    memoryMode: modeResolution.effective,
    allowLongterm: modeResolution.allowLongterm,
  });

  logMemoryGateDenial('Orchestrator', userId, modeResolution);

  // 🔒 SANCTUARY MODE: Skip all memory recall (presence-only)
  // (isSanctuary is resolved above, at the facet-decision sanctuary gate.)
  // SANCTUARY (S1): per-turn posture, resolved once at this boundary and
  // passed to every content writer below (corpus callosum logs carry content).
  const turnPosture = TurnPosture.resolve(meta);
  // S5: content-free server record of the resolved posture for this request.
  // globalThis.crypto works in both Node and Edge bundles (node:crypto does not).
  recordConsentState({ requestId: globalThis.crypto.randomUUID(), posture: turnPosture, memberId: userId ?? null });

  let memoryBundle: MemoryBundle | null = null;
  let memoryContext = '';

  // 🔒 SANCTUARY: Skip memoryBundle build entirely (no cross-session recall)
  if (isSanctuary) {
    console.log('🛡️ [MemoryBundle] Skipped - Sanctuary mode (no cross-session recall)');
  } else if (memoryMode !== 'ephemeral') {
    try {
      const memoryBundleStartTime = Date.now();
      memoryBundle = await MemoryBundleService.build({
        userId,
        currentInput: message,
        sessionId,
        traceId,  // For memory usage audit trail
        scope: memoryMode === 'continuity' ? 'cross_session' : 'all',
        maxBullets: 5,
      });

      if (memoryBundle) {
        memoryContext = MemoryBundleService.formatForPrompt(memoryBundle);
        console.log(`📦 [MemoryBundle] Retrieved: ${memoryBundle.retrievalStats.totalCandidates} candidates → ${memoryBundle.memoryBullets.length} bullets`);
        console.log(`📦 [MemoryBundle] Relationship: ${memoryBundle.relationshipSnapshot.encounterCount} encounters, ${memoryBundle.relationshipSnapshot.breakthroughCount} breakthroughs`);
      }

      layerTimings['memory-bundle'] = Date.now() - memoryBundleStartTime;
      layersSuccessful.push('memory-bundle');
    } catch (error) {
      console.warn('[MemoryBundle] Retrieval failed (continuing without):', error);
      layersFailed.push('memory-bundle');
    }
  } else {
    console.log('📦 [MemoryBundle] Skipped - ephemeral mode');
  }

  // 🌐 MCP CONTEXT: Gather real-time context from external data sources
  let mcpEnrichment: OracleContextEnrichment | null = null;
  try {
    const mcpStartTime = Date.now();
    const mcpIntegration = getMCPConsciousnessIntegration();
    mcpEnrichment = await mcpIntegration.generateOracleEnrichment(userId, message);
    layerTimings['mcp-context'] = Date.now() - mcpStartTime;

    if (mcpEnrichment.contextBlock) {
      console.log(`🌐 [MCPContext] Enrichment gathered: ${mcpEnrichment.contextBlock.length} chars`);
      if (mcpEnrichment.biometricCorrelation) {
        console.log(`   Health: ${mcpEnrichment.biometricCorrelation.energyState} energy, ${mcpEnrichment.biometricCorrelation.sleepQuality} sleep`);
      }
      if (mcpEnrichment.timingGuidance) {
        console.log(`   Schedule: ${mcpEnrichment.timingGuidance.suggestedPace} pace suggested`);
      }
      if (mcpEnrichment.taskContext) {
        console.log(`   Tasks: ${mcpEnrichment.taskContext.workloadLevel} workload, ${mcpEnrichment.taskContext.highPriorityCount} urgent`);
      }
      layersSuccessful.push('mcp-context');
    } else {
      console.log('🌐 [MCPContext] No external sources available');
    }
  } catch (error) {
    console.warn('[MCPContext] Context gathering failed (continuing without):', error);
    layersFailed.push('mcp-context');
  }

  // 📚 KNOWLEDGE (D-3, one governed path): the same retrieval the canonical route uses.
  // authority → grant → attestation → applicability → chunk relevance, exact governed sources
  // only. Sanctuary refuses before any call, and no userId is passed, so no retrieval
  // analytics can carry the member's words.
  let governedHits: GovernedRetrievalHit[] = [];
  let teamMaterial: TurnMaterial | null = null;
  if (isSanctuary) {
    console.log('🛡️ [Knowledge] Skipped - Sanctuary mode');
  } else {
    const knowledgeStartTime = Date.now();
    const [governed, team] = await Promise.all([
      process.env.AIN_KNOWLEDGE_GATE_ENABLED === '1'
        ? retrieveGovernedKnowledge(message).catch(() => [] as GovernedRetrievalHit[])
        : Promise.resolve([] as GovernedRetrievalHit[]),
      // Team Library (B4/F-C, B6): asker scope and identity are re-verified from the session inside.
      teamLibraryMaterialForTurn({ message, userId, sanctuary: isSanctuary, sessionId, exchangeId }),
    ]);
    governedHits = governed;
    teamMaterial = team;
    layerTimings['ain-knowledge'] = Date.now() - knowledgeStartTime;
    if (governedHits.length > 0 || teamMaterial.citations.length > 0) layersSuccessful.push('ain-knowledge');
    // Counts and the refusal reason only; never the member's words or any passage.
    console.log(`📚 [Knowledge] governed=${governedHits.length} team=${teamMaterial.citations.length} (${teamMaterial.reason})`);
  }
  // A turn that used Team Library material forms no personal memory from its answer: the
  // writeback below is skipped, and the service's own memory step sees a non-longterm mode.
  const teamTurn = teamMaterial?.reason === 'retrieved';
  const turnMemoryMode: typeof memoryMode = teamTurn && memoryMode === 'longterm' ? 'continuity' : memoryMode;
  const governedKnowledgeAddendum = [
    formatGovernedKnowledgeAddendum(governedHits),
    teamMaterial?.block ?? null,
  ].filter((part): part is string => Boolean(part)).join('\n\n') || undefined;

  // 1️⃣ ALWAYS: Get base MAIA response first (core functionality) with conversation context
  let maiaResult;
  try {
    const maiaStartTime = Date.now();
    maiaResult = await getMaiaResponse({
      sessionId,
      input: message,
      // 🌀 CONVERGENCE-01 Cut 1A — the trusted orientation contract travels TOP-LEVEL, not
      // in `meta`. meta is client-spread at the HTTP boundary, so a governor read from
      // there would be forgeable. Null under sanctuary by the gate above. The existing
      // meta.facetDecision below is left in place for telemetry parity and is explicitly
      // NOT cognition authority — getMaiaResponse never reads it.
      orientationContract: facetDecision,
      meta: {
        ...meta,     // ✅ Include explorerId/userId from normalized meta
        ...context,
        userId,      // 🔑 Explicitly include userId for TurnsStore cross-session persistence
        traceId,     // 📊 For memory usage audit trail (consistent across orchestrator + service)
        memoryMode: turnMemoryMode,  // 🧠 Permission gate for memory operations (never longterm on a Team Library turn)
        // 🧠 MEMORY BUNDLE: Inject compressed context from multi-bucket retrieval
        memoryContext: memoryContext || undefined,
        memoryBundle: memoryBundle ? {
          bulletCount: memoryBundle.memoryBullets.length,
          memoryBullets: memoryBundle.memoryBullets,  // 📊 Full array for memory usage logging
          relationshipSnapshot: memoryBundle.relationshipSnapshot,  // 📊 For context tracking
          encounterCount: memoryBundle.relationshipSnapshot.encounterCount,
          breakthroughCount: memoryBundle.relationshipSnapshot.breakthroughCount,
        } : undefined,
        // 🌐 MCP CONTEXT: External data source enrichment
        mcpContext: mcpEnrichment?.contextBlock || undefined,
        mcpEnrichment: mcpEnrichment ? {
          biometricCorrelation: mcpEnrichment.biometricCorrelation,
          timingGuidance: mcpEnrichment.timingGuidance,
          taskContext: mcpEnrichment.taskContext,
          consciousnessMarkers: mcpEnrichment.consciousnessMarkers,
        } : undefined,
        // 📚 KNOWLEDGE (D-3): server-authored, set after the client spread so it always wins.
        // Only the governed addendum reaches the prompt.
        ainKnowledgeContext: undefined,
        ainKnowledge: undefined,
        governedKnowledgeAddendum,
        // MAIA-PAI conversational kernel context
        conversationContext: {
          depth: conversationContext.getSpine().conversationDepth,
          throughline,
          stakes,
          trustLevel: conversationContext.getSpine().trustLevel,
          messageCount: conversationContext.getSpine().messageCount,
          depthConfig: depthConfig,
          contextPrompt: contextPrompt
        },
        // 🌀 FACET DECISION LOOP: Spiralogic circulatory governor
        facetDecision: facetDecision ? {
          activeFacet: facetDecision.activeFacet,
          posture: facetDecision.posture,
          integrityFlags: facetDecision.integrityFlags,
          languageHints: facetDecision.languageHints,
          handoff: facetDecision.handoff,
          regulation: facetDecision.regulation,
        } : undefined,
      },
      // Route/profile tracing for corpus callosum filtering
      originRoute,
      processingProfileOverride,
    });
    const maiaCoreTime = Date.now() - maiaPaiStartTime;
    layerTimings['maia-core'] = maiaCoreTime;
    performanceProfile.stages.maiaCore = maiaCoreTime;
    layersSuccessful.push('maia-core');
  } catch (error) {
    console.error('CRITICAL: Core MAIA response failed:', error);
    // Fallback response if core MAIA fails
    maiaResult = {
      text: "I'm experiencing some difficulty processing right now, but I'm here with you. Could you try again?",
      consciousness: null,
      metadata: { error: true }
    };
    const maiaCoreTime = Date.now() - maiaPaiStartTime;
    layerTimings['maia-core'] = maiaCoreTime;
    performanceProfile.stages.maiaCore = maiaCoreTime;
    layersFailed.push('maia-core');
  }

  // 🧠 CORPUS CALLOSUM: Extract turnId for agent_runs logging
  const turnId = (maiaResult as any)?.metadata?.turnId as number | undefined;
  const turnIndex = (maiaResult as any)?.metadata?.turnIndex as number | undefined;
  const corpusCallosumRunIds: string[] = [];

  // 2️⃣ CONSCIOUSNESS LAYER 1: Gebser Structure Analysis (ADAPTIVE)
  let gebserStructure: any = null;
  if (complexityAnalysis.requiredLayers.includes('gebser-analysis')) {
    const gebserStartTime = Date.now();
    try {
      gebserStructure = await safeGebserAnalysis({
        message,
        userId,
        sessionId,
        conversationHistory
      });
      const gebserTime = Date.now() - gebserStartTime;
      layerTimings['gebser-analysis'] = gebserTime;
      performanceProfile.stages.gebserAnalysis = gebserTime;
      if (gebserStructure) {
        layersSuccessful.push('gebser-analysis');
      } else {
        layersFailed.push('gebser-analysis');
      }
    } catch (error) {
      console.warn('Gebser analysis layer failed:', error);
      const gebserTime = Date.now() - gebserStartTime;
      layerTimings['gebser-analysis'] = gebserTime;
      performanceProfile.stages.gebserAnalysis = gebserTime;
      layersFailed.push('gebser-analysis');
    }

    // 🧠 CORPUS CALLOSUM: Log gebser-analysis agent run
    if (turnId) {
      const runId = await logAgentRun({
        turnId,
        sessionId,
        userId,
        turnIndex,
        agentName: 'gebser-analysis',
        element: 'air',
        epistemicMode: 'structured',
        outputJson: gebserStructure ?? {},
        latencyMs: layerTimings['gebser-analysis'],
        status: gebserStructure ? 'ok' : 'error',
        confidence: gebserStructure?.confidence ?? null,
        originRoute: originRoute ?? '/api/between/chat',
        processingProfile: processingProfileOverride ?? 'BETWEEN',
      }, turnPosture);
      if (runId) corpusCallosumRunIds.push(runId);
    }
  } else {
    console.log('🚀 Skipping Gebser analysis - not needed for this complexity level');
  }

  // 3️⃣ CONSCIOUSNESS LAYER 2: Elemental Field Analysis (ADAPTIVE)
  let elementalField: any = null;
  if (complexityAnalysis.requiredLayers.includes('elemental-field')) {
    const elementalStartTime = Date.now();
    try {
      elementalField = await safeElementalFieldState({
        message,
        gebserAnalysis: gebserStructure,
        conversationHistory,
        elementalPhaseContext: context.elementalPhaseContext
      });
      const elementalTime = Date.now() - elementalStartTime;
      layerTimings['elemental-field'] = elementalTime;
      performanceProfile.stages.elementalField = elementalTime;
      if (elementalField) {
        layersSuccessful.push('elemental-field');
      } else {
        layersFailed.push('elemental-field');
      }
    } catch (error) {
      console.warn('Elemental field layer failed:', error);
      const elementalTime = Date.now() - elementalStartTime;
      layerTimings['elemental-field'] = elementalTime;
      performanceProfile.stages.elementalField = elementalTime;
      layersFailed.push('elemental-field');
    }

    // 🧠 CORPUS CALLOSUM: Log elemental-field agent run
    if (turnId) {
      const runId = await logAgentRun({
        turnId,
        sessionId,
        userId,
        turnIndex,
        agentName: 'elemental-field',
        element: elementalField?.dominantElement ?? null,
        epistemicMode: 'symbolic',
        outputJson: elementalField ?? {},
        latencyMs: layerTimings['elemental-field'],
        status: elementalField ? 'ok' : 'error',
        confidence: elementalField?.confidence ?? null,
        originRoute: originRoute ?? '/api/between/chat',
        processingProfile: processingProfileOverride ?? 'BETWEEN',
      }, turnPosture);
      if (runId) corpusCallosumRunIds.push(runId);
    }
  } else {
    console.log('🚀 Skipping elemental field analysis - not needed for this complexity level');
  }

  // 4️⃣ CONSCIOUSNESS LAYER 3: Elemental Field Summary (ADAPTIVE)
  let elementalFieldSummary: any = null;
  if (complexityAnalysis.requiredLayers.includes('elemental-field-summary')) {
    const summaryStartTime = Date.now();
    try {
      elementalFieldSummary = await safeElementalFieldSummary(userId);
      const summaryTime = Date.now() - summaryStartTime;
      layerTimings['elemental-field-summary'] = summaryTime;
      performanceProfile.stages.elementalSummary = summaryTime;
      if (elementalFieldSummary) {
        layersSuccessful.push('elemental-field-summary');
      } else {
        layersFailed.push('elemental-field-summary');
      }
    } catch (error) {
      console.warn('Elemental field summary layer failed:', error);
      const summaryTime = Date.now() - summaryStartTime;
      layerTimings['elemental-field-summary'] = summaryTime;
      performanceProfile.stages.elementalSummary = summaryTime;
      layersFailed.push('elemental-field-summary');
    }

    // 🧠 CORPUS CALLOSUM: Log elemental-field-summary agent run
    if (turnId) {
      const runId = await logAgentRun({
        turnId,
        sessionId,
        userId,
        turnIndex,
        agentName: 'elemental-field-summary',
        element: 'aether',
        epistemicMode: 'meta',
        outputJson: elementalFieldSummary ?? {},
        latencyMs: layerTimings['elemental-field-summary'],
        status: elementalFieldSummary ? 'ok' : 'error',
        originRoute: originRoute ?? '/api/between/chat',
        processingProfile: processingProfileOverride ?? 'BETWEEN',
      }, turnPosture);
      if (runId) corpusCallosumRunIds.push(runId);
    }
  } else {
    console.log('🚀 Skipping elemental field summary - not needed for this complexity level');
  }

  // 5️⃣ CONSCIOUSNESS LAYER 4: Conversational Elemental Intelligence (ADAPTIVE)
  let conversationalElemental: any = null;
  if (complexityAnalysis.requiredLayers.includes('conversational-elemental')) {
    const conversationalStartTime = Date.now();
    try {
      const cei = getConversationalElementalIntelligence();
      const elementalContext = await cei.getConversationalElementalContext(
        userId,
        sessionId,
        message,
        conversationHistory
      );
      const conversationalTime = Date.now() - conversationalStartTime;
      layerTimings['conversational-elemental'] = conversationalTime;
      performanceProfile.stages.conversationalElemental = conversationalTime;
      if (elementalContext) {
        conversationalElemental = elementalContext;
        layersSuccessful.push('conversational-elemental');
      } else {
        layersFailed.push('conversational-elemental');
      }
    } catch (error) {
      console.warn('Conversational elemental intelligence layer failed:', error);
      const conversationalTime = Date.now() - conversationalStartTime;
      layerTimings['conversational-elemental'] = conversationalTime;
      performanceProfile.stages.conversationalElemental = conversationalTime;
      layersFailed.push('conversational-elemental');
    }

    // 🧠 CORPUS CALLOSUM: Log conversational-elemental agent run
    if (turnId) {
      const runId = await logAgentRun({
        turnId,
        sessionId,
        userId,
        turnIndex,
        agentName: 'conversational-elemental',
        element: conversationalElemental?.context?.dominantElement ?? null,
        epistemicMode: 'relational',
        outputJson: conversationalElemental ?? {},
        latencyMs: layerTimings['conversational-elemental'],
        status: conversationalElemental ? 'ok' : 'error',
        originRoute: originRoute ?? '/api/between/chat',
        processingProfile: processingProfileOverride ?? 'BETWEEN',
      }, turnPosture);
      if (runId) corpusCallosumRunIds.push(runId);
    }
  } else {
    console.log('🚀 Skipping conversational elemental intelligence - not needed for this complexity level');
  }

  // 6️⃣ COMPILE CONSCIOUSNESS ANALYSIS
  const totalLayers = 5; // maia-core, gebser, elemental-field, elemental-field-summary, conversational-elemental
  const consciousnessAnalysis: ConsciousnessAnalysis = {
    gebserStructure,
    elementalField,
    elementalFieldSummary,
    conversationalElemental,
    analysisMetadata: {
      layersSuccessful,
      layersFailed,
      totalLayers,
      successRate: layersSuccessful.length / totalLayers
    }
  };

  // 🧠 CORPUS CALLOSUM: Log integration pass if multiple agents ran
  if (turnId && corpusCallosumRunIds.length >= 2) {
    await logIntegrationPass({
      turnId,
      sessionId,
      userId,
      bridgeAgent: 'maiaOrchestrator',
      agentRunIds: corpusCallosumRunIds,
      inputs: corpusCallosumRunIds.map((id, i) => ({
        agentName: layersSuccessful[i] ?? `layer-${i}`,
        summary: `Agent run ${id}`,
      })),
      integrationMethod: 'narrative_synthesis',
      finalText: maiaResult.text,
      coherenceScore: Math.min(1, consciousnessAnalysis.analysisMetadata.successRate),
      depthScore: conversationContext.getSpine().trustLevel,
      elementalMode: (elementalField?.dominantElement as 'fire' | 'water' | 'earth' | 'air' | 'aether') ?? undefined,
      meta: {
        consciousnessAnalysis,
        layersSuccessful,
        layersFailed,
      },
      originRoute: originRoute ?? '/api/between/chat',
      processingProfile: processingProfileOverride ?? 'BETWEEN',
    }, turnPosture);
    console.log(`🧠 [CorpusCallosum] Integration pass logged | agents=${corpusCallosumRunIds.length} | turnId=${turnId}`);
  }

  // 🌀 MAIA-PAI CONVERSATIONAL KERNEL: Track this interaction
  const significance = layersFailed.length === 0 ? 'connection' :
                      throughline.includes('purpose') || throughline.includes('meaning') ? 'insight' :
                      stakes.includes('High stakes') ? 'breakthrough' : 'routine';

  conversationContext.addMoment(message, maiaResult.text, significance);
  console.log(`💫 Conversation moment tracked: ${significance} | Spine updated`);

  // 🧠 MEMORY WRITEBACK: Promote to long-term memory if conditions met
  // 🛡️ SANCTUARY: Absolute boundary - nothing can be saved, extracted, or converted to memory
  let writebackResult: { wrote: boolean; memoryId?: string; reason?: string } = { wrote: false, reason: 'skipped' };
  if (isSanctuary) {
    console.log('🛡️ [MemoryWriteback] Skipped - Sanctuary mode (absolute boundary)');
    writebackResult = { wrote: false, reason: 'sanctuary' };
  } else if (teamTurn) {
    // Team Library material is the team's, not the asker's own: an answer quoting it is
    // never promoted into personal memory. The turn's link to its sources is in the ledger.
    console.log('📝 [MemoryWriteback] Skipped - turn used Team Library material');
    writebackResult = { wrote: false, reason: 'team_material' };
  } else if (memoryMode === 'longterm') {
    try {
      const writebackStartTime = Date.now();
      // Extract elemental info (cast to any to avoid strict type issues with null assignments)
      const elementField = elementalField as any;
      const convElemental = conversationalElemental as any;

      writebackResult = await MemoryWritebackService.writeBack({
        userId,
        sessionId,
        exchangeId,
        userMessage: message,
        assistantResponse: maiaResult.text,
        facetCode: elementField?.dominantElement || convElemental?.context?.dominantElement,
        element: elementField?.dominantElement,
        memoryMode,
        route: (maiaResult as any).metadata?.route || 'unknown',
        timestamp: new Date(),
      });

      layerTimings['memory-writeback'] = Date.now() - writebackStartTime;

      if (writebackResult.wrote) {
        console.log(`✅ [MemoryWriteback] Promoted to long-term memory: ${writebackResult.memoryId}`);
        layersSuccessful.push('memory-writeback');
      } else {
        console.log(`📝 [MemoryWriteback] Skipped: ${writebackResult.reason}`);
      }
    } catch (error) {
      console.warn('[MemoryWriteback] Failed (continuing without):', error);
      layersFailed.push('memory-writeback');
    }
  } else {
    console.log(`📝 [MemoryWriteback] Skipped - ${memoryMode} mode`);
  }

  // 7️⃣ COMPILE FINAL RESPONSE
  const compilationStartTime = Date.now();
  performanceProfile.totalDuration = Date.now() - orchestrationStartTime;

  const response: MaiaConsciousnessResponse = {
    message: maiaResult.text,
    ...(teamTurn && teamMaterial
      ? { teamLibrary: { sourceIds: [...new Set(teamMaterial.citations.map((c) => c.source_id))] } }
      : {}),
    consciousness: consciousnessAnalysis,
    route: {
      endpoint: '/api/consciousness/orchestrator',
      type: 'MAIA Consciousness Turn',
      operational: layersSuccessful.includes('maia-core'),
      mode: 'fail-soft-orchestration',
      safeMode: process.env.MAIA_SAFE_MODE === 'true'
    },
    session: {
      id: sessionId
    },
    metadata: {
      ...maiaResult.metadata,
      // 🌀 State vector reading from this turn (if detected as check-in)
      stateVector: maiaResult.stateVector || null,
      // 🌿 Practice recommendation from state vector routing
      practiceRecommendation: maiaResult.practiceRecommendation || null,
      // 🔮 Sovereignty auditing: which provider served this response
      provider: maiaResult.provider,
      consciousnessLayers: {
        successful: layersSuccessful,
        failed: layersFailed,
        successRate: `${Math.round((layersSuccessful.length / totalLayers) * 100)}%`
      },
      // MAIA-PAI conversational kernel metadata
      maiaPaiKernel: {
        conversationDepth: conversationContext.getSpine().conversationDepth,
        trustLevel: conversationContext.getSpine().trustLevel,
        messageCount: conversationContext.getSpine().messageCount,
        throughline,
        stakes,
        significance,
        maxTokens: depthConfig.maxTokens,
        responseStyle: depthConfig.responseStyle
      },
      // Claude development mode analysis (only in development)
      claudeDevAnalysis: process.env.NODE_ENV === 'development' ? claudeDevAnalysis : null,
      // 🌀 FACET DECISION LOOP: Spiralogic circulatory governor
      facetDecision: facetDecision ? {
        activeFacet: facetDecision.activeFacet,
        posture: facetDecision.posture,
        integrityFlags: facetDecision.integrityFlags,
        languageHints: facetDecision.languageHints,
        handoffReady: !!facetDecision.handoff,
        regulationNeeded: !!facetDecision.regulation,
      } : null,
      // 🔒 SECURITY: Signal to UI when input contained sensitive data (not stored)
      sensitiveInput: containsSensitiveData(message),
      // 🧠 MEMORY PIPELINE DATA (full details in dev, minimal in prod)
      memoryPipeline: (() => {
        const bundleChars = memoryContext.length;
        const recallQuality = memoryBundle
          ? computeRecallQuality(
              {
                turnsRetrieved: memoryBundle.retrievalStats.turnsRetrieved,
                turnsCrossSession: memoryBundle.retrievalStats.turnsCrossSession,
                semanticHits: memoryBundle.retrievalStats.semanticHits,
                breakthroughsFound: memoryBundle.retrievalStats.breakthroughsFound,
              },
              bundleChars
            )
          : 0;

        const bloatRisk = memoryBundle
          ? computeBloatRisk(
              {
                turnsRetrieved: memoryBundle.retrievalStats.turnsRetrieved,
                turnsCrossSession: memoryBundle.retrievalStats.turnsCrossSession,
                semanticHits: memoryBundle.retrievalStats.semanticHits,
              },
              bundleChars
            )
          : 0;

        if (process.env.NODE_ENV === 'development' || meta.debugMemory) {
          return {
            mode: memoryMode,
            retrieval: memoryBundle ? {
              turnsRetrieved: memoryBundle.retrievalStats.turnsRetrieved,
              turnsSameSession: memoryBundle.retrievalStats.turnsSameSession,
              turnsCrossSession: memoryBundle.retrievalStats.turnsCrossSession,
              semanticHits: memoryBundle.retrievalStats.semanticHits,
              breakthroughsFound: memoryBundle.retrievalStats.breakthroughsFound,
              bulletsInjected: memoryBundle.memoryBullets.length,
            } : null,
            bundleChars,
            recallQuality,
            bloatRisk,
            writeback: writebackResult,
            relationshipSnapshot: memoryBundle?.relationshipSnapshot || null,
          };
        }
        return {
          mode: memoryMode,
          wrote: writebackResult?.wrote || false,
          bundleChars,
          recallQuality,
          bloatRisk,
        };
      })(),
      // 🎯 PERFORMANCE PROFILING DATA
      performanceProfile: {
        totalDuration: performanceProfile.totalDuration,
        stages: performanceProfile.stages,
        complexityLevel: complexityAnalysis.level,
        layersExecuted: complexityAnalysis.requiredLayers,
        bottlenecks: Object.entries(performanceProfile.stages)
          .filter(([_, time]) => time > 0)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([stage, time]) => ({ stage, timeMs: time }))
      },
      failSoftMode: true,
      timestamp: new Date().toISOString()
    }
  };

  performanceProfile.stages.compilation = Date.now() - compilationStartTime;

  // 8️⃣ LOG CONSCIOUSNESS DIAGNOSTICS
  if (layersFailed.length > 0) {
    console.warn(`🧠 Consciousness layers failed: ${layersFailed.join(', ')}`);
  }
  if (layersSuccessful.length > 0) {
    console.log(`🌟 Consciousness layers successful: ${layersSuccessful.join(', ')}`);
  }
  console.log(`🎯 Consciousness success rate: ${Math.round((layersSuccessful.length / totalLayers) * 100)}%`);

  // 🎯 PERFORMANCE DIAGNOSTICS
  console.log(`⏱️ Total orchestration time: ${performanceProfile.totalDuration}ms`);
  console.log(`📊 Stage breakdown:`);
  Object.entries(performanceProfile.stages).forEach(([stage, time]) => {
    if (time > 0) {
      const percentage = ((time / performanceProfile.totalDuration) * 100).toFixed(1);
      console.log(`   ${stage}: ${time}ms (${percentage}%)`);
    }
  });

  // 🚨 BOTTLENECK WARNINGS
  const bottlenecks = Object.entries(performanceProfile.stages)
    .filter(([_, time]) => time > 0)
    .sort((a, b) => b[1] - a[1]);

  if (bottlenecks.length > 0) {
    const slowest = bottlenecks[0];
    if (slowest[1] > 3000) { // Warn if any stage takes over 3 seconds
      console.warn(`🚨 PERFORMANCE WARNING: ${slowest[0]} took ${slowest[1]}ms (${((slowest[1] / performanceProfile.totalDuration) * 100).toFixed(1)}% of total time)`);
    }
  }

  if (performanceProfile.totalDuration > 8000) { // Warn if approaching timeout
    console.warn(`🚨 TIMEOUT RISK: Total orchestration (${performanceProfile.totalDuration}ms) approaching 12-second timeout threshold`);
  }

  return response;
}

/**
 * Simplified interface for basic MAIA responses without full consciousness analysis
 * Useful for simple interactions that don't need the full consciousness pipeline
 */
export async function generateSimpleMaiaResponse(
  message: string,
  sessionId: string,
  context: any = {}
): Promise<{ message: string; metadata: any }> {
  try {
    // Extract normalized meta if provided, otherwise use context directly
    const { meta: normalizedMeta, ...restContext } = context;
    const mergedMeta = normalizedMeta
      ? { ...normalizedMeta, ...restContext }
      : context;

    const maiaResult = await getMaiaResponse({
      sessionId,
      input: message,
      meta: mergedMeta,
    });

    return {
      message: maiaResult.text,
      metadata: {
        mode: 'simple-response',
        timestamp: new Date().toISOString(),
        processingTimeMs: maiaResult.processingTimeMs,
        provider: maiaResult.provider,
      }
    };
  } catch (error) {
    console.error('Simple MAIA response failed:', error);
    return {
      message: "I'm here, though I'm having some difficulty right now. What's on your mind?",
      metadata: {
        error: true,
        mode: 'fallback-response',
        timestamp: new Date().toISOString()
      }
    };
  }
}

/**
 * Get consciousness analysis without generating response
 * Useful for consciousness diagnostics and analysis
 */
export async function analyzeConsciousnessOnly(input: MaiaConsciousnessInput): Promise<ConsciousnessAnalysis> {
  const { message, userId, sessionId, conversationHistory = [], context = {} } = input;

  const layersSuccessful: string[] = [];
  const layersFailed: string[] = [];

  // Gebser analysis
  let gebserStructure: any = null;
  try {
    gebserStructure = await safeGebserAnalysis({
      message,
      userId,
      sessionId,
      conversationHistory
    });
    gebserStructure ? layersSuccessful.push('gebser') : layersFailed.push('gebser');
  } catch {
    layersFailed.push('gebser');
  }

  // Elemental field analysis
  let elementalField: any = null;
  try {
    elementalField = await safeElementalFieldState({
      message,
      gebserAnalysis: gebserStructure,
      conversationHistory
    });
    elementalField ? layersSuccessful.push('elemental-field') : layersFailed.push('elemental-field');
  } catch {
    layersFailed.push('elemental-field');
  }

  // Elemental field summary
  let elementalFieldSummary: any = null;
  try {
    elementalFieldSummary = await safeElementalFieldSummary(userId);
    elementalFieldSummary ? layersSuccessful.push('elemental-field-summary') : layersFailed.push('elemental-field-summary');
  } catch {
    layersFailed.push('elemental-field-summary');
  }

  // Conversational elemental intelligence
  let conversationalElemental: any = null;
  try {
    const cei = getConversationalElementalIntelligence();
    const elementalContext = await cei.getConversationalElementalContext(
      userId,
      sessionId,
      message,
      conversationHistory
    );
    if (elementalContext) {
      conversationalElemental = elementalContext;
      layersSuccessful.push('conversational-elemental');
    } else {
      layersFailed.push('conversational-elemental');
    }
  } catch {
    layersFailed.push('conversational-elemental');
  }

  const totalLayers = 4; // gebser, elemental-field, elemental-field-summary, conversational-elemental

  return {
    gebserStructure,
    elementalField,
    elementalFieldSummary,
    conversationalElemental,
    analysisMetadata: {
      layersSuccessful,
      layersFailed,
      totalLayers,
      successRate: layersSuccessful.length / totalLayers
    }
  };
}

/**
 * Health check for consciousness orchestrator
 * Returns status of all consciousness layers
 */
export async function consciousnessHealthCheck(): Promise<{
  status: 'healthy' | 'degraded' | 'critical';
  layers: { [key: string]: 'ok' | 'error' | 'unknown' };
  successRate: number;
}> {
  const testMessage = "Test message for health check";
  const testUserId = "health-check-user";
  const testSessionId = `health-check-${Date.now()}`;

  const layers: { [key: string]: 'ok' | 'error' | 'unknown' } = {
    'maia-core': 'unknown',
    'gebser': 'unknown',
    'elemental-field': 'unknown',
    'elemental-field-summary': 'unknown',
    'conversational-elemental': 'unknown'
  };

  // Test core MAIA
  try {
    await getMaiaResponse({
      sessionId: testSessionId,
      input: testMessage,
      meta: {},
    });
    layers['maia-core'] = 'ok';
  } catch {
    layers['maia-core'] = 'error';
  }

  // Test Gebser
  try {
    const result = await safeGebserAnalysis(testMessage);
    layers['gebser'] = result !== null ? 'ok' : 'error';
  } catch {
    layers['gebser'] = 'error';
  }

  // Test elemental field
  try {
    const result = await safeElementalFieldState({
      message: testMessage,
      gebserAnalysis: null
    });
    layers['elemental-field'] = result !== null ? 'ok' : 'error';
  } catch {
    layers['elemental-field'] = 'error';
  }

  // Test elemental field summary
  try {
    const result = await safeElementalFieldSummary(testUserId);
    layers['elemental-field-summary'] = result !== null ? 'ok' : 'error';
  } catch {
    layers['elemental-field-summary'] = 'error';
  }

  // Test conversational elemental
  try {
    const cei = getConversationalElementalIntelligence();
    const result = await cei.getConversationalElementalContext(
      testUserId,
      testSessionId,
      testMessage,
      []
    );
    layers['conversational-elemental'] = result ? 'ok' : 'error';
  } catch {
    layers['conversational-elemental'] = 'error';
  }

  const okCount = Object.values(layers).filter(status => status === 'ok').length;
  const totalCount = Object.keys(layers).length;
  const successRate = okCount / totalCount;

  let status: 'healthy' | 'degraded' | 'critical';
  if (successRate >= 0.8) {
    status = 'healthy';
  } else if (successRate >= 0.5) {
    status = 'degraded';
  } else {
    status = 'critical';
  }

  return {
    status,
    layers,
    successRate
  };
}