import { readFileSync } from 'fs';
import { join } from 'path';

// The DM view passes channelName as `@<name>`; channels pass their slug.
// A DM placeholder must read "Message @Name", never "Message #@Name".
const src = readFileSync(join(__dirname, '..', 'MessageInput.tsx'), 'utf8');

test('placeholder leaves out "#" for @-names (direct messages)', () => {
  expect(src).toMatch(/channelName\.startsWith\('@'\)\s*\?\s*`Message \$\{channelName\}`/);
});

test('channels keep their "#" prefix', () => {
  expect(src).toContain('`Message #${channelName}`');
  expect(src).not.toMatch(/placeholder=\{`Message #\$\{channelName\}`\}/);
});
