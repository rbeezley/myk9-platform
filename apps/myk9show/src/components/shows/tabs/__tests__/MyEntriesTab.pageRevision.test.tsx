import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { MyEntriesTab } from '../MyEntriesTab';

const mocks = vi.hoisted(() => ({
  entry: {} as Record<string, unknown>,
  revisions: [] as string[],
}));

vi.mock('@/hooks/useShowEntriesForUser', () => ({
  useShowEntriesForUser: () => ({
    allEntries: [mocks.entry],
    scheduleEntries: [],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('../showEntries/useShowWaitlist', () => ({
  useShowWaitlist: () => ({ places: [], isLoading: false, error: null }),
}));
vi.mock('../showEntries/ShowDogEntries', () => ({
  ShowDogEntries: ({ pageRevision }: { pageRevision: string }) => {
    mocks.revisions.push(pageRevision);
    return null;
  },
}));

const revisionFor = (entry: Record<string, unknown>) => {
  mocks.entry = { entryId: 'e1', ...entry };
  render(<MyEntriesTab showId="show-1" />);
  return mocks.revisions.at(-1);
};

describe('MyEntriesTab page revision (MYK9-3861)', () => {
  it('holds still when only the dogs ahead count moves', () => {
    expect(revisionFor({ dogsAhead: 2 })).toBe(revisionFor({ dogsAhead: 1 }));
  });

  it('moves when the entry itself changes', () => {
    expect(revisionFor({ dogsAhead: 2 })).not.toBe(
      revisionFor({ dogsAhead: 2, checkInStatus: 'checked-in' })
    );
  });
});
