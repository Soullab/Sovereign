/**
 * The Develop stage: the work is present and central. Real component; no network. Not a browser run.
 * @jest-environment jsdom
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

jest.mock('@/app/writers-studio/canvas/ReadScopeControl', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/writers-studio/canvas/SettledDecisions', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/writersStudio/workKindClient', () => ({ setWorkKindClient: jest.fn(async (_w: string, k: unknown) => k) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { DevelopStage, DevelopHoldings, DevelopCompanion, WHOLE_INVITATIONS } from '@/app/dev/writers-studio-pc3-live/DevelopStage';

const sections = [
  { draftSectionId: 's1', heading: 'Harbour', body: 'Harbour\n\nMarta held the key by the harbour. It was cold.', position: 0 },
  { draftSectionId: 's2', heading: 'Salt', body: 'Salt\n\nThe nets were heavy that winter, and nothing was said of the lantern.', position: 1 },
  { draftSectionId: 's3', heading: 'Return', body: 'Return\n\nShe lost the key near the water. ' + 'She walked back slowly. '.repeat(30), position: 2 },
];
let root: Root; let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function mount(over: Record<string, unknown> = {}) {
  const props = { workTitle: 'The Long Harbour', sections, currentId: 's1', onSelect: jest.fn(), starters: ['What is Harbour doing in the book?'], onStarter: jest.fn(), onOpenWrite: jest.fn(), onMoreWays: jest.fn(), lastRead: null, plan: null, planBusy: false, planNote: null, onMakePlan: jest.fn(), onEditPlan: jest.fn(), onWorkOnStep: jest.fn(), onAskAbout: jest.fn(), ...over };
  act(() => root.render(React.createElement(DevelopStage, props as any)));
  // Everything that is not the chapter lives behind the one quiet "More" control; most tests below are about what is behind it.
  if (!(over as any).closed) act(() => q('[data-develop-more]')!.click());
  return props as any;
}
const q = (s: string) => host.querySelector<HTMLElement>(s);

test('founder walk 2026-11-09: the whole chapter is the centre, and nothing else competes with it until the writer asks', () => {
  mount({ closed: true });
  const ch = q('[data-develop-chapter="s1"]')!;
  expect(ch.textContent).toContain('Marta held the key by the harbour.');
  expect(ch.hidden).toBe(false);
  // one chapter control, Edit in Write, and one quiet More: no plan, ribbon, chips or starters on the face of the stage
  expect(q('[data-develop-plan]')).toBeNull(); expect(q('[data-develop-ribbon]')).toBeNull();
  expect(q('[data-develop-starters]')).toBeNull(); expect(q('[data-develop-threads]')).toBeNull();
  expect(host.querySelectorAll('button').length).toBe(2);
  expect((q('[data-develop-chapter-select]') as HTMLSelectElement).options.length).toBe(3);
});

test('the chapter control moves to the chosen chapter and nowhere else', () => {
  const p = mount({ closed: true });
  const sel = q('[data-develop-chapter-select]') as HTMLSelectElement;
  act(() => { sel.value = 's3'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(p.onSelect).toHaveBeenCalledWith('s3');
});

test('shared attention: selected words are offered to MAIA exactly, and only when the writer chooses; nothing is sent', () => {
  const p = mount({ closed: true });
  const ch = q('[data-develop-chapter="s1"]')!;
  const textNode = ch.querySelectorAll('p')[0]!.firstChild!.firstChild as Text;
  const range = document.createRange(); range.setStart(textNode, 0); range.setEnd(textNode, 'Marta held the key'.length);
  const s = window.getSelection()!; s.removeAllRanges(); s.addRange(range);
  act(() => { ch.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
  expect(q('[data-develop-picked]')!.textContent).toContain('Marta held the key');
  expect(p.onAskAbout).not.toHaveBeenCalled();
  act(() => q('[data-develop-ask-about]')!.click());
  expect(p.onAskAbout).toHaveBeenCalledWith('Marta held the key');
  expect(q('[data-develop-picked]')).toBeNull();
});

test('founder 2026-12-15 ("the actual creative work has disappeared"): More opens beside the chapter, never instead of it', () => {
  mount();
  expect(q('[data-develop-more-panel]')).not.toBeNull();
  expect(q('[data-develop-chapter]')!.hidden).toBe(false);
  expect(q('[data-develop-chapter]')!.textContent).toContain('Marta held the key by the harbour.');
  act(() => q('[data-develop-more]')!.click());
  expect(q('[data-develop-more-panel]')).toBeNull();
  expect(q('[data-develop-chapter]')!.hidden).toBe(false);
});

test('founder (live, 2026-11-09): More shows no truncated chapter strip and no recurring-word counts', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ draftSectionId: `c${i}`, heading: `Chapter heading number ${i + 1}`, body: `Chapter heading number ${i + 1}\n\nlife world fire nature life world fire nature.`, position: i }));
  mount({ sections: many, currentId: 'c0' });
  expect(q('[data-develop-more-panel]')).not.toBeNull();
  expect(q('[data-develop-ribbon]')).toBeNull();                 // one tiny box per chapter, truncated to "S", "El" …
  expect(q('[data-develop-threads]')).toBeNull();                // "Recurs across chapters: life 134, world 111 …"
  expect(q('[data-develop-more-panel]')!.textContent).not.toMatch(/Recurs across chapters/);
  // chapters are reached by their full names: the chapter control lists every one, untruncated
  const opts = Array.from((q('[data-develop-chapter-select]') as HTMLSelectElement).options).map((o) => o.textContent);
  expect(opts).toHaveLength(60);
  expect(opts[53]).toBe('Chapter heading number 54');
});

test('the chapters she read are shown in place from the writer’s own copy; “Go there” moves, “Read it here” expands', () => {
  const p = mount({ lastRead: [{ sectionId: 's3', label: 'Return' }, { sectionId: 's1', label: 'Harbour' }] });
  const cards = host.querySelectorAll('[data-develop-excerpt]');
  expect(cards.length).toBe(2);
  expect(q('[data-develop-excerpt="s3"]')!.textContent).toContain('She lost the key near the water.');
  expect(q('[data-develop-excerpt="s1"]')!.textContent).toContain('this chapter');
  act(() => Array.from(q('[data-develop-excerpt="s3"]')!.querySelectorAll('button')).find((b) => b.textContent === 'Go there')!.click());
  expect(p.onSelect).toHaveBeenCalledWith('s3');
  const read = Array.from(q('[data-develop-excerpt="s3"]')!.querySelectorAll('button')).find((b) => b.textContent === 'Read it here')!;
  act(() => (read as HTMLElement).click());
  expect(q('[data-develop-excerpt="s3"]')!.textContent!.length).toBeGreaterThan(400);
});

test('D10 a starter fills the composer with the writer’s own sentence; it never sends', () => {
  const p = mount();
  act(() => Array.from(host.querySelectorAll('[data-develop-starters] button')).find((b) => b.textContent?.startsWith('What is'))!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(p.onStarter).toHaveBeenCalledWith('What is Harbour doing in the book?');
});

test('no chapters read yet: no excerpt section; the work is still the centre', () => {
  mount({ lastRead: null }); expect(q('[data-develop-excerpts]')).toBeNull(); expect(q('[data-develop-chapter]')).not.toBeNull();
});

test('beside the conversation, what she read stays visible (L8), and says so honestly before the first answer', () => {
  const convo = React.createElement('div', { 'data-fake-convo': true }, 'convo');
  act(() => root.render(React.createElement(DevelopCompanion, { conversation: convo, lastRead: null, more: true } as any)));
  expect(q('[data-develop-conversation] [data-fake-convo]')).not.toBeNull();
  expect(q('[data-develop-she-read]')!.textContent).toContain('After her next answer');
  expect(q('[data-develop-she-read]')!.textContent).not.toMatch(/Nothing read/);   // a reloaded conversation must not be told she read nothing
  act(() => root.render(React.createElement(DevelopCompanion, { conversation: convo, lastRead: [{ sectionId: 's1', label: 'Harbour' }, { sectionId: 's3', label: 'Return' }] } as any)));
  expect(q('[data-develop-she-read]')!.textContent).toContain('Harbour · Return');
});

test('behind More: the book’s kind is asked, never guessed', () => {
  act(() => root.render(React.createElement(DevelopHoldings, { manuscriptId: 'm', workId: 'w', kind: null, onKind: jest.fn() } as any)));
  expect(q('[data-develop-kind]')!.textContent).toContain('What kind of book is this?');
});

const step = (id: string, over: Record<string, unknown> = {}) => ({ id, chapterId: 's2', anchor: 'nothing was said of the lantern', direction: 'Bring the lantern back in Return.', why: 'It pays off an earlier silence.', status: 'open', ...over });
const planOf = (steps: unknown[]) => ({ plan: { id: 'p1', summary: 'Connect Return to Salt.', ask: 'connect Return to Salt', steps, basis: [] } as any, staleStepIds: [] as string[] });

test('M4 a plan is asked for in the writer’s own words, and never sends itself', () => {
  const p = mount();
  act(() => q('[data-develop-plan-start]')!.click());
  const input = q('#develop-plan-ask') as HTMLInputElement;
  const make = Array.from(host.querySelectorAll('[data-develop-plan] button')).find((b) => /Make a plan/.test(b.textContent ?? '')) as HTMLButtonElement;
  expect(make.disabled).toBe(true);                       // empty ask: nothing to send
  expect(p.onMakePlan).not.toHaveBeenCalled();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => { set.call(input, 'connect Return to Salt'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  act(() => (Array.from(host.querySelectorAll('[data-develop-plan] button')).find((b) => /Make a plan/.test(b.textContent ?? '')) as HTMLElement).click());
  expect(p.onMakePlan).toHaveBeenCalledWith('connect Return to Salt');
});

test('M4 a step shows the writer’s manuscript passage as its anchor, in the writer’s own words, and says nothing changes the work', () => {
  mount({ plan: planOf([step('a')]) });
  const el = q('[data-develop-plan-step="a"]')!;
  expect(el.textContent).toContain('nothing was said of the lantern');
  expect(el.textContent).toContain('Bring the lantern back in Return.');
  expect(q('[data-develop-plan]')!.textContent).toMatch(/Nothing here changes your work/);
});

test('M4 editing a step sends only wording, status, or removal; the anchor has no control at all', () => {
  const p = mount({ plan: planOf([step('a')]) });
  const sel = q('[data-develop-plan-step="a"] select') as HTMLSelectElement;
  const setSel = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
  act(() => { setSel.call(sel, 'working'); sel.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(p.onEditPlan).toHaveBeenCalledWith([{ id: 'a', status: 'working' }]);
  const rm = Array.from(host.querySelectorAll('[data-develop-plan-step="a"] button')).find((b) => b.textContent === 'Remove') as HTMLElement;
  act(() => rm.click());
  expect(p.onEditPlan).toHaveBeenLastCalledWith([{ id: 'a', remove: true }]);
  const editable = host.querySelectorAll('[data-develop-plan-step="a"] textarea, [data-develop-plan-step="a"] input');
  expect(editable.length).toBe(1);                         // the direction only
});

test('M4 a step whose chapter has changed says so, and the unchanged one does not', () => {
  mount({ plan: { ...planOf([step('a'), step('b', { chapterId: 's3', anchor: 'She lost the key' })]), staleStepIds: ['b'] } });
  expect(q('[data-develop-plan-step="a"]')!.textContent).not.toMatch(/has changed since the plan was made/);
  expect(q('[data-develop-plan-step="b"]')!.textContent).toMatch(/has changed since the plan was made/);
});

test('M4 a plan with no grounded step says so plainly instead of inventing one', () => {
  mount({ plan: planOf([]) });
  expect(q('[data-develop-plan]')!.textContent).toMatch(/could not ground a step in your text/);
});

test('M4b “Work on this passage” hands over the step id only; it changes nothing by itself', () => {
  const p = mount({ plan: planOf([step('a')]) });
  const b = q('[data-develop-plan-work="a"]') as HTMLElement;
  expect(b.textContent).toBe('Work on this passage');
  act(() => b.click());
  expect(p.onWorkOnStep).toHaveBeenCalledWith('a');
  expect(p.onEditPlan).not.toHaveBeenCalled();             // the stage itself edits nothing
});

test('M4c applied and resolved stay separate: an applied change is shown as an event, and the step is not called resolved', () => {
  mount({ plan: { ...planOf([step('a', { status: 'working' })]), events: { a: { state: 'applied', at: '2026-11-09T10:00:00Z', applications: 1 } } } });
  const el = q('[data-develop-plan-step="a"]')!;
  expect(q('[data-develop-plan-event="applied"]')!.textContent).toMatch(/applied a change here in the passage desk/);
  expect(el.textContent).toMatch(/Whether that resolves the step is yours to say/);
  expect((el.querySelector('select') as HTMLSelectElement).value).toBe('working');
});

test('M4c an undone change reads as undone; a resolved step with no edit shows no event at all', () => {
  mount({ plan: { ...planOf([step('a'), step('b', { status: 'done' })]), events: { a: { state: 'undone', at: '2026-11-09T10:00:00Z', applications: 1 } } } });
  expect(q('[data-develop-plan-step="a"]')!.textContent).toMatch(/then undid it/);
  expect(q('[data-develop-plan-step="b"] [data-develop-plan-event]')).toBeNull();
  expect(Array.from((q('[data-develop-plan-step="b"] select') as HTMLSelectElement).options).find((o) => o.selected)!.textContent).toBe('Resolved');
});

test('M4c a step MAIA cannot verify says so', () => {
  mount({ plan: { ...planOf([step('a')]), unverifiedStepIds: ['a'] } });
  expect(q('[data-develop-plan-step="a"]')!.textContent).toMatch(/can’t confirm this chapter is the one MAIA read/);
});

test('a plan made from part of a long book says which chapters it did not read', () => {
  mount({ plan: { ...planOf([step('a')]), coverage: { read: 40, total: 45, notRead: ['C41', 'C42', 'C43', 'C44', 'C45', 'C46', 'C47'] } } });
  expect(q('[data-develop-plan-coverage]')!.textContent).toMatch(/from 40 of your 45 chapters.*C41; C42; C43; C44; C45; C46, and 1 more/);
});
test('a plan that read every chapter shows no coverage note', () => {
  mount({ plan: { ...planOf([step('a')]), coverage: { read: 3, total: 3, notRead: [] } } });
  expect(q('[data-develop-plan-coverage]')).toBeNull();
});

test('MAIA’s “show” offer, clicked, opens More at that place', () => {
  const p = mount({ closed: true });
  expect(q('[data-develop-more-panel]')).toBeNull();
  act(() => root.render(React.createElement(DevelopStage, { ...p, openAt: { place: 'plan', n: 1 } } as any)));
  expect(q('[data-develop-more-panel]')).not.toBeNull();
  expect(q('[data-develop-place="plan"]')).not.toBeNull();
});

test('founder (2026-11-09): the chapter control shows the confirmed structure, indented by level; unknown levels stay flat', () => {
  const book = [
    { draftSectionId: 'p3', heading: 'Part Three — The Spiral', body: 'x', position: 0, headingDepth: 1 },
    { draftSectionId: 'c10', heading: 'Chapter 10: The Living Spiral', body: 'x', position: 1, headingDepth: 2 },
    { draftSectionId: 's1', heading: 'I. The Living Spiral', body: 'x', position: 2, headingDepth: 3 },
    { draftSectionId: 'u', heading: 'Gathering the Fire', body: 'x', position: 3, headingDepth: null },
  ];
  mount({ sections: book, currentId: 'c10', closed: true });
  const opts = Array.from((q('[data-develop-chapter-select]') as HTMLSelectElement).options).map((o) => o.textContent);
  const NB = '\u00A0\u00A0\u00A0\u00A0';
  expect(opts).toEqual(['PART THREE — THE SPIRAL', `${NB}Chapter 10: The Living Spiral`, `${NB}${NB}I. The Living Spiral`, 'Gathering the Fire']);
  expect(opts.some((o) => /^\d+ · /.test(o ?? ''))).toBe(false);          // no flat running numbers
});

describe('density View on the stage (spec §10-§11, B3)', () => {
  test('the View control shows the writer’s current view by name and changes only presentation', () => {
    const onView = jest.fn();
    const p = mount({ view: 'focused', onView }); // behind More in Quiet (founder 2026-12-14)
    const sel = q('[data-develop-view] select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Quiet', 'Balanced', 'All tools']);
    expect(sel.getAttribute('aria-label')).toContain('View: Quiet');
    act(() => { sel.value = 'full'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(onView).toHaveBeenCalledWith('full');
    expect(p.onStarter).not.toHaveBeenCalled(); expect(p.onMakePlan).not.toHaveBeenCalled();
  });

  test('Quiet (founder 2026-12-15): the whole Work is the face; the chapter and passage are one step in; tools one quiet step away', () => {
    const p = mount({ closed: true, view: 'focused', onView: jest.fn() });
    expect(q('[data-develop-whole]')).not.toBeNull();
    expect(q('[data-develop-whole-section="s1"]')!.getAttribute('data-here')).toBe('true');
    expect(q('[data-develop-plan]')).toBeNull();
    expect(q('[data-develop-view]')).toBeNull();
    expect(q('[data-develop-ways]')).toBeNull();
    expect(q('[data-develop-edit-in-write]')).toBeNull();
    expect(q('[data-develop-more]')!.textContent).toBe('Tools');
    // nothing selected and no passage held: Passage waits
    expect((q('[data-develop-scale="passage"]') as HTMLButtonElement).disabled).toBe(true);
    // an invitation is the writer's own sentence to send: it is placed, never sent
    act(() => (q('[data-develop-invitations="whole"] button') as HTMLButtonElement).click());
    expect(p.onStarter).toHaveBeenCalledWith('What is the deeper significance of this story?');
    // one step in: the chapter, in the writer's own words
    act(() => q('[data-develop-whole-section="s2"] button')!.click());
    expect(p.onSelect).toHaveBeenCalledWith('s2');
    expect(q('[data-develop-scale="chapter"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-develop-whole]')).toBeNull();
  });

  test('All tools: the plan and starters are open beside the chapter, not instead of it (falsifier a)', () => {
    mount({ closed: true, view: 'full', onView: jest.fn() });
    expect(q('[data-develop-chapter="s1"]')!.hidden).toBe(false);
    expect(q('[data-develop-more-panel]')!.getAttribute('data-develop-panel-open')).toBe('all-tools');
    expect(q('[data-develop-plan]')).not.toBeNull();
    expect(q('[data-develop-more]')).toBeNull();
  });

  test('every control reachable in All tools is reachable from Quiet within one step (falsifier a)', () => {
    const names = (root: HTMLElement) => [...root.querySelectorAll('button, select, textarea, input')].filter((el) => !el.closest('[data-develop-whole]'))
      .map((el) => el.getAttribute('data-develop-plan-start') ?? el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '')
      /* layout controls, not capabilities: More / Back to the chapter, and the All-tools fold (founder 2026-11-12, resizable tools) */
      /* navigation and invitations in Quiet's studio view are ways in, not capabilities All tools lacks */
      .filter((n) => n && !WHOLE_INVITATIONS.includes(n))
      .filter((n) => n && n !== 'More' && n !== 'Back to the chapter' && n !== 'Hide tools' && n !== 'Show tools' && !n.startsWith('View:')).sort();
    mount({ closed: true, view: 'full', onView: jest.fn() });
    const all = names(host);
    act(() => root.unmount()); host.remove(); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    mount({ view: 'focused', onView: jest.fn() }); // opens More once
    expect(names(host)).toEqual(all);
  });

  test('without a View setting supplied, the stage is exactly as before', () => {
    mount({ closed: true });
    expect(q('[data-develop-view]')).toBeNull();
    expect(host.querySelectorAll('button').length).toBe(2);
  });
});
