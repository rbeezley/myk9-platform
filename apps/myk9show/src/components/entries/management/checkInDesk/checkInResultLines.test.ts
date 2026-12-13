import { describe, expect, it } from 'vitest';
import {
  checkedInAllLine,
  checkedInDogLine,
  checkInAllRunsLabel,
  checkInDogAriaLabel,
  checkInDogLabel,
  formCheckedInLine,
} from './checkInResultLines';

describe('check-in wording (MYK9-2963)', () => {
  it('reads correctly at 1 and many runs', () => {
    expect(checkInDogLabel(1)).toBe('Check in 1 run today');
    expect(checkInDogLabel(3)).toBe('Check in 3 runs today');
    expect(checkInAllRunsLabel(1)).toBe('Check in all 1 run today');
    expect(checkInAllRunsLabel(4)).toBe('Check in all 4 runs today');
  });

  it('keeps the visible label at the start of the accessible name', () => {
    expect(checkInDogAriaLabel('Rex', 3)).toBe('Check in 3 runs today, Rex');
  });

  it('says what changed and what is left', () => {
    expect(checkedInDogLine('Rex', 3, 2)).toBe(
      'Rex checked in for 3 runs today. 2 dogs still waiting.'
    );
    expect(checkedInDogLine('Rex', 1, 1)).toBe(
      'Rex checked in for 1 run today. 1 dog still waiting.'
    );
    expect(checkedInDogLine('Rex', 1, 0)).toBe(
      'Rex checked in for 1 run today. No other dogs are ready to check in.'
    );
    expect(checkedInAllLine(4, 9, 0)).toBe(
      '4 dogs checked in for 9 runs today. No other dogs are ready to check in.'
    );
    expect(formCheckedInLine('Ann Lee', 2)).toBe(
      '2 runs checked in for Ann Lee. No other runs are ready to check in.'
    );
  });
});
