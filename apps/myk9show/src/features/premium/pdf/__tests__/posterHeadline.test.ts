import { describe, expect, it } from 'vitest';
import {
  composeHeadlineLines,
  composeHeadlineRemainder,
  posterHeadlineFontSize,
} from '../covers/PosterCover';

// MYK9-3125: the poster headline stack held three words of the show name and dropped the rest.
describe('poster headline', () => {
  it('prints the words after the third under the stack, so the whole name reaches the page', () => {
    expect(composeHeadlineRemainder('Topeka Kennel Club Spring Scent Work Trial')).toBe(
      'Spring Scent Work Trial'
    );
  });

  it('has nothing left over for a name of three words or fewer', () => {
    expect(composeHeadlineRemainder('Spring Scent Work')).toBe('');
    expect(composeHeadlineRemainder('Spring')).toBe('');
  });

  it('keeps the full 84pt for short words', () => {
    const lines = composeHeadlineLines('Topeka Kennel Club', '2027-03-19');
    expect(posterHeadlineFontSize(lines)).toBe(84);
  });

  it('shrinks the headline so a long word stays inside the 480pt column', () => {
    const lines = composeHeadlineLines('Championship Scent Trial', '2027-03-19');
    const size = posterHeadlineFontSize(lines);
    expect(size).toBeLessThan(84);
    // "CHAMPIONSHIP" is 12 letters at ~0.62em each, less 3pt of tightening per letter.
    expect(12 * (0.62 * size - 3)).toBeLessThanOrEqual(480);
  });
});
