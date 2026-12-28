import { describe, expect, it } from 'vitest';
import { plainStatusWord } from '../showStatusWords';

describe('plainStatusWord (MYK9-3276)', () => {
  it('gives the word when the header offers no status button', () => {
    expect(plainStatusWord('published')).toBe('Show page is live');
    expect(plainStatusWord('completed')).toBe('Completed');
    expect(plainStatusWord('cancelled')).toBe('Cancelled');
  });

  it('gives nothing while a publish button needs its own row', () => {
    expect(plainStatusWord('draft')).toBeUndefined();
    expect(plainStatusWord('upcoming')).toBeUndefined();
    expect(plainStatusWord('in_progress')).toBeUndefined();
  });
});
