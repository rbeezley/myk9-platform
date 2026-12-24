import { describe, expect, it } from 'vitest';
import { isServedSmsNumber } from './servedNumbers';

describe('isServedSmsNumber', () => {
  it.each(['+12105550142', '+14165550142', '+17875550142'])('serves %s', number => {
    expect(isServedSmsNumber(number)).toBe(true);
  });

  it.each([
    ['another country', '+447911123456'],
    ['a Caribbean +1 country', '+18765550142'],
    ['a premium number', '+19005550142'],
    ['a toll-free number', '+18885550142'],
    ['a service code', '+19115550142'],
    ['a short number', '+1210555014'],
    ['an exchange starting with 1', '+12101550142'],
  ])('refuses %s', (_label, number) => {
    expect(isServedSmsNumber(number)).toBe(false);
  });
});
