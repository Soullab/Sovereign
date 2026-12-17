import { getVisibleModules, MODULE_DEFINITIONS } from '../moduleDefinitions';

const ENABLED = ['teams', 'calendar'] as Parameters<typeof getVisibleModules>[0];

test('Co-Lab is defined for both Studio modes', () => {
  expect(MODULE_DEFINITIONS.find(m => m.slug === 'teams')?.mode).toBe('both');
});

test.each(['personal', 'practice'] as const)('Co-Lab is visible in %s mode when enabled', (mode) => {
  const slugs = getVisibleModules(ENABLED, 'practitioner' as never, mode).map(m => m.slug);
  expect(slugs).toContain('teams');
});

test('Co-Lab still respects the member\'s own module choice', () => {
  const slugs = getVisibleModules(['calendar'] as never, 'practitioner' as never, 'personal').map(m => m.slug);
  expect(slugs).not.toContain('teams');
});
