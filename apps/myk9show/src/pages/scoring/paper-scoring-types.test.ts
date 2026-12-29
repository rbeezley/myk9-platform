import { describe, it, expect } from 'vitest';
import { deskQualifiedTimeProblem, digitsToSeconds } from './paper-scoring-types';

describe('digitsToSeconds', () => {
  it('reads MMSShh digits', () => {
    expect(digitsToSeconds('12345')).toBeCloseTo(83.45);
    expect(digitsToSeconds('4520')).toBeCloseTo(45.2);
    expect(digitsToSeconds('')).toBe(0);
  });

  it('reads a formatted time the same as its digits', () => {
    expect(digitsToSeconds('0:45.20')).toBeCloseTo(45.2);
    expect(digitsToSeconds('2:05.10')).toBeCloseTo(125.1);
  });
});

describe('deskQualifiedTimeProblem', () => {
  const rule = { required: true, maxTimeSeconds: 180 };
  it('refuses a Q over the limit and names both times', () => {
    expect(deskQualifiedTimeProblem('Q', '30001', rule)).toBe(
      '3:00.01 is over the 3:00 limit. Fix the time, or choose NQ.'
    );
  });
  it('passes a Q at the limit', () => {
    expect(deskQualifiedTimeProblem('Q', '30000', rule)).toBeNull();
  });
  it('asks for a time, with or without a class limit', () => {
    expect(deskQualifiedTimeProblem('Q', '', { required: true })).toMatch(/add a time/i);
    expect(deskQualifiedTimeProblem('Q', '99999', { required: true })).toBeNull();
  });
  it('ignores other results, untimed classes and an unknown rule', () => {
    expect(deskQualifiedTimeProblem('NQ', '99999', rule)).toBeNull();
    expect(deskQualifiedTimeProblem('Q', '', { required: false })).toBeNull();
    expect(deskQualifiedTimeProblem('Q', '', undefined)).toBeNull();
  });
});
