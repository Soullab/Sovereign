import { mergeSuggestion } from '../inHand';

describe('mergeSuggestion', () => {
  it('fills an empty box', () => {
    expect(mergeSuggestion('', ' What is Mars asking? ')).toBe('What is Mars asking?');
    expect(mergeSuggestion('   ', 'Q')).toBe('Q');
  });
  it('appends on a new line and keeps the draft', () => {
    expect(mergeSuggestion('My own draft', 'Q')).toBe('My own draft\nQ');
  });
  it('does not repeat a suggestion already in the box', () => {
    expect(mergeSuggestion('Q and more', 'Q')).toBe('Q and more');
  });
  it('stays within the limit', () => {
    expect(mergeSuggestion('a'.repeat(590), 'b'.repeat(50)).length).toBe(600);
  });
});
