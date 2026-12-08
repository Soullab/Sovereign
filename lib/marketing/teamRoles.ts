/**
 * Team roles, shown on /admin/marketing-roadmap (SOULLAB-MARKETING-01 #2422).
 *
 * Founder principle, 2026-12-05: the team crafts its own roles and positions; they are not
 * assigned. So this surface holds no role descriptions of its own. It offers what the season
 * needs as a starting point, and four questions each person answers in their own words. The
 * answers are shared with everyone in the marketing workspace so the team can shape its roles
 * together, side by side.
 *
 * A role written here is a reflection, not an appointment: it grants no access, and it
 * authorizes nothing.
 *
 * Safe to import from client components (no server dependencies). The repository is public:
 * nothing here may name a person or carry private plans.
 */

export const TEAM_ROLES_STANDING = {
  status: 'reflection' as const,
  notice:
    'Each person writes their own role here, in their own words. Everyone in the marketing workspace sees every answer. ' +
    'A role written here grants no access and authorizes nothing; it is how we shape our work together.',
};

/** The season, in one line: founder ruling of 2026-12-05 ("Yes, gratis beta"). */
export const TEAM_SEASON =
  'This season we bring Writer’s Studio to its first writers: a small, free beta, two writers first and then up to five. ' +
  'We are not launching publicly, running campaigns or setting a price yet.';

/** What the season needs, as a starting list. Not a job description: people may add or reframe. */
export const TEAM_SEASON_NEEDS: readonly string[] = [
  'An invitation for our first writers: what they are stepping into, what we ask of them, and what they can expect from us.',
  'A beta plan: who our first writers might be, a gentle timeline, and the questions we ask them along the way.',
  'A sense of what “working” means: what tells us it is going well, what tells us to pause, and how we tell a writer who is flourishing from one who is only returning out of habit.',
  'The story of Soullab we will share more widely, ready for when the time comes.',
  'Care for our own team: how we work, decide and keep each other in the loop.',
];

export type TeamRoleFieldId = 'calling' | 'role' | 'firstWork' | 'needs';

export type TeamRoleField = {
  id: TeamRoleFieldId;
  label: string;
  hint: string;
};

/** The four questions, in order. */
export const TEAM_ROLE_FIELDS: readonly TeamRoleField[] = [
  { id: 'calling', label: 'What calls you', hint: 'What in this season calls to you, and where do your gifts fit?' },
  { id: 'role', label: 'My role, in my words', hint: 'The role you would like to hold.' },
  { id: 'firstWork', label: 'What I’ll take on first', hint: 'One thing you will take on first, and what “done” looks like for you.' },
  { id: 'needs', label: 'What I need', hint: 'What you need from the founder or from each other to do it well.' },
];

export const TEAM_ROLE_FIELD_IDS: readonly TeamRoleFieldId[] = TEAM_ROLE_FIELDS.map((f) => f.id);

/** Per-answer limit, in characters. */
export const TEAM_ROLE_MAX_CHARS = 2000;

export type TeamRoleAnswers = Record<TeamRoleFieldId, string>;

export function emptyAnswers(): TeamRoleAnswers {
  return { calling: '', role: '', firstWork: '', needs: '' };
}

/**
 * Validates a submitted set of answers. Every field must be present and a string within the
 * limit; unknown keys are refused so nothing else can ride along into storage.
 */
export function parseAnswers(raw: unknown): TeamRoleAnswers | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== TEAM_ROLE_FIELD_IDS.length || !keys.every((k) => (TEAM_ROLE_FIELD_IDS as string[]).includes(k))) {
    return null;
  }
  const out = emptyAnswers();
  for (const id of TEAM_ROLE_FIELD_IDS) {
    const v = obj[id];
    if (typeof v !== 'string' || v.length > TEAM_ROLE_MAX_CHARS) return null;
    out[id] = v;
  }
  return out;
}
