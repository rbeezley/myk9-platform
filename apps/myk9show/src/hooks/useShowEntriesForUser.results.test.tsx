import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, renderHook, screen } from '@/test/utils/testUtils';
import { MyEntriesTab } from '@/components/shows/tabs/MyEntriesTab';
import type { SubmittedEntryDbRow } from '@/features/exhibitor-entry/submittedEntryProjection';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import {
  mergeCanonicalEntry,
  normalizeCanonicalEntry,
  useShowEntriesForUser,
} from './useShowEntriesForUser';
import type { OwnShowResult } from '@/features/at-show/myAtShowEntryDetails.helpers';

vi.mock('@/store/entryStore', () => ({ useEntryStore: vi.fn() }));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: vi.fn() }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: vi.fn() }));
vi.mock('@/hooks/useShowStoreCompat', () => ({ useShowStoreCompat: vi.fn() }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: vi.fn() }));
// MYK9-1115: an exhibitor's results come from their own masked read, never
// from the device rows; the read itself is tested in useMyShowResults.test.ts.
const ownResults = vi.hoisted(() => ({ current: new Map() as ReadonlyMap<string, unknown> }));
vi.mock('@/features/at-show/useMyShowResults', () => ({
  useMyShowResults: () => ownResults.current,
}));

// The By dog list reads My Shows' own data (its masked results are pinned there). This file
// is about the schedule this hook feeds, so render the day view alone.
vi.mock('@/components/shows/tabs/showEntries/ShowDogEntries', () => ({
  ShowDogEntries: ({ byDay }: { byDay: (renderActions: () => null) => React.ReactNode }) => (
    <>{byDay(() => null)}</>
  ),
}));

import { useEntryStore } from '@/store/entryStore';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useShowStoreCompat } from '@/hooks/useShowStoreCompat';
import { useAuthContext } from '@/hooks/useAuthContext';

const SHOW_ID = 'show-1';
const released: SubmittedEntryDbRow = {
  id: 'entry-1',
  show_id: SHOW_ID,
  class_id: 'class-1',
  dog_id: 'dog-1',
  entry_status: 'confirmed',
  payment_status: 'paid',
  is_scored: true,
  result_status: 'qualified',
  search_time_seconds: 38.5,
  final_placement: null,
  total_faults: 0,
};

/** What the masked own read returns for a row, released (the fixtures' class is). */
function ownFrom(row: SubmittedEntryDbRow): OwnShowResult {
  return {
    isScored: row.is_scored === true,
    resultStatus: (row.result_status as string | null | undefined) ?? null,
    searchTimeSeconds: (row.search_time_seconds as number | null | undefined) ?? null,
    totalFaults: (row.total_faults as number | null | undefined) ?? null,
    finalPlacement: (row.final_placement as number | null | undefined) ?? null,
    resultsReleasedAt: '2020-08-01T00:00:00Z',
    judgeSignedOffAt: '2020-08-01T02:00:00Z',
  };
}

/** The own read answers for these rows. */
function setOwn(...rows: SubmittedEntryDbRow[]) {
  ownResults.current = new Map(rows.map(row => [String(row.id), ownFrom(row)]));
}

function storedEntry(row: SubmittedEntryDbRow): SyncableShowEntry {
  const entry = normalizeCanonicalEntry(row);
  if (!entry) throw new Error('Invalid test entry');
  return entry;
}

function setStored(entry: SyncableShowEntry) {
  vi.mocked(useEntryStore).mockImplementation(selector =>
    selector(
      fromPartial({
        entries: [entry],
        isLoading: false,
        error: null,
        loadEntries: vi.fn(),
      })
    )
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  ownResults.current = new Map();
  vi.mocked(useAuthContext).mockReturnValue(
    fromPartial({
      userWithRoles: { databaseUserId: 'person-1' },
      isAdmin: false,
      isSecretary: false,
      hasRole: () => false,
    })
  );
  vi.mocked(useClassStoreCompat).mockReturnValue(
    fromPartial({
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          trialDate: '2020-08-01',
          trial: 'Saturday Trial',
          element: 'Container',
          level: 'Novice',
          section: 'A',
          judge: 'Test Judge',
          // Every fixture in this file exercises an already-RELEASED
          // canonical result (see the `released` row below); MYK9-805's
          // release gate reads this field, so it must say so explicitly or
          // every result here would default to withheld/preliminary. MYK9-2709: final also needs
          // the judge's initials.
          results_released_at: '2020-08-01T00:00:00Z',
          judge_signed_off_at: '2020-08-01T02:00:00Z',
        },
      ],
    })
  );
  vi.mocked(useDogStoreCompat).mockReturnValue(
    fromPartial({
      dogs: [
        {
          id: 'dog-1',
          ownerId: 'person-1',
          callName: 'Willow',
        },
      ],
    })
  );
  vi.mocked(useShowStoreCompat).mockReturnValue(
    fromPartial({
      shows: [
        {
          id: SHOW_ID,
          clubId: 'club-1',
          assignedJudges: [],
        },
      ],
    })
  );
});

describe('canonical results with existing local entries (MYK9-381)', () => {
  it('renders a newly released qualification and time through the real hook and schedule', () => {
    setStored(storedEntry({ ...released, is_scored: false, result_status: null }));
    setOwn(released);
    render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[released]} />);

    expect(screen.getByText('Q · 0:38.50')).toBeInTheDocument();
    expect(screen.queryByText('Awaiting results')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Judge Test Judge/).length).toBeGreaterThan(0);
  });

  it('updates corrected times and qualifications on the existing row', () => {
    setStored(storedEntry(released));
    setOwn({ ...released, search_time_seconds: 41.2 });
    const { rerender } = render(
      <MyEntriesTab
        showId={SHOW_ID}
        canonicalEntries={[{ ...released, search_time_seconds: 41.2 }]}
      />
    );
    expect(screen.getByText('Q · 0:41.20')).toBeInTheDocument();
    expect(screen.queryByText('Q · 0:38.50')).not.toBeInTheDocument();

    setOwn({ ...released, result_status: 'not_qualified', total_faults: 1 });
    rerender(
      <MyEntriesTab
        showId={SHOW_ID}
        canonicalEntries={[{ ...released, result_status: 'not_qualified', total_faults: 1 }]}
      />
    );
    expect(screen.getByText('NQ')).toBeInTheDocument();
    expect(screen.queryByText(/Q ·/)).not.toBeInTheDocument();
  });

  // MYK9-2770: closing a class records absences as scored; nothing may count them as runs.
  it.each([
    ['absent', true],
    ['qualified', undefined],
  ])('marks a result recorded %s as didNotCompete=%s', (status, expected) => {
    const row = { ...released, result_status: status };
    setStored(storedEntry(row));
    setOwn(row);
    const { result } = renderHook(() =>
      useShowEntriesForUser(SHOW_ID, { rows: [row], state: 'ready' })
    );
    expect(result.current.allEntries[0]?.didNotCompete).toBe(expected);
  });

  // MYK9-1258: a scored entry the secretary then pulled keeps its result
  // columns; neither the schedule nor the dog list may show the stale Q.
  it('shows no result for an entry pulled after it was scored', () => {
    const pulled = { ...released, check_in_status: 'pulled' } as SubmittedEntryDbRow;
    setStored(storedEntry(pulled));
    setOwn(pulled);
    render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[pulled]} />);

    expect(screen.queryByText('Q · 0:38.50')).not.toBeInTheDocument();
    expect(screen.queryByTestId('entry-result-badge')).not.toBeInTheDocument();
    expect(screen.getAllByText('Pulled').length).toBeGreaterThan(0);
    expect(screen.queryByText('Awaiting results')).not.toBeInTheDocument();
  });

  it.each([null, 'pending'])(
    'clears stale Q/time when the canonical result is %s',
    resultStatus => {
      setStored(storedEntry(released));
      setOwn(released);
      const { rerender } = render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[released]} />);
      expect(screen.getByText('Q · 0:38.50')).toBeInTheDocument();

      setOwn({ ...released, result_status: resultStatus, search_time_seconds: null });
      rerender(
        <MyEntriesTab
          showId={SHOW_ID}
          canonicalEntries={[
            { ...released, result_status: resultStatus, search_time_seconds: null },
          ]}
        />
      );
      expect(screen.getAllByText('Awaiting results').length).toBeGreaterThan(0);
      expect(screen.queryByText('Q · 0:38.50')).not.toBeInTheDocument();
      expect(screen.queryByText('Qualified')).not.toBeInTheDocument();
    }
  );

  it('clears a locally cached placement while retaining independently released Q/time', () => {
    setStored(storedEntry({ ...released, final_placement: 1 }));
    setOwn(released);
    render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[released]} />);
    expect(screen.getByText('Q · 0:38.50')).toBeInTheDocument();
    expect(screen.queryByText('1st')).not.toBeInTheDocument();
    expect(
      mergeCanonicalEntry(
        storedEntry(released),
        storedEntry({
          ...released,
          final_placement: 1,
        })
      ).competitionData?.placement
    ).toBeUndefined();
  });

  it('preserves unrelated pending local fields and does not mutate the store row', () => {
    const stored = storedEntry({ ...released, is_scored: false, result_status: null });
    stored._syncStatus = 'pending';
    stored.registrationData.jumpHeight = '20';
    stored.registrationData.preferredJudge = 'Requested Judge';
    const before = structuredClone(stored);
    const merged = mergeCanonicalEntry(storedEntry(released), stored);

    expect(merged.competitionData).toEqual(storedEntry(released).competitionData);
    expect(merged.registrationData.jumpHeight).toBe('20');
    expect(merged.registrationData.preferredJudge).toBe('Requested Judge');
    expect(merged._syncStatus).toBe('pending');
    expect(merged.statusHistory).toBe(stored.statusHistory);
    expect(stored).toEqual(before);
  });
});

describe("the exhibitor's schedule reads results from the own masked read (MYK9-1115)", () => {
  it('never shows a result the own read withheld, even when the device rows hold one', () => {
    // A staff session on this device left unmasked scores in the replica.
    setStored(storedEntry(released));
    render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[released]} />);

    expect(screen.queryByText(/Q ·/)).not.toBeInTheDocument();
    expect(screen.queryByText('NQ')).not.toBeInTheDocument();
  });

  it('keeps the device rows for an admin who can see the whole show', () => {
    vi.mocked(useAuthContext).mockReturnValue(
      fromPartial({
        userWithRoles: { databaseUserId: 'person-1' },
        isAdmin: true,
        isSecretary: false,
        hasRole: () => false,
      })
    );
    setStored(storedEntry(released));
    render(<MyEntriesTab showId={SHOW_ID} canonicalEntries={[released]} />);

    expect(screen.getByText('Q · 0:38.50')).toBeInTheDocument();
  });
});
