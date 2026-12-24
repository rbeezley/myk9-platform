import { describe, expect, it } from 'vitest';
import { isServedSmsNumber } from './servedNumbers';

describe('isServedSmsNumber', () => {
  it.each(['+12105550142', '+14165550142', '+17875550142'])('serves %s', number => {
    expect(isServedSmsNumber(number)).toBe(true);
  });

  it.each([
    { label: 'another country', number: '+447911123456' },
    { label: 'a Caribbean +1 country', number: '+18765550142' },
    { label: 'a premium number', number: '+19005550142' },
    { label: 'a toll-free number', number: '+18885550142' },
    { label: 'a service code', number: '+19115550142' },
    { label: 'a short number', number: '+1210555014' },
    { label: 'an exchange starting with 1', number: '+12101550142' },
  ])('refuses $label', ({ number }) => {
    expect(isServedSmsNumber(number)).toBe(false);
  });
});
