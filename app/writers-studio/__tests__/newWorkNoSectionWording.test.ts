/**
 * Founder ruling 2026-12-14: a new Work speaks of no chapters or sections. One piece with no heading of the
 * writer's own is just the page; real headings and several pieces keep their names.
 */
import { projectPc3LiveWrite } from '@/app/writers-studio/full-redesign/liveWriteAdapter';

const piece = (id: string, position: number, heading: string | null) => ({
  draftSectionId: id, sourceSectionId: null, position, heading, headingDepth: heading ? 1 : null,
  headingSignal: null, body: '', editable: true,
});
const project = (sections: ReturnType<typeof piece>[], names?: Parameters<typeof projectPc3LiveWrite>[0]['names']) =>
  projectPc3LiveWrite({
    sections: sections as never, activeId: sections[0]!.draftSectionId, bodyOf: () => '', statusOf: () => 'saved' as never,
    workTitle: null, manuscriptTitle: null, ...(names ? { names } : {}),
  })!;

describe('a new Work speaks of no sections', () => {
  test('a single unheaded piece has no page heading and no move either way', () => {
    const v = project([piece('a', 0, null)]);
    expect(v.data.title).toBe('');
    expect(v.data.place).toBe('');
    expect(v.previousId).toBeNull();
    expect(v.nextId).toBeNull();
  });
  test("the writer's own heading still shows", () => {
    expect(project([piece('a', 0, 'The Salt Road')]).data.title).toBe('The Salt Road');
  });
  test('with several pieces, an unheaded one keeps its place name', () => {
    expect(project([piece('a', 0, null), piece('b', 1, null)]).data.title).toBe('Section 1');
  });
  test("a Studio program's own name for its only place still shows", () => {
    const v = project([piece('a', 0, null)], { heading: 'Your essay', unheaded: () => 'Your draft' });
    expect(v.data.title).toBe('Your draft');
  });
});
