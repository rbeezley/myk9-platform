import { describe, expect, it } from 'vitest';
import {
  SIMPLE_CLASS_STATUSES,
  alternateClassStatus,
  parseSimpleClassStatus,
} from './loadClassEdit';

describe('alternateClassStatus', () => {
  it('always moves to a different status than the current one', () => {
    for (const status of SIMPLE_CLASS_STATUSES) {
      expect(alternateClassStatus(status)).not.toBe(status);
    }
  });

  it('moves the fixture default (No Status) to In Progress', () => {
    expect(alternateClassStatus('No Status')).toBe('In Progress');
  });

  it('moves In Progress to Setup, not back to itself', () => {
    expect(alternateClassStatus('In Progress')).toBe('Setup');
  });
});

describe('parseSimpleClassStatus', () => {
  it('reads the label from the tile text the dialog renders', () => {
    expect(parseSimpleClassStatus('In Progress\nCurrent\nDogs are being judged')).toBe(
      'In Progress'
    );
    expect(parseSimpleClassStatus('No Status\nCurrent\nClear the class status')).toBe('No Status');
  });

  it('refuses a status whose change needs a follow-up time dialog', () => {
    expect(() => parseSimpleClassStatus('Briefing\nCurrent\nJudge is briefing handlers')).toThrow(
      /needs a time dialog/
    );
  });
});
