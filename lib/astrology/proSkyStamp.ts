/**
 * The moment of sky a transit question was asked about (M2, founder go-ahead
 * 2026-12-02, #1893).
 *
 * A transit conversation is one thread for the open chart, but each question in
 * it reads the sky at the moment shown in Transits. Before this, a kept turn did
 * not say which moment it was about, so a resumed conversation (and MAIA, reading
 * the earlier turns back) could not tell two dates apart.
 *
 * The server stamps the question with the moment it validated, in UTC to the
 * minute: "[sky 2026-12-02T19:00Z] What does this mean?". The stamp is kept with
 * the question, read back with it, and shown on the page as a local date. Text
 * only: no new column, nothing beyond the moment the member chose.
 */

const STAMP = /^\[sky (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)\] /;

/** The question with its moment in front. A question that already carries a stamp is left as it is. */
export function stampSkyMoment(question: string, at: Date): string {
  if (STAMP.test(question) || !Number.isFinite(at.getTime())) return question;
  return `[sky ${at.toISOString().slice(0, 16)}Z] ${question}`;
}

/** The moment a question was asked about (an ISO instant), and the question without its stamp. */
export function splitSkyStamp(question: string): { at: string | null; text: string } {
  const m = STAMP.exec(question);
  if (!m) return { at: null, text: question };
  return { at: `${m[1].slice(0, 16)}:00.000Z`, text: question.slice(m[0].length) };
}

/** The longest stamp, for length checks that should count only the member's own words. */
export const SKY_STAMP_LENGTH = '[sky 0000-00-00T00:00Z] '.length;
