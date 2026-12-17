import { readFileSync } from 'fs';
import { join } from 'path';

// On a phone the Members and Thread panels must float over the channel,
// not sit beside it and squeeze it to a thin strip. From the md breakpoint
// up they stay inline, exactly as before.
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');

test.each([
  ['ChannelMembersPanel.tsx', '65vw'],
  ['ThreadPanel.tsx', '85vw'],
])(
  '%s overlays on phones and stays inline from md up',
  (file, maxWidth) => {
    const src = read(file);
    expect(src).toMatch(new RegExp('className="fixed inset-y-0 right-0 z-40 [^"]*max-w-\\[' + maxWidth + '\\][^"]*md:static[^"]*md:max-w-none'));
  }
);

test('neither panel keeps the old always-inline fixed width', () => {
  expect(read('ChannelMembersPanel.tsx')).not.toContain('className="w-64 flex-shrink-0');
  expect(read('ThreadPanel.tsx')).not.toContain('className="w-80 flex-shrink-0');
});
