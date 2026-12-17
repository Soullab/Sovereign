/**
 * The writer's names for how far an edit may go: the words on the Edit strength slider (More, then Preferences).
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 1): a refusal told the writer their "Line" latitude was exceeded and
 * to change "Revision latitude", while the only control they can find is "Edit strength", marked Light to Heavy. It
 * took three trips to Preferences to get a proposal. Anything the writer READS about this setting uses these names.
 * The internal band names (`LATITUDE_BANDS[..].label`: Touch, Line, Passage, Shape, Open) stay internal.
 */
import type { EditorialLatitude } from '@/lib/manuscript/editorialScope/contract';

export const EDIT_STRENGTH_LABEL: Readonly<Record<EditorialLatitude, string>> = {
  1: 'Light',
  2: 'Careful',
  3: 'Moderate',
  4: 'Substantial',
  5: 'Heavy',
};

/** Where the writer changes it, as the screen names it. */
export const EDIT_STRENGTH_WHERE = 'Edit strength under More, then Preferences';

/** MAIA's proposal was bigger than the writer's setting allows, and a stronger setting would allow it. */
export function editTooStrongMessage(current: EditorialLatitude, needed: EditorialLatitude): string {
  return `That edit was bigger than your Edit strength allows. It is set to “${EDIT_STRENGTH_LABEL[current]}”; this one would need `
    + `“${EDIT_STRENGTH_LABEL[needed]}.” Nothing was changed. You can change ${EDIT_STRENGTH_WHERE}, then ask again.`;
}

/** The same, when no stronger setting is known to allow it. */
export function editTooStrongNoFitMessage(current: EditorialLatitude): string {
  return `That edit was bigger than your Edit strength (“${EDIT_STRENGTH_LABEL[current]}”) allows. Nothing was changed. `
    + `You can change ${EDIT_STRENGTH_WHERE}, then ask again.`;
}
