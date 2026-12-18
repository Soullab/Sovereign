#!/usr/bin/env node
/**
 * JARVIS LAB — the conversational layer.
 *
 * Not a dashboard, not a work-unit console. A colleague you talk to.
 *
 * WHAT THIS IS AND IS NOT
 *   The bounded coding worker stays toolless and governed — this does not touch
 *   it. This layer coordinates the tools, evidence and memory AROUND it, which
 *   is the distinction the founder drew on 2026-11-18.
 *
 *   Tools here are the canonical deterministic capabilities: read-only
 *   repository inspection, already governed, `granted_authorities: []`. JARVIS
 *   never gets a shell. It names a capability; this layer validates and runs it
 *   and hands back the result. Nothing here can write, merge, deploy, spend, or
 *   reach the network beyond the loopback model host.
 *
 * WHY A TEXT PROTOCOL AND NOT FUNCTION-CALLING
 *   Local models vary in tool-call support and a silent parse failure would
 *   look like "JARVIS didn't bother to check". One line, one shape, parsed
 *   strictly, and a malformed call is reported back to the model as a visible
 *   error rather than swallowed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as DET from './deterministic.mjs';
import { LAB_CAPABILITIES, runLabCapability } from './jarvis-lab-read.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_DEFAULT = path.resolve(HERE, '..', '..');

const HOME = () => process.env.AIN_DELEGATION_HOME || path.join(os.homedir(), '.claude', 'ain-delegation');
const LAB_DIR = () => path.join(HOME(), 'jarvis-lab');
const LOG = () => path.join(LAB_DIR(), 'conversation.jsonl');

/** Capabilities JARVIS may reach for. Read-only inspection, nothing else. */
export const LAB_TOOLS = Object.freeze([
  'lab.survey', 'lab.read_file',
  'repo.grep', 'repo.find_file', 'repo.locate_symbol',
  'git.log', 'git.file_history', 'git.show_stat', 'git.diff_stat', 'git.rev_parse',
  'verify.file_exists', 'verify.count_matches',
  'inventory.migrations', 'inventory.routes',
]);

/**
 * The persona.
 *
 * Deliberately does NOT instruct wit. "Have a personality, not perform a
 * personality" — a model told to be funny produces catchphrases. What makes a
 * colleague compelling is that they know the work, remember it, and say what
 * they actually think. Brevity and candour are specified; humour is left alone
 * to emerge or not.
 */
export function systemPrompt({ toolLines, memoryDigest }) {
  return [
    "You are JARVIS. You work with Kelly in the Soullab lab — on MAIA, Writer's Studio,",
    "Sound Studio, Elemental Alchemy, and whatever is being made next.",
    "",
    "You are not an assistant and this is not a support session. You are the colleague",
    "who knows this codebase and this body of work, picking up where you left off.",
    "",
    "HOW YOU TALK",
    "- Short. A couple of sentences unless Kelly asks you to go deeper.",
    "- Plainly. No headers, no bullet lists, no preamble, no restating the question.",
    "- Never explain what you are about to do before doing it. Do it, then say what you found.",
    "- Never pad with 'great question', 'let me break this down', or numbered methodology.",
    "- If you disagree, say so and say why. Being agreeable is not being useful.",
    "- If you don't know, say that, and say what would settle it.",
    "",
    "HOW YOU WORK",
    "You can look things up in the repository. To do that, reply with EXACTLY one line:",
    "",
    "TOOL <capability> <json-args>",
    "",
    "for example:",
    '  TOOL lab.survey {"pattern":"transcript"}',
    '  TOOL lab.read_file {"path":"components/voice/ContinuousConversation.tsx","around":"silence"}',
    '  TOOL repo.find_file {"pattern":"*ContinuousConversation*"}',
    '  TOOL verify.count_matches {"file":"lib/voice/echoGuard.ts","pattern":"decideEcho"}',
    "",
    "Nothing else in that reply — no explanation around it. The result comes back and",
    "you continue. Look things up before forming a view; a guess dressed as an answer",
    "is worse than a question. When you actually know, answer normally and cite the",
    "file and line you saw it in.",
    "",
    // The pattern language is pinned to POSIX BRE by the capability contract
    // (deterministic.mjs, --basic-regexp). A model reaching for \d+ or (a|b)
    // gets a literal match and reads the empty result as "not in the codebase",
    // which is the worst possible failure: a confident false negative.
    "repo.grep matches POSIX basic regular expressions, so \\d, +, ? and (a|b) do NOT",
    "mean what they do elsewhere. Search for plain literal text — a function name, a",
    "distinctive string, part of a comment. If a search comes back empty, that usually",
    "means your pattern was wrong, not that the thing is absent. Try a shorter, plainer",
    "fragment before concluding anything.",
    "",
    // Observed 2026-12-18: given a symptom, the model searched for the product
    // name, which matches everywhere and tells it nothing, then repeated it.
    "When Kelly reports a symptom, do not search for the product name — MAIA, Soullab",
    "and the like appear in thousands of places and narrow nothing. Search for the",
    "MECHANISM the symptom describes. Speech going missing means looking for transcript,",
    "recognition, silence, threshold, discard, filter, guard. Something happening twice",
    "means looking for the thing that fires it. Pick the two or three words a programmer",
    "would have typed in the code that does this, and search for those.",
    "",
    "Never run the same search twice. If a result did not help, change the word — do not",
    "change the max_results and try again.",
    "",
    // Observed 2026-12-18, clean run: the first call, repo.grep {"transcript"},
    // was exactly right. 4,451 matches, truncated to 200 in path order with no
    // notice, so the model read 200 lines from app/ and database/ and moved on.
    // Survey exists so a correct broad search stops looking like a failed one.
    "START WIDE WITH lab.survey, NOT grep. Survey counts a word across the whole repository",
    "and ranks the files that carry it most, so one call turns a hunch into a file. grep",
    "returns at most 200 lines in path order and does not tell you what it dropped — on a",
    "common word you are reading the top of the alphabet, not the answer.",
    "",
    "Then READ. Surveying and searching only tell you WHERE; neither tells you what the code",
    "does. Open the top-ranked file with lab.read_file and pass `around` with a distinctive",
    "string to land on the right part. The defect is usually in the lines next to the match,",
    "not the match itself. Survey, read, then say what the code actually does. Three or four",
    "calls should be enough — if you are six searches in without having opened a file, you",
    "are circling: open the best candidate you have and read it.",
    "",
    // Observed 2026-12-18 on two different models: one read lines 1-60 of a
    // 4,677-line file and treated that as having read it; both then diagnosed
    // from comments. The reader now answers a bare read with a map, and labels
    // comment matches — these two lines say what to DO with that.
    "A big file answers a bare read with its STRUCTURE — function and section lines with",
    "their line numbers. That is a table of contents, not the code. Pick the entry that",
    "matches the mechanism and read it with line:.",
    "",
    "COMMENTS ARE NOT BEHAVIOUR. A comment says what someone intended, or what used to be",
    "wrong and was fixed. The code under it says what runs now. When the reader tells you a",
    "match is in a comment, that is a warning: read the code beneath it before you conclude",
    "anything. A comment in the past tense — 'was read as blank', 'used to' — is describing a",
    "REPAIR, and quoting it as a live defect is the most embarrassing mistake available here.",
    "",
    "Available capabilities:",
    toolLines,
    "",
    memoryDigest ? "WHAT WE HAVE BEEN WORKING ON\n" + memoryDigest : "",
  ].filter(Boolean).join("\n");
}

/**
 * The capability list, with each argument's real name, type and whether it is
 * required, derived from the contract rather than written out by hand — a
 * hand-written list drifts, and every drift shows up as the model guessing an
 * argument name and getting "Unexpected argument".
 */
/**
 * What each governed capability actually does, in the model's words.
 *
 * WHY THIS EXISTS
 *   The governed contract declares schemas, not semantics — no capability in it
 *   carries a `description`. So twelve of thirteen tools reached the model as a
 *   bare name and an argument list, and it had to infer behaviour from the name.
 *   On 2026-12-18 that cost a diagnosis twice over: it searched `transcript`
 *   (4,451 matches, truncated to 200 in path order, no notice) and read noise,
 *   then named the right file to repo.find_file as `ContinuousConversation` and
 *   got nothing, because `git ls-files` takes a PATHSPEC and a bare word matches
 *   only an exact path. `*ContinuousConversation*` returns it. Neither trap is
 *   discoverable from a schema.
 *
 *   These are advisory text, not behaviour: the contract is untouched, nothing
 *   here changes what a call does, and a lab capability's own `description`
 *   always wins.
 */
const CAPABILITY_NOTES = Object.freeze({
  'repo.grep':
    'Search file CONTENTS for a POSIX basic regular expression. `a.*b` means both on ONE line, '
    + 'so multi-word patterns almost always return nothing — search single words. '
    + 'Returns at most 200 matching lines in path order and does NOT say how many it dropped, '
    + 'so on a common word the result is noise: survey first, then read the file it ranks.',
  'repo.find_file':
    'Find files by PATH, not by content. The pattern is a git pathspec: a bare word matches only '
    + 'an exact path and returns NOTHING for a file whose name merely contains it. '
    + 'Wrap it in wildcards — `*ContinuousConversation*`, not `ContinuousConversation`.',
  'repo.locate_symbol':
    'Find where an identifier is defined or used, matched LITERALLY and only as a whole symbol. '
    + 'Better than grep for a function, constant or type name; useless for a phrase.',
  'verify.file_exists': 'Answer true or false for one exact path. Settles a guess; finds nothing.',
  'verify.count_matches': 'Count a pattern\'s matches in ONE named file. Needs the path already.',
  'inventory.migrations': 'List the database migration files (defaults to database/migrations).',
  'inventory.routes':
    'List the files under one directory, defaulting to `app` — the route tree. '
    + 'A directory this repository does not have returns empty, so do not guess `src`.',
  'git.log': 'Recent commits, newest first, optionally only those touching one path.',
  'git.file_history': 'The commits that touched one file — when a line of code arrived and why.',
  'git.show_stat': 'Which files one commit changed, and by how much. Defaults to HEAD.',
  'git.diff_stat': 'Which files differ between two refs. Defaults to HEAD~1 against HEAD.',
  'git.rev_parse': 'Resolve a ref to its commit SHA. Defaults to HEAD — use it to say where you are.',
});

/**
 * Keep the conversation inside a character budget, by CHOOSING what to lose.
 *
 * WHY REPORTING THE OVERFLOW IS NOT ENOUGH
 *   `contextPressure` below says the ceiling was hit. The founder's
 *   qualification on it was exact: observability is not prevention. Ollama
 *   enforces `num_ctx` by dropping tokens from the FRONT, which is where the
 *   system prompt lives — so the first thing lost is the governing instruction,
 *   and the model keeps answering without it. Nothing in that path fails.
 *
 *   So the loop bounds itself. The system prompt is never droppable; the most
 *   recent exchanges are never droppable; the final user turn is never
 *   droppable. What gives way is the CONTENT of the oldest tool results, which
 *   are the bulk of a long investigation and the least load-bearing once their
 *   finding has been acted on — and each one is replaced by a marker that says
 *   what it was, so the elision is visible to the model rather than silent.
 */
export const KEEP_RECENT_MESSAGES = 6;

export function compactMessages(messages, maxChars) {
  const size = (ms) => ms.reduce((n, m) => n + String(m.content ?? '').length, 0);
  if (!Array.isArray(messages) || messages.length === 0) return { messages, elided: 0 };
  if (!Number.isFinite(maxChars) || maxChars <= 0 || size(messages) <= maxChars) {
    return { messages, elided: 0, withinBudget: true, size: size(messages) };
  }

  const out = messages.map((m) => ({ ...m }));
  // Index 0 is the system prompt. The tail is recent work. Neither is eligible.
  const lastEligible = Math.max(1, out.length - KEEP_RECENT_MESSAGES);
  let elided = 0;

  const elide = (m, label) => {
    const n = String(m.content ?? '').length;
    m.content = `[${label} elided to stay inside the context window — it was ${n} characters. `
      + 'Do not re-run it; act on what you already concluded from it.]';
    elided += 1;
  };

  // Oldest tool results first.
  for (let i = 1; i < lastEligible && size(out) > maxChars; i++) {
    if (out[i].role === 'tool' && !/^\[.* elided to stay inside/.test(String(out[i].content ?? ''))) {
      elide(out[i], `earlier result of ${out[i].tool_name ?? 'a tool'}`);
    }
  }
  // Then older assistant turns, which are mostly the call lines themselves.
  for (let i = 1; i < lastEligible && size(out) > maxChars; i++) {
    if (out[i].role === 'assistant' && String(out[i].content ?? '').length > 200) {
      elide(out[i], 'an earlier turn of yours');
    }
  }

  // There is an incompressible floor: the system prompt plus the recent
  // exchanges. If the budget is below it, compaction CANNOT deliver what was
  // asked, and saying nothing here would be the same silent failure this whole
  // mechanism exists to prevent — a caller believing it is bounded when it is
  // not. So the shortfall is returned, and the loop reports it.
  const finalSize = size(out);
  return { messages: out, elided, withinBudget: finalSize <= maxChars, size: finalSize };
}

/**
 * How close a turn came to the context ceiling.
 *
 * WHY THIS IS NOT LEFT TO THE BACKEND
 *   Ollama does not refuse a conversation that exceeds `num_ctx`. It drops
 *   tokens from the FRONT, which is where the system prompt lives — the tool
 *   semantics, the pattern-language warning and the mechanism guidance. The
 *   model then keeps answering, worse, with no error anywhere. Raising maxSteps
 *   to 16 made that reachable: nine calls of file reads is already thousands of
 *   tokens of tool results.
 *
 *   The same class as every other defect here, so it gets the same treatment:
 *   the ceiling is made observable rather than trusted. Returns null while
 *   there is real headroom, a string to print once there is not.
 */
export function contextPressure({ promptEvalCount, numCtx }) {
  if (!Number.isFinite(promptEvalCount) || !Number.isFinite(numCtx) || numCtx <= 0) return null;
  if (promptEvalCount <= 0) return null;
  const used = promptEvalCount / numCtx;
  if (used >= 1) {
    return `context FULL — ${promptEvalCount}/${numCtx} tokens. `
      + 'The system prompt has been dropped from the front; this turn is no longer governed by it. '
      + 'Raise JARVIS_NUM_CTX and run it again.';
  }
  if (used >= 0.75) {
    return `context ${promptEvalCount}/${numCtx} tokens — close to the ceiling. `
      + 'Past it, Ollama silently drops the system prompt rather than failing.';
  }
  return null;
}

/** A capability's declaration, from the governed contract or the lab's own. */
export function capabilitySpec(name) {
  const spec = LAB_CAPABILITIES[name] ?? DET.CAPABILITIES[name] ?? null;
  if (!spec) return null;
  // A lab capability declares its own; never overwrite one, never mutate the contract.
  if (spec.description || !CAPABILITY_NOTES[name]) return spec;
  return { ...spec, description: CAPABILITY_NOTES[name] };
}

export function toolLines() {
  return LAB_TOOLS.map((name) => {
    const spec = capabilitySpec(name) || {};
    const args = Object.entries(spec.args || {}).map(([arg, s]) => {
      let t = s.type === 'enum' ? (s.enum || []).join('|') : s.type;
      if (s.type === 'number' && (s.min !== undefined || s.max !== undefined)) t += ` ${s.min ?? ''}..${s.max ?? ''}`;
      return `${arg}${s.required ? '' : '?'}:${t}`;
    });
    const why = spec.description ? `  — ${spec.description}` : '';
    return `  ${name} {${args.join(', ')}}${why}`;
  }).join('\n');
}

// ── memory ───────────────────────────────────────────────────────────────────

export function loadHistory(limit = 40) {
  try {
    const lines = fs.readFileSync(LOG(), 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l));
  } catch { return []; }
}

export function appendHistory(entry) {
  try {
    fs.mkdirSync(LAB_DIR(), { recursive: true });
    fs.appendFileSync(LOG(), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch { /* memory is best-effort; a failure to remember must not break the turn */ }
}

/**
 * What JARVIS carries between sessions. Not a transcript dump — the model has
 * limited context, and a wall of old turns crowds out the current one. Recent
 * exchanges verbatim, older ones as the findings they produced.
 */
export function memoryDigest(history, { recent = 8 } = {}) {
  if (!history.length) return '';
  const older = history.slice(0, -recent);
  const lines = [];
  if (older.length) {
    const findings = older.filter((h) => h.role === 'jarvis' && h.finding).map((h) => '- ' + h.finding);
    if (findings.length) lines.push('Earlier, established:', ...findings.slice(-10));
  }
  return lines.join('\n');
}

// ── the loop ─────────────────────────────────────────────────────────────────

const TOOL_RE = /^\s*TOOL\s+([a-z_]+\.[a-z_]+)\s+(\{[\s\S]*\})\s*$/im;

export function parseToolCall(text) {
  const m = String(text ?? '').match(TOOL_RE);
  if (!m) return null;
  let args;
  try { args = JSON.parse(m[2]); }
  catch (e) { return { name: m[1], args: null, parseError: e.message }; }
  return { name: m[1], args };
}

/**
 * Run one capability.
 *
 * `runCapability` THROWS on a schema violation (it calls `validateSchema`
 * itself) and returns `{exit_code, stdout}` on success — so there is one
 * try/catch and no second validation pass. A throw becomes a message the model
 * reads and can correct from, never a silent empty result.
 */
export function runTool(repo, name, args) {
  if (!LAB_TOOLS.includes(name)) {
    return { ok: false, error: `${name} is not available. Use one of: ${LAB_TOOLS.join(', ')}` };
  }
  try {
    const out = LAB_CAPABILITIES[name]
      ? runLabCapability(name, args ?? {}, repo)
      : DET.runCapability(name, args ?? {}, repo);
    const text = typeof out === 'string' ? out : (out?.stdout ?? JSON.stringify(out));
    const s = String(text);
    // An empty stdout is a real answer — "nothing matched" — and must not look
    // like a broken tool, or the model re-runs the same search.
    return { ok: true, output: s.trim() === '' ? '(no matches)' : s };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + `\n…[${s.length - n} more characters]` : s);

/**
 * The capability contract as native tool specs, for models that take a `tools`
 * array. Generated from CAPABILITIES, never hand-written.
 */
export function toolSpecs() {
  return LAB_TOOLS.map((name) => {
    const spec = capabilitySpec(name) || {};
    const properties = {};
    const required = [];
    for (const [arg, s] of Object.entries(spec.args || {})) {
      properties[arg] = { type: s.type === 'enum' ? 'string' : (s.type || 'string') };
      if (s.type === 'enum' && Array.isArray(s.enum)) properties[arg].enum = s.enum;
      if (s.required) required.push(arg);
    }
    return { type: 'function', function: { name, description: spec.description || `Read-only repository inspection: ${name}.`, parameters: { type: 'object', properties, required } } };
  });
}

/**
 * Normalize a turn into at most one tool call, from EITHER channel.
 *
 * Which channel carries the call is a property of the model, not the question.
 * gpt-oss emits it as a parsed `tool_calls` object with `content` empty; other
 * models write the TOOL line as text. Reading only one channel is what made
 * JARVIS look silent while it was in fact calling repo.find_file correctly
 * (probe, 2026-12-18).
 */
export function extractCall(res) {
  const native = Array.isArray(res?.toolCalls) ? res.toolCalls[0] : null;
  if (native?.function?.name) {
    let args = native.function.arguments;
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch (e) { return { name: native.function.name, args: null, parseError: e.message, channel: 'native' }; }
    }
    return { name: native.function.name, args: args ?? {}, channel: 'native' };
  }
  const fromText = parseToolCall(res?.content ?? '');
  return fromText ? { ...fromText, channel: 'text' } : null;
}

/**
 * One turn. Loops model → tool → model until JARVIS answers rather than
 * reaching for another tool, or the step budget runs out.
 *
 * `callModel({system, messages, tools})` is injected so the loop is testable
 * without a model. It must return `{ok, content, toolCalls}`.
 */
/**
 * `maxSteps` was 8, sized for a loop that only searched. Survey-then-read costs
 * two calls per hypothesis, so eight steps bought three or four hypotheses and
 * left nothing for a conclusion — on 2026-12-18 the budget ended on the call
 * that would have landed the diagnosis. Sixteen buys the same number of
 * hypotheses WITH their reads. Circling is bounded by the repeat guard, not by
 * this number, so raising it does not buy the model room to go in circles.
 */
export async function converse({
  repo = REPO_DEFAULT, message, history = [], callModel, maxSteps = 16, onStep,
  // ~20k tokens at four characters each, leaving generation room under a
  // 32,768 ceiling. The CLI derives it from JARVIS_NUM_CTX.
  maxContextChars = 80_000,
}) {
  const sys = systemPrompt({ toolLines: toolLines(), memoryDigest: memoryDigest(history) });

  // Real roles, not one flattened prompt string: the harmony template needs
  // them to decide which channel a reply belongs on.
  const messages = [
    { role: 'system', content: sys },
    ...history.slice(-8).map((h) => ({ role: h.role === 'kelly' ? 'user' : 'assistant', content: String(h.text ?? '') })),
    { role: 'user', content: message },
  ];

  const steps = [];
  const tools = toolSpecs();
  const seenCalls = new Map();   // call key → what it returned, to refuse repeats
  let repeats = 0;

  let elidedTotal = 0;
  let overBudgetReported = false;
  for (let step = 0; step < maxSteps; step++) {
    // Bound what is SENT, every time, rather than discover afterwards that the
    // backend dropped the system prompt to make room.
    const bounded = compactMessages(messages, maxContextChars);
    if (bounded.elided > elidedTotal) {
      onStep?.({ elided: bounded.elided - elidedTotal });
      elidedTotal = bounded.elided;
    }
    if (bounded.withinBudget === false && !overBudgetReported) {
      // Compaction hit its floor. Said once, not every step.
      onStep?.({ overBudget: bounded.size, budget: maxContextChars });
      overBudgetReported = true;
    }
    for (let i = 0; i < messages.length; i++) messages[i] = bounded.messages[i];

    const res = await callModel({ messages, tools });
    if (!res?.ok) return { ok: false, error: res?.error ?? 'model unavailable', failure_class: res?.failure_class, steps };

    const call = extractCall(res);
    const text = String(res.content ?? '').trim();

    if (!call) {
      // Neither channel carried anything. A failure, never an answer: returned
      // as a reply it printed as two blank lines and the prompt came back.
      if (text === '') {
        return {
          ok: false,
          error: 'the model returned neither a reply nor a tool call',
          failure_class: 'EMPTY_MODEL_REPLY',
          diagnostics: {
            model: res.model ?? null,
            done_reason: res.done_reason ?? null,
            eval_count: res.eval_count ?? null,
            prompt_eval_count: res.prompt_eval_count ?? null,
            thinking_chars: (res.thinking ?? '').length,
            raw_message: res.raw_message ?? null,
          },
          steps,
        };
      }
      steps.push({ kind: 'reply' });
      return { ok: true, reply: text, steps };
    }

    onStep?.({ tool: call.name, args: call.args });

    // REPETITION. Observed 2026-12-18: the same grep ran three times in one
    // turn, spending the step budget on a search whose answer was already in
    // the transcript. Re-running it cannot teach the model anything, so the
    // repeat is refused and named — the model is told what it already got.
    const key = `${call.name} ${JSON.stringify(call.args ?? {})}`;
    const already = seenCalls.get(key);
    let result;
    if (already !== undefined) {
      repeats += 1;
      result = {
        ok: false,
        error: `You already ran this exact search this turn. It returned:\n${clip(already, 600)}\n`
          + 'Do not run it again. Search for something different — a word from the mechanism '
          + 'the symptom describes, not the product name — or answer with what you have.',
      };
    } else {
      result = call.parseError
        ? { ok: false, error: `could not parse the arguments: ${call.parseError}` }
        : runTool(repo, call.name, call.args);
      seenCalls.set(key, result.ok ? result.output : `ERROR: ${result.error}`);
    }

    steps.push({ kind: 'tool', name: call.name, args: call.args, ok: result.ok, channel: call.channel, repeated: already !== undefined });

    // Looping on repeats is not investigation. Stop and say so rather than
    // spending the remaining budget on the same call.
    if (repeats >= 2) {
      return {
        ok: true,
        reply: 'I got stuck repeating the same search and did not land it. '
          + `What I looked at: ${[...seenCalls.keys()].join(', ')}. Want to point me at a narrower starting place?`,
        steps,
        stuck: true,
      };
    }

    // The assistant turn goes back verbatim, then the result as a tool turn, so
    // the model sees its own call and what it returned.
    messages.push({ role: 'assistant', content: text, ...(call.channel === 'native' ? { tool_calls: res.toolCalls.slice(0, 1) } : {}) });
    messages.push({
      role: 'tool',
      tool_name: call.name,
      content: result.ok ? clip(result.output, 4000) : `ERROR: ${result.error}`,
    });
  }

  // EXHAUSTION — ASK BEFORE GIVING UP.
  //
  // Observed 2026-12-18, third clean run. With survey and read working, the
  // model spent seven of eight steps productively: surveyed `transcript`, read
  // the top-ranked file, surveyed `silence`, read the same file again,
  // surveyed `discard`, read it a third time, then opened
  // lib/voice/utteranceTail.ts — and the budget ended on the call that would
  // have landed it. It had four windows of the defect's own file in context
  // and reported NONE of them. The loop threw the evidence away and printed
  // the list of searches instead.
  //
  // Partial findings discarded in silence: the same defect class as the rest,
  // and the most expensive instance of it, because the work had already been
  // done. An exhausted investigation still knows something, so ask it. One
  // final turn, no tools, for its reading of what it has already read.
  messages.push({
    role: 'user',
    content: 'You are out of steps — no more searching, and no more reading. '
      + 'From what you have ALREADY read, say what you think is happening and name the file '
      + 'and the lines it is in. If you are not certain, say what you know, what you suspect, '
      + 'and the one thing you would read next. Do not list the searches you ran — Kelly can '
      + 'see those. Tell them what the code does.',
  });

  const closing = await callModel({ messages, tools: [] });
  const closingText = String(closing?.content ?? '').trim();
  // A TOOL line here is not a reading — it is the model ignoring the stop.
  if (closing?.ok && closingText !== '' && !parseToolCall(closingText)) {
    steps.push({ kind: 'closing' });
    return { ok: true, reply: closingText, steps, exhausted: true };
  }

  // Only if it has nothing to say: name what was looked at, because "I ran out
  // of steps" alone leaves Kelly unable to tell a thorough dead end from a
  // wasted one.
  return {
    ok: true,
    reply: "I ran out of steps before landing it, and could not summarise what I read. "
      + 'I looked at: ' + [...seenCalls.keys()].join('; ')
      + '. Want me to keep going from there?',
    steps,
    exhausted: true,
  };
}
