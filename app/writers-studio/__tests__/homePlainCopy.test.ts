import fs from 'fs';
import path from 'path';

/* Design pass 2026-11-05: Home speaks plainly. The return lines were machine phrasing
   ("Your last exact writing place is available."). */
const home = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1HomeView.tsx'), 'utf8');

/* The dawn opening (founder 2026-12-15): the return reads "Welcome back", the Work's name, the line that called it, and
   "Continue writing". The place line is no longer spoken on a Work with writing; the button carries the writer there. */
test('Home says where the writer can pick up, in plain words', () => {
  expect(home).toContain("hasWriting ? 'Welcome back'");
  expect(home).toContain("hasWriting ? 'Continue writing'");
  for (const machine of ['exact writing place', 'without inventing a more precise return place']) {
    expect(home).not.toContain(machine);
  }
});
