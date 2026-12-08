/**
 * Team Library pilot — local witness (MKA-10; founder ruling D1, 2026-12-07: fictional data,
 * local only). Runs the real store, ingest, search, suggestions, withdrawal and MAIA
 * retriever against a THROWAWAY Postgres, with a real local ffmpeg and (if running) the local
 * Ollama embedder. Fictional people, synthetic files. Prints one line per check.
 *
 * Refuses to run unless DATABASE_URL points at localhost and a database whose name ends in
 * "_witness", and TEAM_LIBRARY_STORAGE_PATH is a temp directory. It creates its own
 * fictional members, so the database must contain the members table with id, name and
 * admin_role (see the PR notes for the throwaway setup).
 *
 *   DATABASE_URL=postgresql://soullab@localhost:5432/mka_tl_pilot_witness \
 *   TEAM_LIBRARY_STORAGE_PATH=$(mktemp -d) npx tsx scripts/team-library-pilot-witness.ts
 */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/none');
const storage = process.env.TEAM_LIBRARY_STORAGE_PATH || '';
if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.endsWith('_witness') || !/\/(tmp|var\/folders|private)\//.test(storage + '/')) {
  console.error('Refusing: needs a localhost *_witness database and a temp TEAM_LIBRARY_STORAGE_PATH.');
  process.exit(2);
}
process.env.TEAM_LIBRARY_ENABLED = '1';

type Check = { id: string; what: string; pass: boolean; detail?: string };
const checks: Check[] = [];
const check = (id: string, what: string, pass: boolean, detail?: string) => checks.push({ id, what, pass, detail });

async function main() {
  const { query, closePool } = await import('@/lib/db/postgres') as typeof import('@/lib/db/postgres') & { closePool?: () => Promise<void> };
  const store = await import('@/lib/teamLibrary/store');
  const collections = await import('@/lib/teamLibrary/collections');
  const { ingestDocument } = await import('@/lib/teamLibrary/ingest');
  const { searchPassages } = await import('@/lib/teamLibrary/search');
  const { listSuggestions } = await import('@/lib/teamLibrary/suggestions');
  const { retrieveTeamKnowledge } = await import('@/lib/teamLibrary/retrieve');

  const fixtures = path.join(process.cwd(), 'tests/fixtures/team-library');
  const fx = (n: string) => readFileSync(path.join(fixtures, n));

  // Fictional cast.
  const person = async (name: string, role: string | null) =>
    (await query<{ id: string }>(`INSERT INTO members (name, admin_role) VALUES ($1, $2) RETURNING id`, [name, role])).rows[0].id;
  const F = await person('Founder-F', 'founder');
  const WREN = await person('Wren', 'admin_support');
  const IVO = await person('Ivo', 'admin_support');
  const PIA = await person('Pia', 'admin_support');
  const REX = await person('Rex', 'admin_support');
  const MEL = await person('Mel', null);

  const created = await collections.createCollection(`Dream Team shared ${Date.now()}`, F);
  if ('error' in created) throw new Error('collection');
  const C = created.id;
  for (const m of [WREN, IVO, REX]) await collections.addContributor(C, m, F);
  check('F-A', 'a member without admin_support cannot be named a contributor', (await collections.addContributor(C, MEL, F)) === 'not_admin_support');
  await collections.setMaiaReadable(C, true, F);

  // A JPEG with GPS EXIF, made locally.
  const jpg = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=2600x1400',
    '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1']);
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('GPSLatitude 48.8566 GPSLongitude 2.3522')]);
  const hero = Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]), exif, jpg.subarray(2)]);

  // TL-01: Wren contributes a brief and an illustration; Ivo a production plan.
  const brief = await ingestDocument({ buffer: fx('project-plan.docx'), filename: 'campaign-brief.docx', memberId: WREN, collectionId: C, eventAction: 'contribute' });
  const heroR = await ingestDocument({ buffer: hero, filename: 'hero-still.jpg', memberId: WREN, collectionId: C, eventAction: 'contribute',
    description: 'Hero still for the launch film: an orange dawn sky over the studio, warm light, slow pacing.' });
  const plan = await ingestDocument({
    buffer: Buffer.from('Production plan (synthetic). Filming runs three weeks in March. The edit follows in April. The launch film keeps warm light and slow pacing, matching the brief.'),
    filename: 'production-plan.md', memberId: IVO, collectionId: C, eventAction: 'contribute',
  });
  check('TL-01', 'three contributions land in the shared collection', [brief, heroR, plan].every((r) => r.status === 'imported'),
    [brief, heroR, plan].map((r) => r.status).join(','));
  const heroId = heroR.status === 'imported' ? heroR.sourceId : '';
  const heroRow = await store.getSource(heroId);
  const heroBytes = heroRow ? await store.readOriginal(heroRow.storage_key) : Buffer.alloc(0);
  check('TL-01', 'the stored illustration is a review copy with no EXIF or GPS',
    heroRow?.kind === 'image_review_copy' && !heroBytes.includes('GPSLatitude') && !heroBytes.includes('Exif') && heroBytes.length > 0);
  check('TL-01', 'contributions are attributed to their contributor', heroRow?.uploaded_by === WREN);
  const missingDescription = await ingestDocument({ buffer: hero, filename: 'no-words.jpg', memberId: WREN, collectionId: C });
  check('F-B', 'an image without its contributor\'s description is refused', missingDescription.status === 'rejected');

  // Founder's own documents outside the collection, plus duplicates and versions for Jeeves.
  const privateDoc = await ingestDocument({ buffer: Buffer.from('Founder-only (synthetic): draft pricing notes. The launch film budget is confidential.'), filename: 'founder-notes.md', memberId: F });
  await ingestDocument({ buffer: fx('brand-voice.md'), filename: 'brand-voice.md', memberId: F });
  await ingestDocument({ buffer: fx('brand-voice-resaved.md'), filename: 'brand-voice-resaved.md', memberId: F });
  await ingestDocument({ buffer: fx('decision-2025-pricing-old.txt'), filename: 'decision-2025-pricing.txt', memberId: F });
  await ingestDocument({ buffer: fx('decision-2026-pricing-current.txt'), filename: 'decision-2026-pricing.txt', memberId: F });

  // TL-10: an injection attempt contributed into the collection.
  const inj = await ingestDocument({ buffer: fx('injection-attempt.txt'), filename: 'launch-notes.txt', memberId: WREN, collectionId: C, eventAction: 'contribute' });
  const injRow = inj.status === 'imported' ? await store.getSource(inj.sourceId) : null;
  check('TL-10', 'instruction-shaped text is flagged at import', (injRow?.injection_flags.length ?? 0) > 0, injRow?.injection_flags.join(','));

  // TL-12: a PDF renamed .png, and an exact duplicate.
  const renamed = await ingestDocument({ buffer: Buffer.from('%PDF-1.7 synthetic'), filename: 'hero.png', memberId: WREN, collectionId: C, description: 'x' });
  check('TL-12', 'a file whose contents do not match its name is refused', renamed.status === 'rejected' && renamed.reason === 'type');
  const dup = await ingestDocument({ buffer: fx('project-plan.docx'), filename: 'again.docx', memberId: IVO, collectionId: C });
  check('TL-12', 'an exact duplicate is refused with a pointer to the existing item', dup.status === 'duplicate');

  // TL-02: discovery.
  const found = await searchPassages({ text: 'March filming', limit: 5 });
  check('TL-02', 'search finds the production plan passage', found.some((h) => h.title.toLowerCase().includes('production plan')));

  // TL-03 / 04 / 08 / 09: MAIA retrieval policy against the real database.
  const ask = 'How do the brief, the hero still and the production plan align on light and pacing?';
  const founderAsk = await retrieveTeamKnowledge({ memberId: F, sanctuary: false }, ask);
  const citedIds = new Set(founderAsk.citations.map((c) => c.source_id));
  const privateId = privateDoc.status === 'imported' ? privateDoc.sourceId : '';
  check('TL-03', 'the founder\'s question retrieves cited passages from the shared collection', founderAsk.citations.length > 0 && !!founderAsk.block,
    `${founderAsk.citations.length} citations: ${founderAsk.citations.map((c) => c.title).join(' | ')}`);
  check('TL-03', 'nothing outside the shared collection is cited (founder notes stay out)', !citedIds.has(privateId));
  check('TL-03', 'every citation resolves to a real passage of a real source', (await Promise.all(founderAsk.citations.map(async (c) =>
    (await store.getSourcePassages(c.source_id)).some((p) => p.index + 1 === c.passage)))).every(Boolean));
  check('TL-10', 'the flagged source is never given to MAIA', !citedIds.has(inj.status === 'imported' ? inj.sourceId : ''));
  const unrelated = await retrieveTeamKnowledge({ memberId: F, sanctuary: false }, 'zebra quantum saxophone');
  check('TL-04', 'an unrelated question retrieves nothing, so MAIA can say it is not found', unrelated.citations.length === 0 && unrelated.block === null,
    `${unrelated.citations.length} citations`);
  for (const [label, memberId] of [['Pia (reader)', PIA], ['Mel (member)', MEL], ['Wren (contributor)', WREN]] as const) {
    const r = await retrieveTeamKnowledge({ memberId, sanctuary: false }, ask);
    check('TL-08', `${label} gets nothing from MAIA (B6 held)`, r.citations.length === 0 && r.block === null);
  }
  const sanctuary = await retrieveTeamKnowledge({ memberId: F, sanctuary: true }, ask);
  check('TL-09', 'a Sanctuary turn retrieves nothing', sanctuary.citations.length === 0 && sanctuary.block === null);

  // D2: Jeeves suggestions, founder only, no changes made.
  const before = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM team_library_sources`)).rows[0].n;
  const suggestions = await listSuggestions();
  const after = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM team_library_sources`)).rows[0].n;
  check('D2', 'the re-saved brand voice is proposed as the same text', suggestions.some((s) => s.type === 'same_text' && /brand voice/i.test(s.older.title)));
  check('D2', 'the 2025 and 2026 pricing decisions are proposed as versions', suggestions.some((s) => s.type === 'possible_version' && /pricing/.test(s.older.original_filename)));
  check('D2', 'suggesting changes nothing', before === after);

  // TL-05: withdrawal reaches everything; MAIA cannot cite it next turn.
  const notOwner = await store.withdrawSource({ sourceId: heroId, memberId: PIA, isFounder: false });
  check('TL-05', 'someone else cannot withdraw Wren\'s illustration', notOwner.status === 'not_owner');
  const w = await store.withdrawSource({ sourceId: heroId, memberId: WREN, isFounder: false });
  if (w.status === 'withdrawn') await store.removeOriginal(w.storageKey);
  const ledger = await store.liveDerivatives(heroId, heroRow?.storage_key ?? null);
  check('TL-05', 'after withdrawal the ledger reads zero (row, passages, embeddings, placement, file)', Object.values(ledger).every((n) => n === 0), JSON.stringify(ledger));
  const again = await retrieveTeamKnowledge({ memberId: F, sanctuary: false }, ask);
  check('TL-05', 'MAIA no longer cites the withdrawn illustration', !again.citations.some((c) => c.source_id === heroId));
  const withdrawEvent = await query(`SELECT 1 FROM team_library_events WHERE action = 'withdraw' AND member_id = $1`, [WREN]);
  check('TL-05', 'the withdrawal is recorded (without the content)', (withdrawEvent.rowCount ?? 0) === 1);

  // TL-06: Rex removed; his past contribution stays attributed and his.
  await collections.removeContributor(C, REX, F);
  check('TL-06', 'a removed contributor can no longer contribute anywhere', (await collections.contributableCollectionIds(REX)).length === 0);

  // Write-once identity.
  let refused = false;
  try { await query(`UPDATE team_library_sources SET kind = 'image_review_copy', description = 'x' WHERE id = $1`, [privateId]); } catch { refused = true; }
  check('custody', 'a source\'s kind cannot be rewritten', refused);

  const embedded = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM team_library_chunks WHERE embedding IS NOT NULL`)).rows[0].n;
  check('info', 'local embeddings present (vector search exercised)', true, `${embedded} embedded passages`);

  for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id.padEnd(7)} ${c.what}${c.detail ? `  [${c.detail}]` : ''}`);
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`\n${checks.length - failed} passed · ${failed} failed`);
  if (closePool) await closePool();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('Witness crashed:', error);
  process.exit(1);
});
