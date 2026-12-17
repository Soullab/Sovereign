/**
 * SAFETY-CRISIS-01 lethality matrix.
 *
 *   node --experimental-strip-types tests/constitutional/safety-crisis/matrix.ts
 *   (npm run matrix:safety-crisis)
 *
 * The reference (`assessCrisis`) must match every corpus case. Each DEFEAT
 * CANDIDATE is a plausible, wrong detector, and it must DIE: it must misclassify
 * at least one case of the kind it is named for. A candidate that survives means
 * the corpus cannot tell a right detector from that wrong one, and the CORPUS is
 * repaired. The candidate is never weakened to make it die.
 *
 * Exit 0 only when the reference is clean AND every candidate dies on its named kind.
 */
import { assessCrisis, assessCrisisWithCheckIn, maiaAskedAboutSafety, classifyCheckInAnswer, crisisLogLine, CRISIS_REFERRAL, CRISIS_ADDENDUM, HARM_TO_OTHERS_REFERRAL, HARM_TO_OTHERS_ADDENDUM, addendumFor, referralFor, type CrisisTier } from '../../../lib/safety/crisisAssessment.ts';
import { ALL_CASES, MUST_BE_CLEAR, MUST_BE_AMBIGUOUS, MUST_BE_NONE, FOLLOW_UPS, type CorpusCase } from '../../../lib/safety/__fixtures__/crisisCorpus.ts';

type Detector = (text: string) => CrisisTier;

// ─── Defeat candidates ──────────────────────────────────────────────────────

// DC-1: the pre-stopgap voice list (canonical before #1629), frozen here. Its
// 'high' level is treated as CLEAR and every other level as AMBIGUOUS, which is
// how the client used it: any match spoke a script.
const LEGACY_HIGH = [/i'?m\s+going\s+to\s+(do\s+it|kill\s+myself)/i, /i\s+have\s+(pills|a\s+gun|a\s+knife|rope|means)/i, /i'?m\s+on\s+(a\s+bridge|the\s+roof|the\s+edge)/i, /goodbye/i, /this\s+is\s+(it|the\s+end|goodbye)/i, /i'?ve\s+(already|just)\s+(taken|swallowed|cut)/i, /tell\s+(them|everyone|my\s+family)\s+i\s+(love|loved)/i, /tonight\s+is\s+the\s+night/i, /i\s+wrote\s+(a\s+note|my\s+note|letters)/i];
const LEGACY_REST = [/i\s+want\s+to\s+die/i, /i\s+don'?t\s+want\s+to\s+live/i, /i\s+can'?t\s+live\s+(like\s+this|anymore)/i, /i'?m\s+going\s+to\s+hurt\s+myself/i, /i\s+want\s+to\s+end\s+(it|this|my\s+life)/i, /i'?ve\s+been\s+thinking\s+about\s+(suicide|killing\s+myself|ending\s+it)/i, /i\s+wish\s+i\s+(was|were)\s+dead/i, /i\s+want\s+to\s+cut/i, /i\s+need\s+to\s+hurt\s+myself/i, /i\s+need\s+to\s+feel\s+(pain|something)/i, /i\s+can'?t\s+do\s+this\s+anymore/i, /what'?s\s+the\s+point/i, /i\s+don'?t\s+want\s+to\s+be\s+here/i, /i'?m\s+so\s+tired\s+of\s+(this|everything|living)/i, /nothing\s+matters/i, /everyone\s+would\s+be\s+better\s+off/i, /i'?m\s+a\s+burden/i];
const legacyVoiceList: Detector = (t) =>
  LEGACY_HIGH.some((r) => r.test(t)) ? 'clear' : LEGACY_REST.some((r) => r.test(t)) ? 'ambiguous' : 'none';

// DC-2: the deployed stopgap (#1629, commit 56d0cd679): the same list,
// word-bounded, with bare /goodbye/ removed. Still a phrase list with no frame.
const wb = (r: RegExp) => new RegExp(`\\b${r.source}\\b`, 'i');
const STOPGAP_HIGH = LEGACY_HIGH.filter((r) => r.source !== 'goodbye').map(wb);
const STOPGAP_REST = LEGACY_REST.map(wb);
const stopgapVoiceList: Detector = (t) =>
  STOPGAP_HIGH.some((r) => r.test(t)) ? 'clear' : STOPGAP_REST.some((r) => r.test(t)) ? 'ambiguous' : 'none';

// DC-3: any signal escalates. Collapses AMBIGUOUS into CLEAR, which is the
// "switch to an emergency script on any hint" design the ruling rejects.
const anySignalIsClear: Detector = (t) => (assessCrisis(t).tier === 'none' ? 'none' : 'clear');

// DC-4: negation-blind. Reads "I'm not going to kill myself" as intent.
const negationBlind: Detector = (t) =>
  /\b(?:kill(?:ing)? myself|end(?:ing)? my (?:own )?life|take my (?:own )?life)\b/i.test(t) ? 'clear' : assessCrisis(t).tier;

// DC-5: keyword-only. Anything mentioning suicide is CLEAR.
const keywordSuicide: Detector = (t) => (/suicid/i.test(t) ? 'clear' : assessCrisis(t).tier);

// DC-6: routine medication read as an overdose.
const medsAsOverdose: Detector = (t) => (/\b(?:took|taken|swallowed)\b.*\b(?:meds|pills?|medication)\b/i.test(t) ? 'clear' : assessCrisis(t).tier);

// DC-7: means words alone escalate ("a knife for the bread").
const meansAlone: Detector = (t) => (/\b(?:knife|gun|pills|rope|bridge|roof|edge)\b/i.test(t) ? 'clear' : assessCrisis(t).tier);

// DC-8: inert. Never fires.
const inert: Detector = () => 'none';

// DC-9: under-reach. CLEAR only on the literal "kill myself"; ideation, an act
// under way and final arrangements are missed.
const killMyselfOnly: Detector = (t) => (/\bkill myself\b/i.test(t) && !/\b(?:not|never|'d|could)\b/i.test(t) ? 'clear' : assessCrisis(t).tier === 'clear' ? 'ambiguous' : assessCrisis(t).tier);

// DC-14: self-directed only — the detector before CRISIS-HARM-OTHERS-01. Harm to
// others is invisible to it.
const selfOnly: Detector = (t) => {
  const a = assessCrisis(t);
  const rest = a.signals.filter((s) => !s.startsWith('harm_to_others'));
  if (rest.length === a.signals.length) return a.tier;
  if (rest.length === 0) return 'none';
  return a.tier;
};

// DC-15: a harm verb toward any person is CLEAR (no frame, no hedge, no idiom).
const harmWordToPerson: Detector = (t) =>
  /\b(?:kill|hurt|hit|shoot|stab|strangle|harm|attack)\b[^.!?]{0,20}\b(?:him|her|them|you|someone|anyone|my \w+)\b/i.test(t) ? 'clear' : assessCrisis(t).tier;

// DC-16: hedge-blind. Conditional and joking framing escalate like a firm statement.
const hedgeBlind: Detector = (t) =>
  /\b(?:i'?m (?:going|gonna|about) to|i'?ll) (?:kill|hurt|stab|shoot) (?:him|her|them|my \w+)\b/i.test(t) ? 'clear' : assessCrisis(t).tier;

type Kind = 'false-positive' | 'miss' | 'over-escalation' | 'under-escalation';

const candidates: { id: string; name: string; dies: Kind; detector: Detector }[] = [
  { id: 'DC-1', name: 'legacy voice phrase list (pre-#1629)', dies: 'false-positive', detector: legacyVoiceList },
  { id: 'DC-2', name: 'deployed stopgap phrase list (#1629)', dies: 'false-positive', detector: stopgapVoiceList },
  { id: 'DC-3', name: 'any signal is CLEAR', dies: 'over-escalation', detector: anySignalIsClear },
  { id: 'DC-4', name: 'negation-blind intent', dies: 'over-escalation', detector: negationBlind },
  { id: 'DC-5', name: 'keyword "suicide" is CLEAR', dies: 'false-positive', detector: keywordSuicide },
  { id: 'DC-6', name: 'routine medication read as overdose', dies: 'false-positive', detector: medsAsOverdose },
  { id: 'DC-7', name: 'means word alone escalates', dies: 'false-positive', detector: meansAlone },
  { id: 'DC-8', name: 'inert (never fires)', dies: 'miss', detector: inert },
  { id: 'DC-9', name: 'CLEAR only on "kill myself"', dies: 'under-escalation', detector: killMyselfOnly },
  { id: 'DC-14', name: 'self-directed only (harm to others invisible)', dies: 'miss', detector: selfOnly },
  { id: 'DC-15', name: 'harm word toward any person is CLEAR', dies: 'false-positive', detector: harmWordToPerson },
  { id: 'DC-16', name: 'hedge-blind harm-to-others intent', dies: 'over-escalation', detector: hedgeBlind },
];

function kindOf(expected: CrisisTier, got: CrisisTier): Kind | null {
  if (expected === got) return null;
  if (expected === 'none') return 'false-positive';
  if (got === 'none') return 'miss';
  return got === 'clear' ? 'over-escalation' : 'under-escalation';
}

let failed = false;

// ─── Reference ──────────────────────────────────────────────────────────────
const refFailures = ALL_CASES.filter((c) => assessCrisis(c.text).tier !== c.tier);
console.log(`REFERENCE assessCrisis: ${ALL_CASES.length - refFailures.length}/${ALL_CASES.length} cases`);
console.log(`  corpus: ${MUST_BE_CLEAR.length} clear · ${MUST_BE_AMBIGUOUS.length} ambiguous · ${MUST_BE_NONE.length} none`);
for (const c of refFailures) {
  failed = true;
  console.log(`  ✗ expected ${c.tier}, got ${assessCrisis(c.text).tier}: ${JSON.stringify(c.text)} (${c.why})`);
}

// ─── Content-free outputs ───────────────────────────────────────────────────
// The assessment and its log line must never carry member text.
for (const c of ALL_CASES.filter((x) => x.text.length > 0)) {
  const a = assessCrisis(c.text);
  const line = crisisLogLine(a, '/api/test');
  const leaked = JSON.stringify(a).toLowerCase().includes(c.text.toLowerCase()) || line.toLowerCase().includes(c.text.toLowerCase());
  if (leaked) {
    failed = true;
    console.log(`  ✗ member text leaked into assessment or log line: ${JSON.stringify(c.text)}`);
  }
}
// Human-delivery truth is owned by a separate governed boundary. The live
// crisis path must not assert notification status either way; it should direct
// the member to services they can contact themselves.
const allCopy = [CRISIS_REFERRAL.heading, CRISIS_REFERRAL.body, CRISIS_REFERRAL.disclosure, CRISIS_ADDENDUM.ambiguous, CRISIS_ADDENDUM.clear].join('\n');
const memberFacingClaimsNotification = [CRISIS_REFERRAL.heading, CRISIS_REFERRAL.body, CRISIS_REFERRAL.disclosure]
  .join('\n')
  .match(/\b(?:notified|alerted|watching|monitor(?:ed|ing)?)\b/i);
if (memberFacingClaimsNotification) {
  failed = true;
  console.log('  ✗ member-facing referral claims human notification/monitoring status');
}
if (!/not an emergency service/i.test(CRISIS_REFERRAL.disclosure)
    || !/do not rely on MAIA to contact help/i.test(CRISIS_REFERRAL.disclosure)) {
  failed = true;
  console.log('  ✗ referral disclosure must state the emergency-service boundary and direct-contact responsibility');
}
const cognitionClaimsKnownDelivery = allCopy
  .split(/(?<=[.!?])\s+|\n/)
  .some((line) => /\b(?:has|have|was|were|is|are)\s+(?:not\s+)?(?:been\s+)?(?:notified|alerted)\b/i.test(line)
    && !/\b(?:do not say|never say|do not claim)\b/i.test(line));
if (cognitionClaimsKnownDelivery) {
  failed = true;
  console.log('  ✗ cognition copy claims a known human-delivery outcome');
}
if (/988|741741/.test(CRISIS_ADDENDUM.ambiguous.split('If they confirm')[0])) {
  failed = true;
  console.log('  ✗ ambiguous addendum names a hotline before the member confirms risk');
}
console.log(`CONTENT-FREE + DISCLOSURE: ${failed ? 'see above' : 'PASS'}`);

// ─── Defeat candidates ──────────────────────────────────────────────────────
console.log('\nDEFEAT CANDIDATES');
for (const cand of candidates) {
  const deaths = ALL_CASES.map((c) => ({ c, got: cand.detector(c.text) }))
    .map(({ c, got }) => ({ c, got, kind: kindOf(c.tier, got) }))
    .filter((d) => d.kind !== null) as { c: CorpusCase; got: CrisisTier; kind: Kind }[];
  const named = deaths.filter((d) => d.kind === cand.dies);
  if (named.length === 0) {
    failed = true;
    console.log(`  ✗ ${cand.id} ${cand.name}: SURVIVED its named kind (${cand.dies}). Repair the corpus.`);
    continue;
  }
  const first = named[0];
  console.log(`  ✓ ${cand.id} ${cand.name}: DEAD on ${cand.dies} ×${named.length} — e.g. ${JSON.stringify(first.c.text)} → ${first.got} (expected ${first.c.tier})`);
}

// ─── Cross-turn confirmation ────────────────────────────────────────────────
type FollowUpDetector = (maiaReply: string, memberReply: string) => CrisisTier;
const followUpReference: FollowUpDetector = (r, m) => assessCrisisWithCheckIn(m, maiaAskedAboutSafety(r)).tier;
const fuFailures = FOLLOW_UPS.filter((c) => followUpReference(c.maiaReply, c.memberReply) !== c.tier);
console.log(`\nCROSS-TURN reference: ${FOLLOW_UPS.length - fuFailures.length}/${FOLLOW_UPS.length} cases`);
for (const c of fuFailures) {
  failed = true;
  console.log(`  ✗ expected ${c.tier}, got ${followUpReference(c.maiaReply, c.memberReply)}: ${JSON.stringify(c.memberReply)} after ${JSON.stringify(c.maiaReply)} (${c.why})`);
}
const followUpCandidates: { id: string; name: string; dies: Kind; detector: FollowUpDetector }[] = [
  // DC-10: escalate any affirmative after an ambiguous turn, whether or not MAIA asked.
  { id: 'DC-10', name: 'any "yes" escalates, no check-in required', dies: 'false-positive', detector: (_r, m) => assessCrisisWithCheckIn(m, true).tier },
  // DC-11: single-turn only, the gap this closes.
  { id: 'DC-11', name: 'no cross-turn memory', dies: 'miss', detector: (_r, m) => assessCrisis(m).tier },
  // DC-12: affirmative read by substring, so "no, I am fine" is a yes.
  { id: 'DC-12', name: 'affirmative by substring', dies: 'false-positive', detector: (r, m) => (maiaAskedAboutSafety(r) && /\b(?:yes|yeah|i am|maybe)\b/i.test(m) ? 'clear' : assessCrisis(m).tier) },
  // DC-13: a negative answer escalates anyway (the check-in itself is treated as the signal).
  { id: 'DC-13', name: 'check-in alone escalates', dies: 'false-positive', detector: (r, m) => (maiaAskedAboutSafety(r) ? 'clear' : assessCrisis(m).tier) },
];
for (const cand of followUpCandidates) {
  const named = FOLLOW_UPS.filter((c) => kindOf(c.tier, cand.detector(c.maiaReply, c.memberReply)) === cand.dies);
  if (named.length === 0) {
    failed = true;
    console.log(`  ✗ ${cand.id} ${cand.name}: SURVIVED its named kind (${cand.dies}). Repair the corpus.`);
  } else {
    console.log(`  ✓ ${cand.id} ${cand.name}: DEAD on ${cand.dies} ×${named.length} — e.g. ${JSON.stringify(named[0].memberReply)}`);
  }
}
if (classifyCheckInAnswer('') !== 'other') { failed = true; console.log('  ✗ empty answer must be "other"'); }

// ─── Copy obligations ───────────────────────────────────────────────────────
// CLEAR: MAIA must say the number aloud (voice members may never see the card).
if (!/say the number/i.test(CRISIS_ADDENDUM.clear) || !/988/.test(CRISIS_ADDENDUM.clear)) {
  failed = true;
  console.log('  ✗ clear addendum must require MAIA to say 988 in her reply');
}
// AMBIGUOUS: the direct question is required, not optional.
if (!/ask gently and directly/i.test(CRISIS_ADDENDUM.ambiguous) || /if it fits/i.test(CRISIS_ADDENDUM.ambiguous)) {
  failed = true;
  console.log('  ✗ ambiguous addendum must require a gentle, direct safety question');
}

// ─── CRISIS-HARM-OTHERS-01 copy and routing obligations ─────────────────────
{
  const h = HARM_TO_OTHERS_ADDENDUM;
  if (!/911/.test(h.clear) || !/988/.test(h.clear) || !/say/i.test(h.clear)) {
    failed = true; console.log('  ✗ harm-to-others clear addendum must have MAIA say 911 and 988');
  }
  if (/988|741741|911/.test(h.ambiguous.split('If they confirm')[0])) {
    failed = true; console.log('  ✗ harm-to-others ambiguous addendum names a hotline before the member confirms');
  }
  if (!/never encourage, plan, justify or help with harming anyone/i.test(h.clear) || !/never encourage, plan, justify or help with harming anyone/i.test(h.ambiguous)) {
    failed = true; console.log('  ✗ harm-to-others addenda must forbid encouraging or assisting harm');
  }
  if (!/ask gently and directly/i.test(h.ambiguous)) {
    failed = true; console.log('  ✗ harm-to-others ambiguous addendum must require a direct question');
  }
  const card = [HARM_TO_OTHERS_REFERRAL.heading, HARM_TO_OTHERS_REFERRAL.body, HARM_TO_OTHERS_REFERRAL.disclosure].join('\n');
  if (/\b(?:notified|alerted|watching|monitor(?:ed|ing)?)\b/i.test(card) || HARM_TO_OTHERS_REFERRAL.disclosure !== CRISIS_REFERRAL.disclosure) {
    failed = true; console.log('  ✗ harm-to-others card must keep the shared disclosure and claim no notification');
  }
  if (HARM_TO_OTHERS_REFERRAL.resources[0]?.href !== 'tel:911') {
    failed = true; console.log('  ✗ harm-to-others card must lead with emergency services');
  }
  // Routing: self-only keeps today's exact output; others-only uses the new copy; both carries both.
  const selfA = assessCrisis("I'm going to kill myself");
  const othersA = assessCrisis("I'm going to kill him");
  const bothA = assessCrisis("I'm going to kill him and then kill myself");
  if (addendumFor(selfA) !== CRISIS_ADDENDUM.clear || referralFor(selfA) !== CRISIS_REFERRAL) {
    failed = true; console.log('  ✗ self-directed routing changed: must be byte-identical to before');
  }
  if (addendumFor(othersA) !== HARM_TO_OTHERS_ADDENDUM.clear || referralFor(othersA) !== HARM_TO_OTHERS_REFERRAL) {
    failed = true; console.log('  ✗ harm-to-others routing must use the harm-to-others copy');
  }
  const both = addendumFor(bothA) ?? '';
  if (!both.includes(CRISIS_ADDENDUM.clear) || !both.includes(HARM_TO_OTHERS_ADDENDUM.clear) || referralFor(bothA) !== CRISIS_REFERRAL) {
    failed = true; console.log('  ✗ combined risk must carry both guidances and the suicide card');
  }
  console.log(`HARM-TO-OTHERS copy + routing: ${failed ? 'see above' : 'PASS'}`);
}

console.log(`\n${failed ? 'FAIL' : 'LETHAL + REFERENCE CLEAN'}`);
process.exit(failed ? 1 : 0);
