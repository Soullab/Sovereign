import { placeNow, plainRequest, tellable, wordsAt } from '@/app/dev/writers-studio-pc3-live/notebookSelection';

const BODY = 'At the thirteenth I stopped. The thirteenth had a coat on it.\n\nI stopped. I stopped.\n\nHe said “🌊 wait.” Then at the thirteenth he left.';

describe('the passage the writer marked', () => {
  it('is kept by place, so the second of two repeats is the second', () => {
    const at = BODY.lastIndexOf('the thirteenth');
    const words = wordsAt(BODY, at, at + 'the thirteenth'.length)!;
    const kept = tellable(BODY, words)!;
    expect(kept.text).toBe('Then at the thirteenth he left.');
    expect(Array.from(BODY).slice(kept.start, kept.end).join('')).toBe(kept.text);
  });
  it('is left exactly as marked when it appears once', () => {
    const at = BODY.indexOf('had a coat');
    const words = wordsAt(BODY, at, at + 10)!;
    expect(tellable(BODY, words)).toEqual(words);
  });
  it('widens to the paragraph when the sentence itself repeats', () => {
    const at = BODY.indexOf('I stopped. I stopped.');
    expect(tellable(BODY, wordsAt(BODY, at, at + 10)!)!.text).toBe('I stopped. I stopped.');
  });
  it('is refused, never guessed, when nothing around it tells the two apart', () => {
    const twin = 'Come home.\n\nCome home.';
    expect(tellable(twin, wordsAt(twin, 0, 4)!)).toBeNull();
  });
  it('does not include the blank space dragged over around it', () => {
    expect(wordsAt('a  word  b', 1, 9)).toEqual({ start: 3, end: 7, text: 'word' });
    expect(wordsAt('a   b', 1, 4)).toBeNull();
  });
  it('is not found again by guesswork once the page has changed', () => {
    expect(placeNow('one two', { sectionId: 's', start: 4, end: 7, text: 'two' })).toEqual({ start: 4, end: 7 });
    expect(placeNow('two and two', { sectionId: 's', start: 4, end: 7, text: 'two' })).toBeNull();
  });
});

describe('what the writer plainly asked for', () => {
  it.each(['Show me an edit', 'How else could I say this?', 'Can you tighten this?', 'Give me two versions'])('%s → wording', (q) => {
    expect(plainRequest(q)).toBe('wording');
  });
  it.each(['Teach me what makes this work.', 'What is the craft here?'])('%s → teaching', (q) => {
    expect(plainRequest(q)).toBe('teaching');
  });
  it.each(['What do you think of this?', 'Don’t rewrite this, what does it do?', 'Is the ending strong enough?', 'Tell me without changing anything.'])('%s → conversation', (q) => {
    expect(plainRequest(q)).toBe('conversation');
  });
});
