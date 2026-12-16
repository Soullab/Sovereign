import fs from 'node:fs';
import path from 'node:path';

const route = fs.readFileSync(
  path.resolve(process.cwd(), 'app/api/members/recall-preferences/route.ts'),
  'utf8',
);
const ui = fs.readFileSync(
  path.resolve(process.cwd(), 'components/settings/MemoryConsentSection.tsx'),
  'utf8',
);
const loader = fs.readFileSync(
  path.resolve(process.cwd(), 'lib/maia/memoryLoaders.ts'),
  'utf8',
);
const schema = fs.readFileSync(
  path.resolve(process.cwd(), 'database/migrations/20260531000001_episodic_member_marked_provenance.sql'),
  'utf8',
);

describe('episodic recall consent surface', () => {
  it('has a durable member preference in schema and loader', () => {
    expect(schema).toContain('episodic_recall_enabled BOOLEAN NOT NULL DEFAULT TRUE');
    expect(loader).toContain('SELECT episodic_recall_enabled FROM members');

    // A stored false declines. This was pinned as the literal expression
    // `episodic_recall_enabled !== false`. That expression also returned true on a
    // failed lookup, so a member who had withdrawn permission got recall back for
    // the duration of any outage — reversed by the founder ruling of 2026-12-16
    // (#1819 step 1). Pinned as the law now rather than one spelling of it.
    const fn = loader.slice(loader.indexOf('export async function loadEpisodicRecallPref'));
    const body = fn.slice(0, fn.indexOf('\n}'));
    expect(body).toMatch(/episodic_recall_enabled === false \? DECLINED : ALLOWED/);

    // ⭐ STRENGTHENED: the original assertion never checked the failure path, which is
    // where the defect lived. An unconfirmed lookup must withhold, never allow.
    expect(body).toMatch(/catch[\s\S]*return UNCONFIRMED;/);
    expect(body).not.toMatch(/catch[\s\S]*return ALLOWED;/);
  });

  it('admits episodic recall through the same governed preference endpoint', () => {
    expect(route).toContain("'episodic_recall_enabled'");
    expect(route).toContain('RECALL_PREFERENCE_COLUMNS');
  });

  it('gives the member a visible independent control for marked moments', () => {
    expect(ui).toContain('Remembered moments');
    expect(ui).toContain("toggleRecall('episodic_recall_enabled')");
    expect(ui).toContain('Journal entries are not added to remembered moments automatically.');
  });
});
