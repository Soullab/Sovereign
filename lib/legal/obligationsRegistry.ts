/**
 * LEGAL-REGULATORY REGISTRY (founder ruling 2026-11-30, "Yes, draft PR").
 *
 * One versioned record of Soullab's legal and regulatory obligations, the gaps
 * against them, the work addressing each gap, and the human actions still owed.
 * Rendered founder-only at /admin/legal; alerts are computed from it
 * (lib/legal/legalAlerts.ts).
 *
 * PUBLIC-SAFE BY DESIGN. This repository is public. Entries carry titles,
 * states, dates, owners and PR numbers only — never member data, never
 * exploit-level security detail. Security items use neutral titles; their
 * details live in the founder's private owner record (SOULLAB-TRUST-01 #1985).
 *
 * Not a legal opinion and not a compliance claim. `status` on an obligation is
 * a research classification awaiting counsel, unless marked `counsel_confirmed`.
 *
 * Update discipline: change an entry only with evidence, bump `lastVerified`,
 * and keep superseded rulings visible in `history`.
 */

/** Jarvis Core item states. One state per item; never silently converted. */
export type ItemState =
  | 'DISCOVERED'
  | 'PROPOSED'
  | 'AUTHORIZED'
  | 'HELD'
  | 'RULING_REQUIRED'
  | 'PROHIBITED'
  | 'DONE';

export type ObligationStatus = 'counsel_confirmed' | 'likely_applies' | 'possibly_applies' | 'question_for_counsel' | 'voluntary_standard';

export type Severity = 'critical' | 'high' | 'elevated' | 'normal';

export interface Obligation {
  id: string;
  title: string;
  jurisdiction: string;
  /** ISO date the obligation takes effect, if known. */
  effective?: string;
  status: ObligationStatus;
  source: string;
}

export interface Gap {
  id: string;
  title: string;
  obligationIds: string[];
  severity: Severity;
  state: ItemState;
  /** Accountable owner (role or record), never a member. */
  owner: string;
  prs: number[];
  nextStep: string;
  /** Who must act next: JARVIS, the founder, or an outside reviewer. */
  waitingOn: 'jarvis' | 'founder' | 'class_a_reviewer' | 'counsel' | 'clinician' | 'owner';
  /** ISO date this must be resolved by, if any. */
  due?: string;
  /** ISO date the state was last checked against evidence. */
  lastVerified: string;
  history?: string[];
}

export interface HumanAction {
  id: string;
  title: string;
  who: 'founder';
  state: ItemState;
  due?: string;
  unblocks: string[];
}

export const REGISTRY_VERSION = '2026-11-30.2';

export const OBLIGATIONS: Obligation[] = [
  { id: 'CT-PA26-15', title: 'Connecticut Public Act 26-15 §§ 4–6 (AI companions: disclosure, crisis protocol, minors)', jurisdiction: 'Connecticut', effective: '2027-01-01', status: 'likely_applies', source: 'cga.ct.gov 2026PA-00015' },
  { id: 'CT-CTDPA', title: 'Connecticut Data Privacy Act as amended (sensitive and consumer-health data)', jurisdiction: 'Connecticut', effective: '2026-07-01', status: 'likely_applies', source: 'Conn. Gen. Stat. §§ 42-515 et seq.' },
  { id: 'CT-RECORDING', title: 'Connecticut recording and eavesdropping law (session recording)', jurisdiction: 'Connecticut', status: 'question_for_counsel', source: 'Conn. Gen. Stat. § 52-570d, § 53a-187/189' },
  { id: 'US-AI-THERAPY', title: 'State AI-therapy laws (Illinois, Nevada, Utah)', jurisdiction: 'IL / NV / UT', status: 'question_for_counsel', source: 'IL WOPR Act; NV AB 406; UT HB 452' },
  { id: 'US-FTC5', title: 'FTC Act § 5 (AI and health claims) and subscription rules', jurisdiction: 'United States', status: 'likely_applies', source: '15 U.S.C. § 45; ROSCA' },
  { id: 'US-HBNR', title: 'FTC Health Breach Notification Rule', jurisdiction: 'United States', status: 'question_for_counsel', source: '16 CFR Part 318' },
  { id: 'US-HIPAA', title: 'HIPAA business-associate status for practitioner customers', jurisdiction: 'United States', status: 'question_for_counsel', source: '45 CFR Parts 160/164' },
  { id: 'NY-GBL47', title: 'New York GBL Art. 47 (AI companion safeguards)', jurisdiction: 'New York', status: 'possibly_applies', source: 'N.Y. Gen. Bus. Law Art. 47' },
  { id: 'WA-MHMDA', title: 'Washington My Health My Data Act', jurisdiction: 'Washington', status: 'question_for_counsel', source: 'RCW ch. 19.373' },
  { id: 'US-COPPA', title: 'COPPA and minors protections', jurisdiction: 'United States', status: 'likely_applies', source: '16 CFR Part 312' },
  { id: 'EU-GDPR-AIACT', title: 'GDPR / UK GDPR / EU AI Act (Art. 50 transparency)', jurisdiction: 'EU / UK', status: 'question_for_counsel', source: 'Reg. (EU) 2016/679; Reg. (EU) 2024/1689' },
  { id: 'IP-COPYRIGHT', title: 'Copyright in repository materials', jurisdiction: 'United States', status: 'question_for_counsel', source: '17 U.S.C.' },
  { id: 'SOULLAB-PROMISES', title: 'Soullab’s own published Terms and Privacy promises', jurisdiction: 'Contract / UDAP', status: 'likely_applies', source: '/terms, /privacy' },
];

export const GAPS: Gap[] = [
  { id: 'G-1/G-2', title: 'Honest-AI identity and visible AI notice (text, voice, Arrival)', obligationIds: ['CT-PA26-15', 'NY-GBL47'], severity: 'critical', state: 'AUTHORIZED', owner: 'MAIA identity', prs: [2472], nextStep: 'Independent Class A review', waitingOn: 'class_a_reviewer', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'G-3', title: 'Publish the public crisis-safety protocol', obligationIds: ['CT-PA26-15'], severity: 'critical', state: 'RULING_REQUIRED', owner: 'Founder', prs: [], nextStep: 'Publish after G-4/G-5 settle; publication is a founder act', waitingOn: 'founder', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'G-4', title: 'Detect risk of harm to others', obligationIds: ['CT-PA26-15'], severity: 'critical', state: 'AUTHORIZED', owner: 'SAFETY-CRISIS-01', prs: [2476], nextStep: 'Clinical review (3 points), then Class A review', waitingOn: 'clinician', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'G-5', title: 'Referral on clear risk and repeat escalation', obligationIds: ['CT-PA26-15'], severity: 'critical', state: 'RULING_REQUIRED', owner: 'SAFETY-CRISIS-01', prs: [], nextStep: 'Clinical advisor and counsel view', waitingOn: 'clinician', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'G-6', title: 'Adults-only (18+) confirmation', obligationIds: ['CT-PA26-15', 'US-COPPA'], severity: 'critical', state: 'AUTHORIZED', owner: 'Member access', prs: [2475], nextStep: 'Merged 2026-11-29; confirm it is deployed and walk it on iOS', waitingOn: 'jarvis', due: '2026-12-15', lastVerified: '2026-11-30', history: ['2026-11-29: #2475 merged to canonical (deploy not yet verified)'] },
  { id: 'G-6b', title: 'College Essay: MAIA adults-only; 13–17 write with MAIA off', obligationIds: ['CT-PA26-15', 'US-COPPA', 'SOULLAB-PROMISES'], severity: 'critical', state: 'AUTHORIZED', owner: 'Writer’s Studio / College Essay (#1900)', prs: [2501], nextStep: 'Local walk as a fictional 13–17 and adult member, then review', waitingOn: 'jarvis', due: '2026-12-15', lastVerified: '2026-11-30', history: ['2026-11-16 #1900: supervised 13–17 allowed in College Essay, with MAIA', '2026-11-30: founder rulings "Close minors", "Keep their writing", "Writing-only, opt-in later"'] },
  { id: 'G-6c', title: 'Parental opt-in so 13–17 can use MAIA', obligationIds: ['CT-PA26-15', 'US-COPPA'], severity: 'elevated', state: 'HELD', owner: 'Founder + counsel', prs: [], nextStep: 'Counsel answers what § 6 requires (packet A5); then design', waitingOn: 'counsel', lastVerified: '2026-11-30', history: ['2026-11-30: founder asked for opt-ins (parental approval or other); held behind counsel'] },
  { id: 'G-7', title: 'Crisis detection on Astrology “Ask MAIA”', obligationIds: ['CT-PA26-15'], severity: 'high', state: 'AUTHORIZED', owner: 'SAFETY-CRISIS-01', prs: [2478], nextStep: 'Independent Class A review', waitingOn: 'class_a_reviewer', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'W-1', title: 'Crisis referral on the second MAIA chat route', obligationIds: ['CT-PA26-15'], severity: 'high', state: 'AUTHORIZED', owner: 'SAFETY-CRISIS-01', prs: [2479], nextStep: 'Merge after #2476, then switch to its referral helper', waitingOn: 'class_a_reviewer', due: '2026-12-15', lastVerified: '2026-11-30' },
  { id: 'W-2', title: 'Clinical tool routes held deliberately', obligationIds: ['US-AI-THERAPY'], severity: 'high', state: 'HELD', owner: 'Pro Studio + counsel', prs: [2483], nextStep: 'Class A review; any re-enable needs counsel', waitingOn: 'class_a_reviewer', lastVerified: '2026-11-30' },
  { id: 'SEC-HOLD', title: 'Route hold pending security review', obligationIds: ['SOULLAB-PROMISES', 'CT-CTDPA'], severity: 'critical', state: 'AUTHORIZED', owner: 'Security (#1983)', prs: [2484], nextStep: 'Class A review first; then deploy decision', waitingOn: 'class_a_reviewer', due: '2026-12-05', lastVerified: '2026-11-30' },
  { id: 'WPB-PROMISES', title: 'Terms/Privacy promises contradicted by code (8)', obligationIds: ['SOULLAB-PROMISES', 'CT-CTDPA', 'US-FTC5'], severity: 'high', state: 'AUTHORIZED', owner: 'Founder rule: code meets promise', prs: [], nextStep: 'Per-item fix plan; policy text via counsel', waitingOn: 'jarvis', due: '2026-12-31', lastVerified: '2026-11-30' },
  { id: 'BETA-YEAR', title: 'Writer’s Studio beta testers: one year free', obligationIds: ['SOULLAB-PROMISES'], severity: 'normal', state: 'DISCOVERED', owner: 'Founder rule: code meets promise', prs: [], nextStep: 'Check the code grants and honours the free year', waitingOn: 'jarvis', due: '2026-12-31', lastVerified: '2026-11-30' },
  { id: 'LA-07', title: 'Third-party materials in the public repository', obligationIds: ['IP-COPYRIGHT'], severity: 'elevated', state: 'HELD', owner: 'Counsel', prs: [], nextStep: 'Counsel reviews first; no action until then', waitingOn: 'counsel', lastVerified: '2026-11-30' },
];

export const HUMAN_ACTIONS: HumanAction[] = [
  { id: 'H-1', title: 'Name and engage one independent Class A reviewer', who: 'founder', state: 'AUTHORIZED', due: '2026-12-03', unblocks: ['G-1/G-2', 'G-4', 'G-6', 'G-7', 'W-1', 'W-2', 'SEC-HOLD'] },
  { id: 'H-2', title: 'Engage counsel and send the counsel packet', who: 'founder', state: 'AUTHORIZED', due: '2026-12-05', unblocks: ['G-5', 'G-3', 'LA-07', 'WPB-PROMISES'] },
  { id: 'H-3', title: 'Engage a clinical advisor and send the clinical packet', who: 'founder', state: 'AUTHORIZED', due: '2026-12-05', unblocks: ['G-4', 'G-5'] },
];
