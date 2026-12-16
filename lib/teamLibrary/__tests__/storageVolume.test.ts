import { readFileSync } from 'fs';
import { join } from 'path';

// Originals are write-once files. Without a volume, every deploy discards them.
const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('Team Library originals survive a container replacement', () => {
  it('mounts a named volume on the default storage path', () => {
    const compose = read('docker-compose.production.yml');
    expect(compose).toContain('- team_library_data:/app/data/team-library');
    expect(compose).toMatch(/^  team_library_data:\n    driver: local$/m);
  });

  it('creates the directory owned by the app user, so a new volume is writable', () => {
    expect(read('Dockerfile')).toMatch(/chown -R node:node[^\n]*\/app\/data\/team-library/);
  });
});
