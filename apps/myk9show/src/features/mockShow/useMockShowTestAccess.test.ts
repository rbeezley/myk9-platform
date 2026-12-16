import { describe, expect, it } from 'vitest';
import { mockShowClubIds } from './useMockShowTestAccess';

describe('mockShowClubIds', () => {
  it('drops non-UUID synthetic ids so they never reach the clubs.id query', () => {
    const real = '3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c';
    expect(mockShowClubIds(new Set(['club-1', real]))).toEqual([real]);
  });

  it('handles a missing scope', () => {
    expect(mockShowClubIds(null)).toEqual([]);
    expect(mockShowClubIds(undefined)).toEqual([]);
  });
});
