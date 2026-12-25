import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREMIUM_STYLE,
  resolvePremiumStyle,
  type PremiumStyle,
} from '@/types/premium-types';

describe('DEFAULT_PREMIUM_STYLE', () => {
  it('is monogram', () => {
    expect(DEFAULT_PREMIUM_STYLE).toBe('monogram');
  });
});

describe('resolvePremiumStyle', () => {
  it('returns the style when it is a valid PremiumStyle', () => {
    const styles: PremiumStyle[] = [
      'monogram',
      'banner',
      'headline',
      'magazine',
      'poster',
      'gazette',
      'fieldGuide',
      'heritage',
    ];
    for (const style of styles) {
      expect(resolvePremiumStyle(style)).toBe(style);
    }
  });

  it('returns DEFAULT_PREMIUM_STYLE for null', () => {
    expect(resolvePremiumStyle(null)).toBe(DEFAULT_PREMIUM_STYLE);
  });

  it('returns DEFAULT_PREMIUM_STYLE for undefined', () => {
    expect(resolvePremiumStyle(undefined)).toBe(DEFAULT_PREMIUM_STYLE);
  });

  it('returns DEFAULT_PREMIUM_STYLE for an unknown string', () => {
    expect(resolvePremiumStyle('unknown-style')).toBe(DEFAULT_PREMIUM_STYLE);
    expect(resolvePremiumStyle('')).toBe(DEFAULT_PREMIUM_STYLE);
    expect(resolvePremiumStyle('MONOGRAM')).toBe(DEFAULT_PREMIUM_STYLE);
  });
});
