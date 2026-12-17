/**
 * Walk 2026-12-03, item 1: what the writer reads about this setting uses the names on the slider.
 * ⛔ What must be ABSENT from anything the writer reads: the internal band names and "latitude".
 */
import fs from 'node:fs';
import path from 'node:path';
import { EDIT_STRENGTH_LABEL, editTooStrongMessage, editTooStrongNoFitMessage } from '../editStrength';
import { EDITORIAL_LATITUDES, LATITUDE_BANDS } from '@/lib/manuscript/editorialScope/contract';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('the refusal names the setting and its values as the slider does, and where to change it', () => {
  const said = editTooStrongMessage(2, 4);
  expect(said).toContain('Edit strength');
  expect(said).toContain('“Careful”');
  expect(said).toContain('“Substantial.”');
  expect(said).toContain('Edit strength at the top of this conversation');
  expect(said).toContain('Nothing was changed.');
});

test('⛔ no internal name reaches the writer in either refusal', () => {
  for (const current of EDITORIAL_LATITUDES) {
    for (const said of [editTooStrongNoFitMessage(current), ...EDITORIAL_LATITUDES.map((n) => editTooStrongMessage(current, n))]) {
      expect(said).not.toMatch(/latitude|Show revision options/i);
      for (const l of EDITORIAL_LATITUDES) expect(said).not.toContain(`“${LATITUDE_BANDS[l].label}`);
    }
  }
});

test('every strength has a name', () => {
  for (const l of EDITORIAL_LATITUDES) expect(EDIT_STRENGTH_LABEL[l]).toMatch(/\S/);
});

test('the controller says these refusals through this module, and Preferences no longer says "Touch"', () => {
  const controller = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  // Founder 2026-12-15: an offer to go further replaces the trip to Preferences (editFurtherOffer.test.ts).
  expect(controller).toContain('editFurtherOffer(latitudeForTurn, outcome.scope.wouldPassAtLatitude)');
  expect(controller).not.toContain('Revision latitude in Preferences');
  const room = read('app/dev/writers-studio-pc3-live/IsolatedEditorialRoom.tsx');
  expect(room).not.toContain('first at Touch');
  expect(room).toContain("from '@/lib/writersStudio/editStrength'");
});
