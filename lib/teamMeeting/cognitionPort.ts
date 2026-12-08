/**
 * The cognition seam. H1 ships the interface only; tests inject a deterministic stub and
 * no tokens are spent (the team budget is held until LC-2 token logging exists, #2422).
 *
 * Binding this port to MAIA's one canonical cognition path is a separate, later,
 * authorized unit, and must pass the voice/text non-degradation gate: there is no second
 * mind for meetings.
 */
import type { CognitionReply, CognitionRequest } from './types';

export interface MeetingCognition {
  respond(request: CognitionRequest): Promise<CognitionReply>;
}
