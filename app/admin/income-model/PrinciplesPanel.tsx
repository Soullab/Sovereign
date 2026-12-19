/**
 * Principles and open questions for the Income Model (SOULLAB-MARKETING-01 #2422).
 *
 * Static team-facing context that sits beside the levers so the numbers are read in the
 * right frame. It carries no member data, no figures and no payment configuration, and it
 * decides nothing: the decision on record is linked, and anything not yet decided is
 * labelled as a proposal. Not release authority.
 */

const DECISION_URL = 'https://github.com/Soullab/Sovereign/issues/2422#issuecomment-7864733841';

const FD8_URL = 'https://github.com/Soullab/Sovereign/issues/2422#issuecomment-7865005854';

const RESPONSIBILITIES: { title: string; body: string }[] = [
  { title: 'Protect the business', body: 'Payment-fraud and financial-abuse protection is the job of Stripe payments and Radar. Current configuration is verified separately.' },
  { title: 'Understand the economics', body: 'Measure what it costs to deliver MAIA and the Studios. Counts of resource use only, never conversation content.' },
  { title: 'Preserve the relationship', body: 'MAIA gives the same quality of attention to every member. It is never sold or conditioned on payment.' },
];

const ON_RECORD: string[] = [
  'Stripe: keep the existing payment architecture.',
  'Radar: payment security stays a priority (a principle; account configuration not verified here).',
  'Metronome: a future evaluation candidate, not an approved integration.',
  'First Revenue Qualification, security and release holds are unchanged.',
];

const OPEN_QUESTIONS: string[] = [
  'What does it actually cost to support a free member? A Studio member?',
  'Which optional services have truly variable costs, and when would they need more than a simple membership?',
  'How many free members can be supported sustainably, with founder and team livelihood included?',
  'What would count as a good payment experience for the first paid offering?',
];

export function PrinciplesPanel() {
  return (
    <details className="dtw-surface p-5" aria-label="Principles and open questions">
      <summary className="cursor-pointer text-sm font-semibold">
        Principles, decision on record and open questions
        <span className="ml-3 text-xs font-normal text-white/45">Click to expand or collapse</span>
      </summary>

      <div className="mt-5 space-y-6 text-sm text-white/70">
        <p className="dtw-serif text-[20px] font-light text-white/90">Meter the resources, not the relationship.</p>

        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Three separate responsibilities</div>
          <ul className="grid gap-3 md:grid-cols-3">
            {RESPONSIBILITIES.map((r) => (
              <li key={r.title} className="rounded-xl border border-white/10 p-3">
                <div className="font-semibold text-white/85">{r.title}</div>
                <p className="mt-1 text-xs text-white/55">{r.body}</p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-white/45">These support one another but are not interchangeable.</p>
        </div>

        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Decision on record</div>
          <ul className="list-disc space-y-1 pl-5">
            {ON_RECORD.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <a href={DECISION_URL} target="_blank" rel="noreferrer" className="text-xs text-teal-300 underline">
            Read the decision note on #2422
          </a>
        </div>

        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Founder direction (FD-8): research only</div>
          <p>
            Phase 4 models a stewardship-oriented hybrid: commons capacity (B) plus Studios with built-in equitable access
            (C). This selects what to model. It sets no rate, minimum gift, bundle, subsidy or entitlement, changes no
            payment configuration and lifts no hold.
          </p>
          <a href={FD8_URL} target="_blank" rel="noreferrer" className="text-xs text-teal-300 underline">
            Read the FD-8 ruling on #2422
          </a>
        </div>

        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Open questions for the team</div>
          <ul className="list-disc space-y-1 pl-5">
            {OPEN_QUESTIONS.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
          <p className="text-xs text-white/45">
            The levers below are illustrative until actual costs are measured. Share what you learn by saving a scenario.
          </p>
        </div>
      </div>
    </details>
  );
}
