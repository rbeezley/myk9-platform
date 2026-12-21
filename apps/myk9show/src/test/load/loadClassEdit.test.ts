import { describe, expect, it } from 'vitest';
import { LOAD_SHOWS } from './loadFixture';
import { classEditRingIndex, pickDifferentMaxTime } from './loadClassEdit';

describe('pickDifferentMaxTime', () => {
  const picks = ['3:00', '3:30', '4:00', '4:30', '5:00'];

  it('picks the highest time, which raises the limit and cannot excuse a scored dog', () => {
    expect(pickDifferentMaxTime(picks, '3:00')).toBe('5:00');
  });

  it('falls back to the lowest when the class is already at the highest', () => {
    expect(pickDifferentMaxTime(picks, '5:00')).toBe('3:00');
  });

  it('refuses a dialog with no quick picks, which is a rulebook-fixed class', () => {
    expect(() => pickDifferentMaxTime([], '3:00')).toThrow(/fixed/);
  });
});

describe('classEditRingIndex', () => {
  it('names a ring that exists in every load show, and never the fixed-time first ring', () => {
    for (const show of LOAD_SHOWS) {
      const ringIndex = classEditRingIndex(show.index);
      expect(ringIndex).toBeGreaterThan(0);
      expect(ringIndex).toBeLessThan(show.ringCount);
    }
  });

  it('is Exterior Advanced on the generated shows (class 3 of the seed layout)', () => {
    for (const show of LOAD_SHOWS.slice(1)) {
      expect(show.classIds[classEditRingIndex(show.index)]).toMatch(/0012-\d00000000003$/);
    }
  });
});
