import { describe, expect, it } from 'vitest';
import { needsPracticeFlag, type ReplicatedClub } from './ReplicatedClubsTable';

const club = (over: Partial<ReplicatedClub>): ReplicatedClub => ({
  id: 'c1',
  name: 'Club',
  email: '',
  phone: '',
  ...over,
});

describe('needsPracticeFlag (MYK9-3675)', () => {
  it('asks for a full download for a synced row saved before the flag', () => {
    expect(needsPracticeFlag([club({ _syncStatus: 'synced' })])).toBe(true);
    expect(needsPracticeFlag([club({})])).toBe(true);
  });

  it('does not ask once rows carry the flag, or for an unsent edit', () => {
    expect(needsPracticeFlag([club({ isDemo: false }), club({ isDemo: true })])).toBe(false);
    expect(needsPracticeFlag([club({ _syncStatus: 'pending' })])).toBe(false);
  });
});
