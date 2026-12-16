import fs from 'node:fs';
import path from 'node:path';

const HOME = fs.readFileSync(path.resolve(process.cwd(), 'app/home/page.tsx'), 'utf8');
const HOUSE = fs.readFileSync(path.resolve(process.cwd(), 'app/house/page.tsx'), 'utf8');
const THRESHOLD = fs.readFileSync(path.resolve(process.cwd(), 'app/house/MaiaThresholdLink.tsx'), 'utf8');

describe('Soullab home route authority', () => {
  it('/home is the canonical Soullab entrance: threshold when signed out, a Home when signed in', () => {
    expect(HOME).toContain("import { HouseExperience } from '@/app/house/page';");
    expect(HOME).toContain("import { HomeThreshold } from './HomeThreshold';");
    expect(HOME).toContain('const memberId = await authenticatedMemberId();');
    expect(HOME).toContain('if (!memberId) return <HomeThreshold />;');
    expect(HOME).toContain('<HouseExperience current="home" />');
  });

  it('the Living Field v3 shell stays opt-in only', () => {
    // v3 is an owner-review candidate, not admitted: it may render only on an explicit ?field=v3.
    expect(HOME).toContain("if (p.field !== 'v3') {");
  });

  it('the Emergence Home is the default Home, signed-in only (#1875, founder decision 2026-12-11)', () => {
    expect(HOME).toContain("const field = p.field === 'emergence' || p.field === 'classic' ? p.field : defaultHomeField();");
    expect(HOME).toContain("if (field === 'emergence') return <EmergenceHome memberId={memberId} />;");
    expect(HOME.indexOf("field === 'emergence') return <EmergenceHome")).toBeGreaterThan(HOME.indexOf('if (!memberId) return <HomeThreshold />;'));
  });

  it('the switch-back restores the classic House only on an explicit value; anything else keeps Emergence', () => {
    expect(HOME).toContain("return process.env.SOULLAB_HOME_DEFAULT === 'classic' ? 'classic' : 'emergence';");
  });

  it('Continue is offered only to a member Writer\'s Studio admits, and fails closed', () => {
    expect(HOME).toContain("import { writerStudioAdmissionForMember } from '@/lib/writersStudio/admissionServer';");
    expect(HOME).toContain('const writerAdmitted = await studioAdmits(memberId);');
    expect(HOME).toContain('const work = writerAdmitted ? await continueWork(memberId) : null;');
    expect(HOME).toMatch(/async function studioAdmits[\s\S]*?catch \{ return false; \}/);
  });

  it('/house retains the same organism with House identity', () => {
    expect(HOUSE).toContain('<HouseExperience current="house" />');
  });

  it('Home opens the explicit MAIA encounter route, never bare /maia', () => {
    expect(THRESHOLD).toContain("router.push('/maia/encounter?from=home')");
    expect(THRESHOLD).not.toContain("router.push('/maia?from=house')");
  });
});
