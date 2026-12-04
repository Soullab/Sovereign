/** @jest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import EditorialDancePanel from '@/app/dev/writers-studio-pc3-live/EditorialDancePanel';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const maiaVersion = {
  id: 'v1',
  author: 'maia' as const,
  wording: 'A cleaner turn.',
  supersedes: null,
  rationale: 'Editorial purpose: Clearer turn\nReduce repeated explanation while preserving the image.',
};

const memberVersion = {
  id: 'v2',
  author: 'member' as const,
  wording: 'My cleaner turn.',
  supersedes: 'v1',
  rationale: 'Editorial purpose: My version',
};

function thread(versions = [maiaVersion] as any[]) {
  return {
    threadId: 't1',
    chainId: 'c1',
    targetSectionId: 's1',
    sectionLabel: 'Threshold',
    locusText: 'Original words.',
    legacyLocus: false,
    turns: [
      { turnIndex: 0, speaker: 'maia' as const, body: 'I would keep the movement and make the turn cleaner.', at: '2026-09-28T10:00:00Z' },
    ],
    versions,
    headVersionId: versions[versions.length - 1]?.id ?? null,
    application: null,
  };
}

test('writer shapes MAIA wording, discusses it, reviews exact text, saves member version, then Apply becomes reachable', async () => {
  const onSend = jest.fn();
  const onSaveMember = jest.fn(async () => true);
  const onApply = jest.fn();
  const onUndo = jest.fn();
  const onSelectVersion = jest.fn();
  const onKeep = jest.fn();
  const onDepth = jest.fn();

  let props: any = {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: thread(),
    version: maiaVersion,
    lastMaiaTurn: thread().turns[0],
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(),
    onSelectVersion,
    onSend,
    onSaveMember,
    onApply,
    onUndo,
    onKeep,
    onDepth,
  };

  const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
  draw();

  const button = (text: string) =>
    Array.from(container.querySelectorAll('button')).find((b) => b.textContent === text)!;

  const editor = container.querySelector('textarea[aria-label="Edit your working version"]') as HTMLTextAreaElement;
  expect(editor.value).toBe('A cleaner turn.');
  expect(button('Apply my version').disabled).toBe(true);

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      .call(editor, 'My cleaner turn.');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const talk = container.querySelector('input[aria-label="Tell MAIA how you want to shape this version"]') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      .call(talk, 'Keep my cadence but trust the image more.');
    talk.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => button('Talk it through').click());
  expect(onSend).toHaveBeenCalled();
  expect(onSend.mock.calls.at(-1)?.[0]).toContain('My working revision (not applied):\nMy cleaner turn.');
  expect(onSend.mock.calls.at(-1)?.[0]).toContain('Do not silently restore your earlier proposal.');

  act(() => button('Read my version in context').click());
  expect(container.querySelector('.p4r1-dance-context')?.textContent).toContain('My cleaner turn.');
  expect(button('Apply my version').disabled).toBe(true);

  await act(async () => button('Save my version').click());
  expect(onSaveMember).toHaveBeenCalledWith({
    threadId: 't1',
    sectionId: 's1',
    supersedes: 'v1',
    text: 'My cleaner turn.',
    purpose: 'Clearer turn',
  });

  props = {
    ...props,
    thread: thread([maiaVersion, memberVersion]),
    version: memberVersion,
  };
  draw();

  expect((container.querySelector('textarea[aria-label="Edit your working version"]') as HTMLTextAreaElement).value)
    .toBe('My cleaner turn.');
  expect(button('Apply my version').disabled).toBe(false);

  act(() => button('Apply my version').click());
  expect(onApply).toHaveBeenCalledTimes(1);

  props = { ...props, appliedVersionId: 'v2', thread: { ...props.thread,
    application: { authorizationId: 'a1', versionId: 'v2', resultingVersion: 2, undone: false, canUndo: true } } };
  draw();
  expect(button('Undo this change')).toBeTruthy();
  act(() => button('Undo this change').click());
  expect(onUndo).toHaveBeenCalledTimes(1);
});

test('creative direction buttons request real proposal turns instead of fabricating local versions', () => {
  const onSend = jest.fn();
  const props: any = {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: thread(),
    version: maiaVersion,
    lastMaiaTurn: thread().turns[0],
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(),
    onSelectVersion: jest.fn(),
    onSend,
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onUndo: jest.fn(),
    onKeep: jest.fn(),
    onDepth: jest.fn(),
  };

  act(() => root.render(React.createElement(EditorialDancePanel, props)));
  const direction = Array.from(container.querySelectorAll('button'))
    .find((b) => b.textContent === 'Preserve and deepen')!;
  act(() => direction.click());

  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onSend.mock.calls[0][0]).toContain('Direction I want to explore: Preserve and deepen');
  expect(onSend.mock.calls[0][0]).toContain('Nothing is to be applied automatically.');
  expect(onSend.mock.calls[0][1]).toEqual({ proposalPolicy: 'allow', proposalRequested: true });
});


test('near-duplicate stored MAIA versions are not presented as separate creative directions', () => {
  const duplicatePurpose = {
    id: 'v1b',
    author: 'maia' as const,
    wording: 'A slightly different cleaner turn.',
    supersedes: 'v1',
    rationale: 'Editorial purpose: Clearer turn\nA second attempt at the same purpose.',
  };
  const duplicateWording = {
    id: 'v1c',
    author: 'maia' as const,
    wording: 'Let the image arrive before the explanation.',
    supersedes: 'v1b',
    rationale: 'Editorial purpose: Another label',
  };
  const genuinelyDifferent = {
    id: 'v3',
    author: 'maia' as const,
    wording: 'Let the image arrive before the explanation.',
    supersedes: 'v1c',
    rationale: 'Editorial purpose: More embodied\nBring the felt image forward.',
  };
  const realThread = thread([maiaVersion, duplicatePurpose, duplicateWording, genuinelyDifferent]);

  act(() => root.render(React.createElement(EditorialDancePanel, {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: realThread,
    version: genuinelyDifferent,
    lastMaiaTurn: realThread.turns[0],
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(),
    onSelectVersion: jest.fn(),
    onSend: jest.fn(),
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onUndo: jest.fn(),
    onKeep: jest.fn(),
    onDepth: jest.fn(),
  } as any)));

  const options = Array.from(container.querySelectorAll('.p4r1-dance-options > button'));
  const text = options.map((button) => button.textContent ?? '').join(' | ');
  expect(text.match(/Clearer turn/g)?.length ?? 0).toBeLessThanOrEqual(1);
  expect(text).toContain('More embodied');
  expect(options.length).toBe(2);
});


test('empty editorial room offers three starters as real MAIA acts (step 4)', () => {
  const onSend = jest.fn();
  const onDepth = jest.fn();
  act(() => root.render(React.createElement(EditorialDancePanel, {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: null,
    version: null,
    lastMaiaTurn: null,
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(),
    onSelectVersion: jest.fn(),
    onSend,
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onUndo: jest.fn(),
    onKeep: jest.fn(),
    onDepth,
  } as any)));

  const button = (text: string) =>
    Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

  // Step 4 (fewer doors): exactly three starters; examples, ideas and a deeper look are asked for in the box.
  const starters = Array.from(container.querySelectorAll('.p4r1-dance-start-actions > button')).map((b) => b.querySelector('b')?.textContent);
  expect(starters).toEqual(['Discuss what’s happening', 'Show edit options', 'Teach me about the writing']);
  expect(container.textContent).not.toContain('Show me examples');
  expect(container.textContent).not.toContain('Give me ideas');
  expect(container.querySelector('textarea[aria-label="What do you want to do with this passage?"]')!.getAttribute('placeholder'))
    .toContain('examples, ideas, a deeper look, or to teach you more');

  act(() => button('Discuss what’s happening').click());
  expect(onSend.mock.calls.at(-1)?.[1]).toEqual({ proposalPolicy: 'reply_only', passageAct: 'discuss' });

  act(() => button('Teach me about the writing').click());
  // F1 (founder, 2026-11-02): the writer's turn is the button's words; the
  // conversational teaching shape is added server-side from the anchor.
  expect(onSend.mock.calls.at(-1)?.[1]).toEqual({ proposalPolicy: 'reply_only', teachingAnchor: 'passage' });
  expect(onSend.mock.calls.at(-1)?.[0]).toBe('Teach me about the writing in this passage.');
  expect(onSend.mock.calls.at(-1)?.[0]).not.toContain('as a conversation rather than a lesson');

  act(() => button('Show edit options').click());
  expect(onSend.mock.calls.at(-1)?.[1]).toEqual({ proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise' });
  expect(onSend.mock.calls.at(-1)?.[0]).toBe('Show me edit options for this passage.');
});


test('empty editorial room requires an explicit live privacy posture before MAIA can act', () => {
  const postureOnSend = jest.fn();
  const onChooseSessionPosture = jest.fn();
  act(() => root.render(React.createElement(EditorialDancePanel, {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: null,
    version: null,
    lastMaiaTurn: null,
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: false, reason: 'no_live_settings' },
    onChooseSessionPosture,
    onSelectVersion: jest.fn(),
    onSend: postureOnSend,
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onUndo: jest.fn(),
    onKeep: jest.fn(),
    onDepth: jest.fn(),
  } as any)));

  expect(container.textContent).toContain('How would you like me to hold this conversation?');
  const examples = Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent?.includes('Discuss what’s happening')) as HTMLButtonElement;
  // The card answers the click by pointing at the posture; MAIA still cannot act.
  act(() => examples.click());
  expect(postureOnSend).not.toHaveBeenCalled();
  expect(container.querySelector('[data-posture-nudge]')).not.toBeNull();

  const ordinary = Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === 'Ordinary')!;
  const sanctuary = Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === 'Sanctuary')!;
  act(() => ordinary.click());
  act(() => sanctuary.click());
  expect(onChooseSessionPosture).toHaveBeenNthCalledWith(1, false);
  expect(onChooseSessionPosture).toHaveBeenNthCalledWith(2, true);
});

test('a MAIA response without a proposal stays visible and keeps exploration actionable', () => {
  const onSend = jest.fn();
  const responseOnlyThread = {
    threadId: 't-response',
    chainId: 'c-response',
    targetSectionId: 's1',
    sectionLabel: 'Threshold',
    locusText: 'Original words.',
    legacyLocus: false,
    turns: [
      { turnIndex: 0, speaker: 'author' as const, body: 'Help me understand this passage.', at: '2026-09-28T10:00:00Z' },
      { turnIndex: 1, speaker: 'maia' as const, body: 'The passage turns from explanation toward image. I would stay with that movement before deciding whether anything needs changing.', at: '2026-09-28T10:00:01Z' },
    ],
    versions: [],
    headVersionId: null,
    application: null,
  };

  act(() => root.render(React.createElement(EditorialDancePanel, {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: responseOnlyThread,
    version: null,
    lastMaiaTurn: responseOnlyThread.turns[1],
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(),
    onSelectVersion: jest.fn(),
    onSend,
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onUndo: jest.fn(),
    onKeep: jest.fn(),
    onDepth: jest.fn(),
  } as any)));

  expect(container.querySelector('.p4r1-dance-response')?.textContent)
    .toContain('The passage turns from explanation toward image.');
  expect(container.textContent).toContain('Continue from here');
  // Step 4: the follow-up row is Show revision options and Teach me more; the rest is said in the box.
  const row = Array.from(container.querySelectorAll('.p4r1-dance-followup-actions > button')).map((b) => b.textContent);
  expect(row).toEqual(['Show revision options', 'Teach me more']);
  expect(container.querySelector('.p4r1-dance-start-actions')).toBeNull();
  expect(container.textContent).not.toContain('Apply my version');

  const followup = (text: string) =>
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent === text)!;

  act(() => followup('Teach me more').click());
  // It continues the conversation (the 'continue' shape, server-side), and the
  // writer's turn is only the button's words (F1).
  expect(onSend.mock.calls.at(-1)?.[1]).toEqual({ proposalPolicy: 'reply_only', teachingAnchor: 'continue' });
  expect(onSend.mock.calls.at(-1)?.[0]).toBe('Teach me more.');

  act(() => followup('Show revision options').click());
  expect(onSend.mock.calls.at(-1)?.[1]).toEqual({ proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise-after-talk' });
  expect(onSend.mock.calls.at(-1)?.[0]).toBe('Show me revision options, from what we’ve discussed.');
});

test('a card chosen before the privacy posture is answered points at the posture and sends nothing', () => {
  const onSend = jest.fn();
  const onChooseSessionPosture = jest.fn();
  let props: any = {
    manuscriptTitle: 'Threshold',
    currentText: 'Original words.',
    sectionBody: 'Before.\n\nOriginal words.\n\nAfter.',
    thread: null,
    version: null,
    lastMaiaTurn: null,
    appliedVersionId: null,
    busy: false,
    message: null,
    undoMessage: null,
    sessionPosture: { resolved: false, sanctuary: false },
    onChooseSessionPosture,
    onSelectVersion: jest.fn(),
    onSend,
    onSaveMember: jest.fn(async () => true),
    onApply: jest.fn(),
    onKeep: jest.fn(),
    onDepth: jest.fn(),
  };
  const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
  draw();

  const card = (title: string) => Array.from(container.querySelectorAll('.p4r1-dance-start-actions button'))
    .find((b) => b.querySelector('b')?.textContent === title) as HTMLButtonElement;

  expect(card('Discuss what’s happening').disabled).toBe(false);
  expect(container.querySelector('[data-posture-nudge]')).toBeNull();

  act(() => card('Discuss what’s happening').click());
  expect(onSend).not.toHaveBeenCalled();
  expect(onChooseSessionPosture).not.toHaveBeenCalled();
  expect(container.querySelector('[data-posture-nudge]')?.textContent).toContain('Choose Ordinary or Sanctuary first');

  props = { ...props, sessionPosture: { resolved: true, sanctuary: false } };
  draw();
  expect(container.querySelector('[data-posture-nudge]')).toBeNull();
  // The act the writer asked for continues once the posture is answered.
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onSend.mock.calls[0][0]).toBe('Let’s talk about what’s happening in this passage.');
  act(() => card('Discuss what’s happening').click());
  expect(onSend).toHaveBeenCalledTimes(2);
});

test('in Sanctuary a card still sends nothing and says how to continue', () => {
  const onSend = jest.fn();
  const props: any = {
    manuscriptTitle: 'Threshold', currentText: 'Original words.', sectionBody: 'Original words.',
    thread: null, version: null, lastMaiaTurn: null, appliedVersionId: null, busy: false,
    message: null, undoMessage: null, sessionPosture: { resolved: true, sanctuary: true },
    onChooseSessionPosture: jest.fn(), onSelectVersion: jest.fn(), onSend,
    onSaveMember: jest.fn(async () => true), onApply: jest.fn(), onKeep: jest.fn(), onDepth: jest.fn(),
  };
  act(() => root.render(React.createElement(EditorialDancePanel, props)));
  const first = container.querySelector('.p4r1-dance-start-actions button') as HTMLButtonElement;
  act(() => first.click());
  expect(onSend).not.toHaveBeenCalled();
  expect(container.querySelector('[data-posture-nudge]')?.textContent).toContain('Switch to Ordinary');
});

test('without a MAIA relationship for the Work, cards point at beginning one and send nothing', () => {
  const onSend = jest.fn();
  const onBegin = jest.fn();
  let props: any = {
    manuscriptTitle: 'Threshold', currentText: 'Original words.', sectionBody: 'Original words.',
    thread: null, version: null, lastMaiaTurn: null, appliedVersionId: null, busy: false,
    message: null, undoMessage: null, sessionPosture: { resolved: true, sanctuary: false },
    onChooseSessionPosture: jest.fn(), onSelectVersion: jest.fn(), onSend,
    onSaveMember: jest.fn(async () => true), onApply: jest.fn(), onKeep: jest.fn(), onDepth: jest.fn(),
    maiaRelationship: { active: false, busy: false, choices: [], message: null, onBegin, onChoose: jest.fn() },
  };
  const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
  draw();

  expect(container.querySelector('[data-relationship-gate]')).not.toBeNull();
  const first = container.querySelector('.p4r1-dance-start-actions button') as HTMLButtonElement;
  act(() => first.click());
  expect(onSend).not.toHaveBeenCalled();
  expect(onBegin).not.toHaveBeenCalled();
  expect(container.querySelector('[data-relationship-nudge]')?.textContent).toContain('I haven’t sent anything');

  const begin = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Start with MAIA')!;
  act(() => begin.click());
  expect(onBegin).toHaveBeenCalledTimes(1);

  props = { ...props, maiaRelationship: { ...props.maiaRelationship, active: true } };
  draw();
  expect(container.querySelector('[data-relationship-gate]')).toBeNull();
  // The act chosen before the relationship began continues by itself, once.
  expect(onSend).toHaveBeenCalledTimes(1);
  act(() => (container.querySelector('.p4r1-dance-start-actions button') as HTMLButtonElement).click());
  expect(onSend).toHaveBeenCalledTimes(2);
});

describe('an act chosen at a gate continues once the writer has answered (founder, 2026-11-01)', () => {
  const base = (over: Record<string, unknown> = {}): any => ({
    manuscriptTitle: 'Threshold', currentText: 'Original words.', sectionBody: 'Original words.',
    thread: null, version: null, lastMaiaTurn: null, appliedVersionId: null, busy: false,
    message: null, undoMessage: null, sessionPosture: { resolved: false, sanctuary: false },
    onChooseSessionPosture: jest.fn(), onSelectVersion: jest.fn(), onSend: jest.fn(),
    onSaveMember: jest.fn(async () => true), onApply: jest.fn(), onKeep: jest.fn(), onDepth: jest.fn(),
    maiaRelationship: { active: false, busy: false, choices: [], message: null, onBegin: jest.fn(), onChoose: jest.fn() },
    ...over,
  });
  const card = (title: string) => Array.from(container.querySelectorAll('.p4r1-dance-start-actions button'))
    .find((b) => b.querySelector('b')?.textContent === title) as HTMLButtonElement;
  const held = () => container.querySelector('[data-held-act]');

  it('holds Teach me through both gates and sends it exactly once after both are answered', () => {
    let props = base();
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    act(() => card('Teach me about the writing').click());
    expect(props.onSend).not.toHaveBeenCalled();
    expect(held()?.textContent).toContain('I’ll continue with “Teach me about the writing”');

    props = { ...props, sessionPosture: { resolved: true, sanctuary: false } };
    draw();
    expect(props.onSend).not.toHaveBeenCalled(); // the relationship gate still holds it
    expect(props.maiaRelationship.onBegin).not.toHaveBeenCalled();
    expect(held()).not.toBeNull();

    props = { ...props, maiaRelationship: { ...props.maiaRelationship, active: true } };
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
    expect(props.onSend.mock.calls[0][0]).toContain('Teach me about the writing in this passage');
    expect(props.onSend.mock.calls[0][1]).toEqual({ proposalPolicy: 'reply_only', teachingAnchor: 'passage' });
    expect(props.onDepth).toHaveBeenCalledWith('learning');
    expect(held()).toBeNull();

    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('sends nothing after “Don’t continue”', () => {
    let props = base();
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    act(() => card('Teach me about the writing').click());
    const cancel = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Don’t continue')!;
    act(() => cancel.click());
    expect(held()).toBeNull();
    props = { ...props, sessionPosture: { resolved: true, sanctuary: false }, maiaRelationship: { ...props.maiaRelationship, active: true } };
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('never continues under Sanctuary', () => {
    let props = base({ maiaRelationship: undefined });
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    act(() => card('Teach me about the writing').click());
    props = { ...props, sessionPosture: { resolved: true, sanctuary: true } };
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('waits while MAIA is busy, then continues', () => {
    let props = base({ maiaRelationship: undefined });
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    act(() => card('Teach me about the writing').click());
    props = { ...props, sessionPosture: { resolved: true, sanctuary: false }, busy: true };
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
    props = { ...props, busy: false };
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  /* Re-walk 2026-12-01 + independent review: a request made while MAIA is mid-reply is held by the Write view. Here, on the
     REAL panel: it is not sent while she is busy, the writer is told and can call it back, and it goes exactly once after. */
  const heldBusy = () => container.querySelector('[data-held-while-busy]');
  const busyRequest = (key: number) => base({
    sessionPosture: { resolved: true, sanctuary: false },
    maiaRelationship: undefined,
    busy: true,
    requestedAct: { key, label: 'Show me an edit', prompt: 'Suggest an edit for this exact passage.', options: { proposalPolicy: 'allow', proposalRequested: true } },
    onRequestedActTaken: jest.fn(),
  });

  it('a request that arrives while MAIA is busy is not sent, says it will continue, and goes exactly once when she is free', () => {
    let props = busyRequest(21);
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
    expect(heldBusy()?.textContent).toContain('As soon as I’m free, I’ll continue with “Show me an edit”.');
    props = { ...props, requestedAct: null, busy: false };
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
    expect(heldBusy()).toBeNull();
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('“Don’t continue” on a request held while MAIA is busy cancels it: nothing is sent when she is free', () => {
    let props = busyRequest(22);
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    act(() => (container.querySelector('[data-held-while-busy-cancel]') as HTMLButtonElement).click());
    expect(heldBusy()).toBeNull();
    props = { ...props, requestedAct: null, busy: false };
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('a request held while busy never goes under Sanctuary, and the busy notice gives way to the gate', () => {
    let props = busyRequest(23);
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    props = { ...props, requestedAct: null, busy: false, sessionPosture: { resolved: true, sanctuary: true } };
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
    expect(heldBusy()).toBeNull();
  });

  it('runs a request from the Write menu at once when the gates are already answered, and only once', () => {
    const onRequestedActTaken = jest.fn();
    let props = base({
      sessionPosture: { resolved: true, sanctuary: false },
      maiaRelationship: undefined,
      requestedAct: { key: 7, label: 'Teach me about this', prompt: 'Teach me about the writing in this exact passage.', depth: 'learning', options: { proposalPolicy: 'reply_only' } },
      onRequestedActTaken,
    });
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
    expect(onRequestedActTaken).toHaveBeenCalledTimes(1);
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('holds a request from the Write menu at the gates and continues once they are answered', () => {
    let props = base({
      requestedAct: { key: 8, label: 'Teach me about this', prompt: 'Teach me about the writing in this exact passage.', depth: 'learning', options: { proposalPolicy: 'reply_only' } },
      onRequestedActTaken: jest.fn(),
    });
    const draw = () => act(() => root.render(React.createElement(EditorialDancePanel, props)));
    draw();
    expect(props.onSend).not.toHaveBeenCalled();
    expect(held()?.textContent).toContain('“Teach me about this”');
    props = { ...props, requestedAct: null, sessionPosture: { resolved: true, sanctuary: false }, maiaRelationship: { ...props.maiaRelationship, active: true } };
    draw();
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });
});
