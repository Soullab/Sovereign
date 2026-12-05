/**
 * Search the imported design record from the command line (WU-2, #2422). Founder-run.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/team-library/search-design-record.ts "group consent" [--json]
 */
import { searchDesignRecord } from '@/lib/teamLibrary/search';

async function main() {
  const term = process.argv.slice(2).filter((a) => a !== '--json').join(' ');
  const outcome = await searchDesignRecord(term);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(outcome, null, 2));
    return;
  }
  if (!outcome.ok) {
    console.log(outcome.error === 'invalid_query' ? 'Give a search term of 2 to 200 characters.' : 'The design record has not been imported yet.');
    process.exitCode = 1;
    return;
  }
  console.log(`"${outcome.query}" in the design record at ${outcome.sha.slice(0, 9)}: ${outcome.documents} document(s)\n`);
  for (const group of outcome.groups) {
    console.log(`== ${group.label} (${group.results.length})`);
    for (const r of group.results) {
      console.log(`  ${r.path}${r.alsoAt.length ? ` (+${r.alsoAt.length} identical)` : ''}`);
      console.log(`    why: ${r.reasons.join('; ')}`);
      for (const p of r.passages) console.log(`    › ${p.anchor ? `[${p.anchor}] ` : ''}${p.text.replace(/\s+/g, ' ').slice(0, 300)}`);
    }
    console.log('');
  }
  console.log(outcome.notice);
}

main().then(() => process.exit(process.exitCode ?? 0), (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
