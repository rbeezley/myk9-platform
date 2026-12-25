import { describe, expect, it } from 'vitest';
import { formatClubRegistryNumbers, normalizeClubRegistryNumbers } from './clubRegistryNumbers';

describe('club registry numbers (MYK9-1235)', () => {
  it('trims every value and drops the blanks', () => {
    expect(normalizeClubRegistryNumbers({ AKC: ' 4521 ', UKC: '   ', ASCA: undefined })).toEqual({
      AKC: '4521',
    });
    expect(normalizeClubRegistryNumbers(null)).toEqual({});
  });

  it('formats AKC, UKC then ASCA with a middle dot, regardless of input order', () => {
    expect(formatClubRegistryNumbers({ ASCA: '3', AKC: '1', UKC: '2' })).toBe(
      'AKC #1 · UKC #2 · ASCA #3'
    );
    expect(formatClubRegistryNumbers({ UKC: 'U-9' })).toBe('UKC #U-9');
    expect(formatClubRegistryNumbers({})).toBe('');
    expect(formatClubRegistryNumbers(undefined)).toBe('');
  });
});
