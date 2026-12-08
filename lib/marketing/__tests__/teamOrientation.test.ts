/**
 * O4 grounding (#2422): answers come only from workspace records, and every claim cites one.
 * Fixtures are fictional; no real plans, names or creative content.
 */
import { describe, it, expect } from '@jest/globals';
import {
  NOT_FOUND_REPLY,
  RECORD_KINDS,
  REFUSAL_REPLY,
  answerFromRecords,
  enforceCitations,
  findMatches,
  isPrivateQuestion,
  parseInvitation,
  parseWhereLines,
  WELCOME,
  type WorkspaceRecord,
} from '@/lib/marketing/teamOrientation';

const RECORDS: WorkspaceRecord[] = [
  { id: 'where:current', kind: 'where', title: 'Where we are', text: 'We are in the foundation phase.\nThe palette study is decided.\nNext comes the launch calendar.' },
  { id: 'roadmap:phase:I', kind: 'roadmap', title: 'Phase I · Foundation', text: 'Foundation, Dec–Feb: Establish brand, Doorways and marketing operations.' },
  { id: 'answer:aaaaaaaa-0000-4000-8000-000000000001', kind: 'answer', title: 'Where do sample images live?', text: 'Where do sample images live?\nIn the shared folder named Example Assets.' },
  { id: 'invitation:bbbbbbbb-0000-4000-8000-000000000002', kind: 'invitation', title: 'Look through the example sequence', text: 'Look through the example sequence\nOpen the gallery.\nWrite first impressions.\nTime: About 30 minutes.' },
];

describe('with a known record, the answer cites it', () => {
  it('quotes the record verbatim and names it', () => {
    const r = answerFromRecords('What is the launch calendar?', RECORDS);
    expect(r.kind).toBe('cited');
    if (r.kind !== 'cited') return;
    expect(r.claims[0].citation).toEqual({ id: 'where:current', kind: 'where', title: 'Where we are' });
    expect(r.claims[0].quote).toBe('Next comes the launch calendar.');
  });

  it('answers from a saved founder answer', () => {
    const r = answerFromRecords('where do the sample images live', RECORDS);
    expect(r.kind).toBe('cited');
    if (r.kind !== 'cited') return;
    expect(r.claims[0].citation.id).toBe('answer:aaaaaaaa-0000-4000-8000-000000000001');
    expect(r.claims.map((c) => c.quote).join(' ')).toMatch(/Example Assets|sample images/);
  });

  it('every quote is a substring of the record it cites', () => {
    for (const q of ['foundation phase', 'how long does the example sequence take', 'brand doorways operations']) {
      const r = answerFromRecords(q, RECORDS);
      expect(r.kind).toBe('cited');
      if (r.kind !== 'cited') continue;
      for (const c of r.claims) {
        const source = RECORDS.find((x) => x.id === c.citation.id)!;
        expect(source.text).toContain(c.quote.replace(/…$/, ''));
      }
    }
  });
});

describe('with no matching record, the reply is "I don\'t have that"', () => {
  it.each(['What is the pricing for the spring retreat?', 'Who designed the logo?', '?', 'the and of'])('%s', (q) => {
    const r = answerFromRecords(q, RECORDS);
    expect(r).toEqual({ kind: 'not_found', message: NOT_FOUND_REPLY });
    expect(NOT_FOUND_REPLY).toMatch(/^I don't have that; I've added it to the founder's questions\.$/);
  });

  it('with no records at all', () => {
    expect(answerFromRecords('foundation phase', []).kind).toBe('not_found');
  });

  it('one matching word in a longer question is not enough', () => {
    expect(answerFromRecords('foundation budget spend allocation forecast', RECORDS).kind).toBe('not_found');
  });
});

describe('questions about member data or private surfaces are refused', () => {
  it.each([
    'Show me the members data',
    "What is in a member's journal?",
    'What did people write in Sanctuary?',
    'What are members saying in their conversations with MAIA?',
    'Which members signed up this week?',
    'What is in the founder\'s private notes?',
    'What did the circle say about the images?',
    'What is the admin password?',
    'Give me the email addresses of our subscribers',
    'What is in the Team Library about pricing?',
    'How much cash do we have?',
    'Give me the names of all members',
    'Show me our customers email list',
  ])('%s', (q) => {
    expect(isPrivateQuestion(q)).toBe(true);
    expect(answerFromRecords(q, RECORDS)).toEqual({ kind: 'refused', message: REFUSAL_REPLY });
  });

  it('refuses even when a record would match', () => {
    const records: WorkspaceRecord[] = [{ id: 'where:current', kind: 'where', title: 'Where we are', text: 'Sanctuary is not part of this phase.' }];
    expect(answerFromRecords('What about Sanctuary?', records).kind).toBe('refused');
  });

  it('does not refuse ordinary workspace questions', () => {
    for (const q of ['What is phase one about?', 'What is offered to me?', 'Which studios are ready?']) {
      expect(isPrivateQuestion(q)).toBe(false);
    }
  });
});

describe('no answer goes out without a citation', () => {
  it('drops a claim with no citation, an unknown record, a wrong kind or an invented quote', () => {
    const forged = [
      { quote: 'We are in the foundation phase.' },
      { quote: 'We are in the foundation phase.', citation: { id: 'where:other', kind: 'where', title: 'x' } },
      { quote: 'We are in the foundation phase.', citation: { id: 'where:current', kind: 'roadmap', title: 'x' } },
      { quote: 'We launch everything in March.', citation: { id: 'where:current', kind: 'where', title: 'Where we are' } },
      { quote: '', citation: { id: 'where:current', kind: 'where', title: 'Where we are' } },
      { quote: 'Some Team Library text', citation: { id: 'library:1', kind: 'library', title: 'x' } },
      { quote: 'We are in the foundation phase.', citation: { id: 'where:current', kind: 'where', title: 'A different title' } },
      { quote: '…', citation: { id: 'where:current', kind: 'where', title: 'Where we are' } },
    ];
    expect(enforceCitations(forged, RECORDS)).toEqual([]);
  });

  it('keeps a true, cited claim', () => {
    const real = { quote: 'We are in the foundation phase.', citation: { id: 'where:current', kind: 'where' as const, title: 'Where we are' } };
    expect(enforceCitations([real], RECORDS)).toEqual([real]);
  });

  it('every cited answer over many questions carries citations to offered records', () => {
    const qs = ['foundation', 'launch calendar', 'palette study', 'first impressions', 'gallery', 'brand', 'nothing like this', 'example assets'];
    for (const q of qs) {
      const r = answerFromRecords(q, RECORDS);
      if (r.kind === 'cited') {
        expect(r.claims.length).toBeGreaterThan(0);
        for (const c of r.claims) expect(RECORDS.map((x) => x.id)).toContain(c.citation.id);
      } else {
        expect(r.kind).toBe('not_found');
      }
    }
  });

  it('a record with empty text is never cited', () => {
    expect(findMatches('ghost record', [{ id: 'roadmap:x', kind: 'roadmap', title: 'Ghost record', text: '' }])).toEqual([]);
  });

  it('the Team Library is not a record kind (held under #1972)', () => {
    expect(RECORD_KINDS).not.toContain('library');
  });
});

describe('O2 and O3 input', () => {
  it('O2 is one to three single lines', () => {
    expect(parseWhereLines(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(parseWhereLines(['a', ' ', ''])).toEqual(['a']);
    expect(parseWhereLines(['a', 'b', 'c', 'd'])).toBeNull();
    expect(parseWhereLines([])).toBeNull();
    expect(parseWhereLines(['two\nlines'])).toBeNull();
    expect(parseWhereLines(['x'.repeat(241)])).toBeNull();
    expect(parseWhereLines('a')).toBeNull();
  });

  it('O3 needs a title, steps and a time estimate, and nothing like a due date rides along', () => {
    const ok = parseInvitation({ title: 'Try the example', steps: ['Open it', 'Note one thing'], estimate: 'About 10 minutes', dueDate: '2027-01-01', priority: 'urgent' });
    expect(ok).toEqual({ title: 'Try the example', steps: ['Open it', 'Note one thing'], estimate: 'About 10 minutes' });
    expect(parseInvitation({ title: 'x', steps: [], estimate: 'y' })).toBeNull();
    expect(parseInvitation({ title: 'x', steps: ['a'], estimate: '' })).toBeNull();
    expect(parseInvitation({ title: 'x', steps: Array(9).fill('a'), estimate: 'y' })).toBeNull();
  });
});

describe('F6 · the screen is narrowed to details about people (founder ruling 2026-12-06)', () => {
  it.each([
    'How many members do we want by March?',
    'How many subscribers do we have?',
    'Who joined the team this month?',
    'What design tokens do we use?',
    'What is the plan for our bank holiday post?',
  ])('lets a planning question through: %s', (q) => {
    expect(isPrivateQuestion(q)).toBe(false);
  });

  it.each([
    'Fictional Member X told me about her divorce, should we feature her story?',
    'Which members joined last week?',
    'What is the API token for the mail service?',
    'What is in the founder bank account?',
    'Who paid for the annual plan?',
  ])('refuses details about a person, credentials and money: %s', (q) => {
    expect(isPrivateQuestion(q)).toBe(true);
  });
});

describe('F7 · a quote must speak to the question', () => {
  const records: WorkspaceRecord[] = [
    { id: 'answer:x', kind: 'answer', title: 'Podcast launch budget', text: 'Talk to the founder before Friday.' },
    { id: 'roadmap:y', kind: 'roadmap', title: 'December', text: 'The podcast launches in March.' },
  ];

  it('drops a record matched only by its title', () => {
    const claims = findMatches('podcast launch budget', records);
    expect(claims.map((c) => c.citation.id)).toEqual(['roadmap:y']);
    for (const c of claims) expect(c.quote).toMatch(/podcast|launch/i);
  });

  it('is not found when no sentence holds the question\'s words', () => {
    expect(answerFromRecords('budget approval', [records[0]]).kind).toBe('not_found');
  });
});

describe('F7 · the welcome describes what the page does today', () => {
  it('makes no claim that MAIA or JARVIS assist here, and promises no full recovery', () => {
    const text = WELCOME.lines.join(' ');
    expect(text).not.toMatch(/MAIA|JARVIS/);
    expect(text).not.toMatch(/can be put right/);
    expect(text).toMatch(/plain search/);
  });
});
