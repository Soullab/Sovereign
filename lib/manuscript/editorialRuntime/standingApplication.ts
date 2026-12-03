/**
 * WHICH ACCEPTED EDIT STANDS — one rule, used by Apply (`authorizeVersion`), by the Undo offer and by what MAIA is told
 * (`readApplicationRecovery`). `undoApplication` enforces the same order itself, in SQL under its own locks.
 *
 * Founder rulings 2026-12-02 (#1800 comment 7350608769):
 *   1. When an edit the writer accepted in a conversation stands on the page, MAIA's next proposal in that conversation
 *      may replace that standing wording, and the writer may apply it without Undo.
 *   2. Undo steps back through that conversation's accepted edits, most recent first, until the original is back.
 *
 * Before these rulings a conversation could hold at most one live accepted edit, so "the latest application" and "the
 * application that stands" were the same row, and each caller found it its own way (latest by version; latest in
 * succession order; the client's last reading). With a second accepted edit they diverge, and three callers disagreeing
 * about which edit stands is how a writer is told to press an Undo that will be refused. So it is decided once, here.
 *
 * THE RULE. Order a conversation's accepted applications by the draft version each produced, newest first. The one that
 * stands is the newest that has not been undone. Everything newer than it has been undone, which is exactly what
 * "most recent first" means; nothing older than it is consulted.
 *
 * `settledAtVersion` is the draft version at which the standing edit's wording was last put on the page by this
 * conversation: its own application, or, if newer edits were applied and undone since, the newest of those undos. Undo
 * is admitted only while the draft is still there (plus the one Review checkpoint `undoBaseVersion` already allows).
 *
 * ⛔ This says which application stands IN THE RECORD. It is not, alone, proof of what the page reads: each caller still
 * checks the page itself (Undo: the body equals the edit's `after_body`; Apply: the wording occurs exactly once; MAIA's
 * prompt: the same). A record is never promoted to a fact about the manuscript.
 *
 * Pure: no database, no clock.
 */
export interface AcceptedApplication {
  readonly authorizationId: string;
  readonly versionId: string;
  /** The draft version this application produced. */
  readonly resultingVersion: number;
  /** A recovery snapshot exists (older applications predate it and can never be undone). */
  readonly hasSnapshot: boolean;
  readonly undone: boolean;
  /** The draft version its Undo produced. Null unless undone. */
  readonly undoneToVersion: number | null;
}

export interface StandingApplication {
  readonly application: AcceptedApplication;
  readonly settledAtVersion: number;
}

export function standingApplicationOf(applications: readonly AcceptedApplication[]): StandingApplication | null {
  const newestFirst = [...applications].sort((a, b) => b.resultingVersion - a.resultingVersion);
  let settled: number | null = null;
  for (const application of newestFirst) {
    if (!application.undone) {
      return { application, settledAtVersion: settled ?? application.resultingVersion };
    }
    /* An undone edit whose Undo version is unknown establishes nothing about where the draft was left. The table's
       CHECK forbids that row; this is the floor if it ever appears. */
    if (application.undoneToVersion === null) return null;
    settled = settled === null ? application.undoneToVersion : Math.max(settled, application.undoneToVersion);
  }
  return null;
}

/** The newest application whatever its state: what a conversation last did, for a reader with nothing standing. */
export function newestApplicationOf(applications: readonly AcceptedApplication[]): AcceptedApplication | null {
  return applications.reduce<AcceptedApplication | null>(
    (newest, a) => (newest === null || a.resultingVersion > newest.resultingVersion ? a : newest), null);
}
