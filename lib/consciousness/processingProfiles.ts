// backend: lib/consciousness/processingProfiles.ts
/**
 * CONDITIONAL CONSCIOUSNESS PROCESSING PROFILES
 *
 * Implements FAST/CORE/DEEP processing modes to make "full consciousness"
 * conditional based on conversation content rather than running the
 * full cathedral every turn.
 *
 * Phase 2 Integration: Now developmentally aware via Cognitive Profile Service
 */

import { getCognitiveProfile, type CognitiveProfile } from './cognitiveProfileService';
import { ConsciousnessLevel } from './ConsciousnessLevelDetector';

export type ProcessingProfile = 'FAST' | 'CORE' | 'DEEP';

/**
 * Canonical mapping from processing profiles to consciousness levels
 * for LLM model selection (Sonnet 4.5 vs Opus 4.5)
 */
export function profileToConsciousnessLevel(profile: ProcessingProfile): ConsciousnessLevel {
  if (profile === 'FAST') return 1;
  if (profile === 'DEEP') return 5;
  return 3; // CORE default
}

export interface ProcessingProfileResult {
  profile: ProcessingProfile;
  reasoning: string;
  estimatedTime: number; // ms
  meta?: {
    cognitiveProfile?: CognitiveProfile | null;
  };
}

export interface ConversationRouter {
  chooseProcessingProfile(input: {
    message: string;
    turnCount: number;
    lastDepth?: ProcessingProfile;
    conversationHistory?: any[];
    userId?: string;
    sessionId?: string;
  }): Promise<ProcessingProfileResult>;
}

export class MaiaConversationRouter implements ConversationRouter {

  async chooseProcessingProfile(input: {
    message: string;
    turnCount: number;
    lastDepth?: ProcessingProfile;
    conversationHistory?: any[];
    userId?: string;
    sessionId?: string;
  }): Promise<ProcessingProfileResult> {

    const { message, lastDepth, userId, sessionId } = input;
    // Curly apostrophes (phone keyboards) are folded to straight so matching sees one form.
    const text = message.trim().toLowerCase().replace(/[\u2018\u2019\u02bc\u2032]/g, "'");
    const textLength = message.trim().length;

    // ============================================================================
    // PHASE 2: COGNITIVE PROFILE AWARENESS
    // ============================================================================
    let cognitiveProfile: CognitiveProfile | null = null;

    try {
      // Try userId first, fallback to sessionId
      if (userId) {
        cognitiveProfile = await getCognitiveProfile(userId);
      } else if (sessionId) {
        cognitiveProfile = await getCognitiveProfile(sessionId);
      }

      if (cognitiveProfile) {
        console.log(
          `🧠 [Router] Cognitive awareness: avg=${cognitiveProfile.rollingAverage.toFixed(2)}, ` +
          `stability=${cognitiveProfile.stability}, ` +
          `spiritual_bypassing=${(cognitiveProfile.bypassingFrequency.spiritual * 100).toFixed(0)}%, ` +
          `intellectual_bypassing=${(cognitiveProfile.bypassingFrequency.intellectual * 100).toFixed(0)}%`
        );
      }
    } catch (err) {
      console.warn('⚠️  [Router] Failed to load cognitive profile (non-blocking):', err);
    }

    // ============================================================================
    // CONTENT-BASED ROUTING (Initial profile determination)
    // ============================================================================
    let profile: ProcessingProfile;
    let reasoning: string;
    let estimatedTime: number;

    // -----------------------------
    // 0) Emergency: empty / noise → FAST
    // -----------------------------
    if (!text || textLength === 0) {
      profile = 'FAST';
      reasoning = 'Empty message - using fast path';
      estimatedTime = 1500;
    }

    // -----------------------------------
    // 1) ULTRA-RESTRICTIVE DEEP invitations only
    // -----------------------------------
    else {
      const explicitDeepPhrases = [
        'take me deeper',
        'go deep with me',
        'go as deep as you can',
        'i want to go deep',
        'shadow work',
        'guide me into the shadow',
        'help me with my trauma',
        'take me into the roots',
        'ritualize this',
        'let\'s do a ritual',
        'initiation work',
      ];

      // A refusal is not an invitation: "I don't want to do shadow work" declines DEEP,
      // and "what is shadow work?" asks about it.
      const refusesDeep =
        /\b(?:don'?t|do not|doesn'?t|does not|won'?t|will not|can'?t|cannot|not going to|not ready|not up for|not doing|not comfortable|not keen|not interested(?: in)?|not today|not now|not looking to|no thanks|no|never(?! mind)|rather not|not want(?:ing)? to|avoid|let'?s not|let us not|skip|stop|no more)\b(?:(?!\b(?:but|however|though|yet)\b)[^.!?\n])*$/;
      // "stop avoiding shadow work" turns toward it, so it is removed before the refusal test.
      const turningToward =
        /\b(?:stop|no more|done|not going to|don'?t want to|do not want to|can'?t keep) (?:avoiding|putting off|running from|dodging)\b|\bwhy (?:don'?t|not) (?:you|we)\b/g;
      // A comma starts a fresh clause only when what follows is itself a request.
      const freshRequest =
        /^\s*(?:(?:please|so|now|just|and|instead)\s+)*(?:(?:help me|take me|let'?s|can you|could you|i want|i need|i'?m ready)\b.*)?$/;
      const asksAbout =
        /\b(?:what(?:'s| is| are| does)(?: it mean)?(?: to)?|define|explain|tell me about|how does|what do you mean by|^\s*is) (?:(?:a|the) )?$/;
      const declinesAfter =
        /^(?:[^.!?,;\n]{0,30}\b(?:is not|isn'?t) (?:for me|what i)|[\s,?!.—-]*(?:no thanks|no thank you|not for me|not today|not now)\b)/;
      const invitesDeep = (phrase: string): boolean => {
        let from = 0;
        for (;;) {
          const at = text.indexOf(phrase, from);
          if (at === -1) return false;
          from = at + phrase.length;
          // Only the words of the same sentence can refuse or ask about the phrase.
          const sentence = text.slice(0, at).split(/[.!?;\n]/).pop()!;
          const lastClause = sentence.slice(sentence.lastIndexOf(',') + 1);
          const before = (freshRequest.test(lastClause) ? lastClause : sentence).replace(turningToward, '');
          if (!refusesDeep.test(before) && !asksAbout.test(before) && !declinesAfter.test(text.slice(from))) {
            return true;
          }
        }
      };
      const wantsDeep = explicitDeepPhrases.some(invitesDeep);

      // A long message in process language is a core-wound disclosure: it is held on CORE at
      // any point in a conversation. DEEP follows an explicit invitation (D7: no message counts).
      const processLanguageHints = [
        'pattern that keeps repeating',
        'i always end up',
        'no matter what i do',
        'core wound',
        'deepest fear',
        'i don\'t want to keep living this way',
      ];

      const looksLikeCoreWound =
        textLength > 700 && processLanguageHints.some((hint) => text.includes(hint));

      if (wantsDeep) {
        profile = 'DEEP';
        reasoning = 'Explicit deep work invitation';
        estimatedTime = 15000;
      }

      else if (looksLikeCoreWound) {
        profile = 'CORE';
        reasoning = 'Core wound disclosure - held with grounded presence';
        estimatedTime = 4000;
      }

      // Deep work named but declined or asked about is still real content, never the fast path.
      else if (explicitDeepPhrases.some((phrase) => text.includes(phrase))) {
        profile = 'CORE';
        reasoning = 'Deep work mentioned without an invitation';
        estimatedTime = 4000;
      }

      // --------------------------
      // 2) FAST: truly light stuff
      // --------------------------
      else {
        const isShort = textLength < 60;
        const hasNoSentenceEnd = !/[?.!]/.test(text);

        // Quick greetings / check-ins stay FAST
        const greetingPatterns = ['hi', 'hey', 'hello', 'yo', 'good morning', 'good evening'];

        const isGreeting =
          greetingPatterns.some((g) => text === g || text.startsWith(g + ' ')) ||
          text.includes('how are you') ||
          text.includes('checking in') ||
          text.includes('just saying hi');

        if (isGreeting && isShort) {
          profile = 'FAST';
          reasoning = 'Simple greeting - using fast path';
          estimatedTime = 1500;
        }

        // Very short + light → FAST
        else if (isShort && hasNoSentenceEnd) {
          profile = 'FAST';
          reasoning = 'Short message without complexity - using fast path';
          estimatedTime = 1500;
        }

        // ----------------------------------
        // 3) CORE: default for real content
        // ----------------------------------
        else {
          const corePatterns = [
            'meaning',
            'purpose',
            'anxiety',
            'panic',
            'depression',
            'relationship',
            'family',
            'partner',
            'marriage',
            'work',
            'job',
            'career',
            'direction',
            'stuck',
            'burned out',
            'burnt out',
            'overwhelmed',
            'healing',
            'transformation',
            'confused',
            'don\'t know what to do',
          ];

          if (corePatterns.some((pattern) => text.includes(pattern)) || textLength > 150) {
            profile = 'CORE';
            reasoning = 'Real life topics requiring MAIA\'s grounded presence';
            estimatedTime = 4000;
          }

          // -------------------
          // 4) Safe default → CORE
          // -------------------
          else {
            profile = 'CORE';
            reasoning = 'Default to CORE processing for meaningful content';
            estimatedTime = 4000;
          }
        }
      }
    }

    // ============================================================================
    // COGNITIVE ROUTING ADJUSTMENTS
    // Apply developmental awareness to bias the initial content-based decision
    // ============================================================================

    if (cognitiveProfile) {
      const avg = cognitiveProfile.rollingAverage;
      const stability = cognitiveProfile.stability;
      const spiritualBypass = cognitiveProfile.bypassingFrequency.spiritual;
      const intellectualBypass = cognitiveProfile.bypassingFrequency.intellectual;

      // DOWN-REGULATE: Low cognitive altitude → prefer CORE (structured guidance)
      if (avg < 2.5 && profile === 'DEEP') {
        profile = 'CORE';
        reasoning = `Low cognitive level (${avg.toFixed(2)}) - providing structured guidance instead of deep work`;
        console.log(`🧠 [Router] DOWN-REGULATED DEEP→CORE (low cognitive altitude)`);
      }

      // DOWN-REGULATE: High bypassing → cap at CORE (grounding first)
      if ((spiritualBypass > 0.4 || intellectualBypass > 0.4) && profile === 'DEEP') {
        profile = 'CORE';
        const bypassType = spiritualBypass > 0.4 ? 'spiritual' : 'intellectual';
        reasoning = `High ${bypassType} bypassing (${Math.max(spiritualBypass, intellectualBypass) * 100}%) - grounding before deep work`;
        console.log(`🧠 [Router] DOWN-REGULATED DEEP→CORE (high ${bypassType} bypassing)`);
      }

      // UP-REGULATE: High stable users → upgrade FAST to CORE
      if (avg >= 4.0 && stability === 'ascending' && profile === 'FAST') {
        profile = 'CORE';
        estimatedTime = 4000;
        reasoning = `High cognitive level (${avg.toFixed(2)}) + ascending trajectory - providing depth`;
        console.log(`🧠 [Router] UP-REGULATED FAST→CORE (high cognitive altitude + ascending)`);
      }

      // D7: a score built from past turns no longer raises a message to DEEP. DEEP follows an
      // explicit invitation in the message itself.
    }

    return {
      profile,
      reasoning,
      estimatedTime,
      meta: { cognitiveProfile }
    };
  }

}

// Singleton instance
export const maiaConversationRouter = new MaiaConversationRouter();