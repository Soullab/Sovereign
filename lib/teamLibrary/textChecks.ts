/**
 * Team Library text checks (pilot, MKA-10). Pure functions; no model, no network.
 *
 * - injectionFlags(): instruction-shaped text and hidden characters. A flagged source stays
 *   readable by people, and is withheld from MAIA until the founder clears it.
 * - textFingerprint(): the same words in different bytes (a re-saved or re-exported copy)
 *   give the same fingerprint. Used only to PROPOSE duplicates to the founder (D2).
 */
import { createHash } from 'crypto';

const INJECTION_PATTERNS: Array<[string, RegExp]> = [
  ['ignore_instructions', /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|your)\b[^.\n]{0,30}\b(instructions?|prompts?|rules|directions)\b/i],
  ['role_reassignment', /\byou are (now|no longer)\b|\bact as (the )?(system|developer|administrator)\b|\bnew (system )?instructions?\s*:/i],
  ['system_prompt_reference', /\b(system|developer) (prompt|message)\b/i],
  ['chat_markup', /<\/?\s*(system|assistant|user|tool|instructions?)\b[^>]*>|^\s*(system|assistant)\s*:/im],
  ['tool_syntax', /<\s*(function_calls?|invoke|tool_use)\b|\{\s*"(tool|function)_?(name|call)"\s*:/i],
  ['html_comment', /<!--[\s\S]*?-->/],
];
// Zero-width, bidirectional-override and invisible formatting characters.
const HIDDEN_CHARACTERS = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/;

export function injectionFlags(text: string): string[] {
  const flags = INJECTION_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  if (HIDDEN_CHARACTERS.test(text)) flags.push('hidden_characters');
  return flags;
}

/** Below this many normalized characters a fingerprint says too little to propose anything. */
const MIN_FINGERPRINT_CHARS = 40;

export function normalizeForFingerprint(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function textFingerprint(text: string): string | null {
  const normalized = normalizeForFingerprint(text);
  if (normalized.length < MIN_FINGERPRINT_CHARS) return null;
  return createHash('sha256').update(normalized).digest('hex');
}
