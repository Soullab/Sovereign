/** Founder 2026-12-15: "she should be contextually aware of her role". */
import fs from 'node:fs';
import path from 'node:path';
import { isStudioRoom, roomInstruction } from '../roomFraming';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('only a known room is carried; anything else means no room line', () => {
  expect(isStudioRoom('develop')).toBe(true);
  for (const bad of ['write', 'Develop', '', null, { room: 'develop' }]) expect(isStudioRoom(bad)).toBe(false);
});

test('in Develop she is a developmental companion, in the writer\'s own language, and does not line-edit unasked', () => {
  const t = roomInstruction('develop');
  expect(t).toMatch(/THE ROOM: DEVELOP/);
  expect(t).toMatch(/developmental companion, not an editor/);
  expect(t).toMatch(/in their own language/);
  expect(t).toMatch(/Do not continue line editing here/);
  expect(t).toMatch(/unless they ask you for wording/);
  expect(t).toMatch(/Never settle it for them/);
  // Founder 2026-12-15: her creative judgment shapes the reply; no set number of possibilities, no obligatory question.
  expect(t).toMatch(/your own creative judgment/);
  expect(t).toMatch(/not every reply needs one/);
  expect(t).not.toMatch(/two or three directions|one or two real questions/);
});

test('the room is declared by the surface, end to end, and only Develop declares one', () => {
  const route = read('app/api/sovereign/manuscripts/[id]/ask/route.ts');
  expect(route).toMatch(/const room = isStudioRoom\(body\.room\) \? body\.room : undefined;/);
  expect(read('lib/manuscript/ask/askReader.ts')).toMatch(/\.\.\.\(ctx\.room \? \[roomInstruction\(ctx\.room\), ''\] : \[\]\)/);
  expect(read('lib/writersStudio/askClient.ts')).toMatch(/\.\.\.\(input\.room \? \{ room: input\.room \} : \{\}\)/);
  expect(read('app/writers-studio/canvas/WorkConversation.tsx')).toMatch(/\.\.\.\(room \? \{ room \} : \{\}\)/);
  expect(read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx').match(/room="develop"/g)).toHaveLength(2);
  expect(read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx')).not.toMatch(/room="develop"/);
});
