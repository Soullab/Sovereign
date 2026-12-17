/**
 * Founder ruling 2026-12-06 (#1800, W1): the Writer's Studio restricted-beta
 * HOLD covers starting a Work through the shared Press paths. Existing writers
 * keep the ability to start another Work; reading, editing, exporting and
 * erasing one's own Work are never gated.
 */
import { pressCreationAdmissionForMember } from '../admissionServer';
import { writerStudioPlanForMember } from '../planAccessServer';
import { isPressCreationPath, isWriterStudioRestrictedPath } from '../restrictedCorridor';
import { query } from '@/lib/db/postgres';

jest.mock('../planAccessServer', () => ({ writerStudioPlanForMember: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));

const planForMember = writerStudioPlanForMember as jest.MockedFunction<typeof writerStudioPlanForMember>;
const dbQuery = query as jest.MockedFunction<typeof query>;

const notAdmitted = {
  plan: 'free', basis: 'public_not_launched', admitted: false, pilotEligible: false,
  complimentary: false, publicEnrollmentEnabled: false, paymentEnabled: false,
  included: {} as never,
} as const;

const admitted = {
  plan: 'pro', basis: 'active_beta_tester', admitted: true, pilotEligible: true,
  complimentary: true, publicEnrollmentEnabled: false, paymentEnabled: false,
  included: {} as never,
} as const;

function existingWork(hasWork: boolean) {
  dbQuery.mockResolvedValue({ rows: [{ has_work: hasWork }] } as never);
}

const ORIGINAL_ENV = process.env;
beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...ORIGINAL_ENV };
  delete process.env.WS_FREE_ADMISSION_ENABLED; // the production default: free admission closed
});
afterAll(() => { process.env = ORIGINAL_ENV; });

describe('Press creation classifier', () => {
  it.each([
    ['POST', '/api/sovereign/living-works'],
    ['POST', '/api/sovereign/manuscripts'],
    ['post', '/api/sovereign/manuscripts'],
    ['POST', '/api/sovereign/manuscripts/'],        // trailing slash cannot slip past
    ['POST', '/api/sovereign/living-works//'],
  ])('gates %s %s', (method, pathname) => {
    expect(isPressCreationPath(pathname, method)).toBe(true);
  });

  it.each([
    ['GET', '/api/sovereign/living-works'],        // list own Works
    ['GET', '/api/sovereign/manuscripts'],          // list own manuscripts
    ['GET', '/api/sovereign/manuscripts/m1'],       // read own manuscript
    ['DELETE', '/api/sovereign/manuscripts/m1'],    // erase own manuscript
    ['PATCH', '/api/sovereign/living-works/work-1'],// edit own Work
    ['DELETE', '/api/sovereign/living-works/work-1'],
    ['POST', '/api/sovereign/manuscripts/m1/draft'],// write in own manuscript
    ['POST', '/api/sovereign/manuscripts/m1/render'],// export own manuscript
    ['POST', '/api/sovereign/manuscripts/ingest'],  // self-gated, outside the proxy matcher
    ['GET', '/press/studio'],
    ['GET', '/press/manuscript'],                   // the Press room itself: read/export stay open
    ['GET', '/press/manuscript/'],
    ['PUT', '/api/sovereign/manuscripts'],          // not a creator
    ['HEAD', '/api/sovereign/living-works'],
    ['OPTIONS', '/api/sovereign/living-works'],
  ])('leaves author operation %s %s ungated', (method, pathname) => {
    expect(isPressCreationPath(pathname, method)).toBe(false);
  });

  it('keeps Press creation outside the Studio corridor (no reclassification)', () => {
    expect(isWriterStudioRestrictedPath('/api/sovereign/living-works')).toBe(false);
    expect(isWriterStudioRestrictedPath('/api/sovereign/manuscripts')).toBe(false);
    expect(isWriterStudioRestrictedPath('/press/manuscript')).toBe(false);
  });
});

describe('Press creation admission', () => {
  it('⭐ refuses a member who is not admitted and has no Work (the gap W1 closes)', async () => {
    planForMember.mockResolvedValue(notAdmitted);
    existingWork(false);
    await expect(pressCreationAdmissionForMember('member-new')).resolves.toMatchObject({
      allowed: false,
      code: 'WRITER_STUDIO_INVITATION_REQUIRED',
    });
  });

  it('admits a member admitted to Writer\'s Studio without consulting Work history', async () => {
    planForMember.mockResolvedValue(admitted);
    await expect(pressCreationAdmissionForMember('member-admitted')).resolves.toMatchObject({
      allowed: true,
      plan: { plan: 'pro' },
    });
    expect(dbQuery).not.toHaveBeenCalled();
  });

  it('keeps an existing writer able to start another Work (grandfathered)', async () => {
    planForMember.mockResolvedValue(notAdmitted);
    existingWork(true);
    await expect(pressCreationAdmissionForMember('member-existing')).resolves.toMatchObject({
      allowed: true,
      basis: 'existing_work',
    });
    expect(dbQuery).toHaveBeenCalledWith(expect.stringContaining('living_works'), ['member-existing']);
    expect(dbQuery).toHaveBeenCalledWith(expect.stringContaining('member_manuscripts'), ['member-existing']);
  });

  it('does not convert a Work-history lookup failure into a grant', async () => {
    planForMember.mockResolvedValue(notAdmitted);
    dbQuery.mockRejectedValue(new Error('db unavailable'));
    await expect(pressCreationAdmissionForMember('member-new')).rejects.toThrow('db unavailable');
  });

  it('does not convert an admission-authority failure into a grant', async () => {
    planForMember.mockRejectedValue(new Error('authority unavailable'));
    await expect(pressCreationAdmissionForMember('member-new')).rejects.toThrow('authority unavailable');
  });
});
