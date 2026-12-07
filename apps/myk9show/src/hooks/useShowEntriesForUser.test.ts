import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import { mergeCanonicalEntry, useShowEntriesForUser } from './useShowEntriesForUser';

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@/store/entryStore', () => ({
  useEntryStore: vi.fn(),
}));

vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: vi.fn(),
}));

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: vi.fn(),
}));

vi.mock('@/hooks/useShowStoreCompat', () => ({
  useShowStoreCompat: vi.fn(),
}));

// MYK9-1115: an exhibitor's results come from the own masked read.
const ownResults = vi.hoisted(() => ({ current: new Map() as ReadonlyMap<string, unknown> }));
vi.mock('@/features/at-show/useMyShowResults', () => ({
  useMyShowResults: () => ownResults.current,
}));

/** The own masked read's answer for one entry. */
function own(entryId: string, fields: Record<string, unknown>) {
  ownResults.current = new Map([
    [
      entryId,
      {
        isScored: true,
        resultStatus: 'qualified',
        searchTimeSeconds: null,
        totalFaults: null,
        finalPlacement: null,
        resultsReleasedAt: '2026-10-24T15:00:00Z',
        ...fields,
      },
    ],
  ]);
}

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: vi.fn(),
}));

import { useEntryStore } from '@/store/entryStore';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useShowStoreCompat } from '@/hooks/useShowStoreCompat';
import { useAuthContext } from '@/hooks/useAuthContext';
import { ScopeType, UserRole, type RoleScope } from '@/types/auth-types';
import type { Show } from '@/types/show-types';
import type { SyncableShowEntry } from '@/store/entry-store-types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const USER_ID = 'user-1';
const SHOW_ID = 'show-1';
const DOG_ID = 'dog-1';
const CLASS_ID = 'class-1';
const TRIAL_ID = 'trial-1';

function makeDog(overrides = {}) {
  return { id: DOG_ID, ownerId: USER_ID, callName: 'Maggie', name: 'Magnolia', ...overrides };
}

function makeClass(overrides = {}) {
  return {
    id: CLASS_ID,
    trialId: TRIAL_ID,
    trial: 'Trial 1',
    trialDate: '2026-05-10',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    className: 'Container Novice A',
    judge: 'Smith',
    startTime: '9:00 AM',
    ...overrides,
  };
}

function makeEntry(overrides = {}) {
  return {
    id: 'entry-1',
    showId: SHOW_ID,
    classId: CLASS_ID,
    dogId: DOG_ID,
    status: 'accepted',
    registrationData: {
      armband: '101',
      runOrder: 3,
      handler: 'Sarah',
      submittedAt: '',
      entryFee: 0,
      paymentStatus: 'paid',
    },
    competitionData: undefined,
    checkInStatus: 'no-status',
    ...overrides,
  };
}

interface SetMocksOptions {
  entries?: Array<ReturnType<typeof makeEntry>>;
  classes?: Array<ReturnType<typeof makeClass>>;
  dogs?: Array<ReturnType<typeof makeDog>>;
  shows?: Array<{
    id: string;
    clubId: string;
    assignedJudges?: Show['assignedJudges'];
    usesDeviceScoring?: Show['usesDeviceScoring'];
  }>;
  userId?: string;
  isAdmin?: boolean;
  isSecretary?: boolean;
  scopes?: Array<Pick<RoleScope, 'scopeType' | 'scopeId' | 'roleId'>>;
  hasRole?: (role: UserRole) => boolean;
  isLoading?: boolean;
  error?: string | null;
  /** The device-cached person id; `userId: undefined` models a cold offline boot. */
  personId?: string | null;
}

function setMocks({
  entries = [makeEntry()],
  classes = [makeClass()],
  dogs = [makeDog()],
  shows = [{ id: SHOW_ID, clubId: 'club-1' }],
  userId = USER_ID,
  isAdmin = false,
  isSecretary = false,
  scopes = [],
  hasRole = vi.fn(() => false),
  isLoading = false,
  error = null,
  personId = null,
}: SetMocksOptions = {}) {
  vi.mocked(useAuthContext).mockReturnValue(
    fromPartial({
      userWithRoles: { databaseUserId: userId, scopes },
      personId,
      isAdmin,
      isSecretary,
      hasRole,
    })
  );

  vi.mocked(useEntryStore).mockImplementation(selector => {
    return selector(fromPartial({ entries: fromAny(entries), isLoading, error }));
  });

  vi.mocked(useClassStoreCompat).mockReturnValue(fromPartial({ classes }));
  vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs }));
  vi.mocked(useShowStoreCompat).mockReturnValue(fromPartial({ shows }));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useShowEntriesForUser', () => {
  beforeEach(() => {
    ownResults.current = new Map();
    vi.clearAllMocks();
  });

  it('returns empty result when showId is undefined', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(undefined));
    expect(result.current.allEntries).toHaveLength(0);
    expect(result.current.dogGroups).toHaveLength(0);
  });

  it('returns empty result when user has no dogs', () => {
    setMocks({ dogs: [] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('renders the canonical show-entry row when the independent entry store is empty', () => {
    setMocks({ entries: [], classes: [], dogs: [] });
    const { result } = renderHook(() =>
      useShowEntriesForUser(SHOW_ID, {
        state: 'ready',
        rows: [
          {
            id: 'canonical-entry',
            show_id: SHOW_ID,
            class_id: CLASS_ID,
            dog_id: DOG_ID,
            entry_status: 'confirmed',
            payment_status: 'paid',
            armband: '101',
            run_order: 3,
            class: { name: 'Container Novice A' },
          },
        ],
      })
    );

    expect(result.current.allEntries.map(entry => entry.entryId)).toEqual(['canonical-entry']);
    expect(result.current.allEntries[0].entryStatus).toBe('confirmed');
    expect(result.current.allEntries[0].classTitle).toBe('Container Novice A');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it('clears a stale local pulled check-in status when the canonical row has none', () => {
    const stored = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({ checkInStatus: 'pulled' })
    );
    const canonical = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(makeEntry());
    delete canonical.checkInStatus;

    expect(mergeCanonicalEntry(canonical, stored).checkInStatus).toBe('no-status');
  });

  // Codex round 2 (MYK9-2391): the missing-status flag travels with the canonical status, so a
  // stale cached row can neither keep a newly Pending dog in line nor drop a runnable one.
  it('clears a cached missing-status flag when the canonical row states Pending', () => {
    const stored = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({ status: 'pending', lifecycleMissing: true })
    );
    const canonical = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({ status: 'pending' })
    );
    delete canonical.lifecycleMissing;

    expect(mergeCanonicalEntry(canonical, stored).lifecycleMissing).toBeUndefined();
  });

  it('takes the missing-status flag from a canonical row whose status is NULL', () => {
    const stored = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({ status: 'confirmed' })
    );
    const canonical = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({ status: 'pending', lifecycleMissing: true })
    );

    expect(mergeCanonicalEntry(canonical, stored).lifecycleMissing).toBe(true);
  });

  // MYK9-2772: the held flag and the deletion travel with the canonical row, so a
  // flag cached on the store row cannot outlive the server clearing it.
  it('takes the held flag and deletion from the canonical row', () => {
    const stored = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(
      makeEntry({
        awaitingRegistrationNumber: true,
        deletedAt: '2026-12-01T00:00:00Z',
      })
    );
    const canonical = fromAny<SyncableShowEntry, ReturnType<typeof makeEntry>>(makeEntry());

    const merged = mergeCanonicalEntry(canonical, stored);
    expect(merged.awaitingRegistrationNumber).toBeUndefined();
    expect(merged.deletedAt).toBeUndefined();
  });

  it('keeps the exhibitor own entries on a cold offline boot, from the cached person id', () => {
    // `databaseUserId` comes from a network-only people lookup (MYK9-2819).
    setMocks({ userId: null as unknown as string, personId: USER_ID });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(1);
  });

  it('excludes entries from other shows', () => {
    setMocks({ entries: [makeEntry({ showId: 'other-show' })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('excludes entries for dogs owned by other users', () => {
    setMocks({ dogs: [makeDog({ ownerId: 'other-user' })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('includes all show entries for secretary users scoped to the show club', () => {
    setMocks({
      dogs: [makeDog({ ownerId: 'other-user' })],
      isSecretary: true,
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-1', roleId: UserRole.SECRETARY }],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(1);
    expect(result.current.allEntries[0].dogName).toBe('Maggie');
  });

  it('does not expose all show entries for secretary users scoped to a different club', () => {
    setMocks({
      dogs: [makeDog({ ownerId: 'other-user' })],
      isSecretary: true,
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'other-club', roleId: UserRole.SECRETARY }],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('includes all show entries for secretary users scoped directly to the show', () => {
    setMocks({
      dogs: [makeDog({ ownerId: 'other-user' })],
      isSecretary: true,
      scopes: [{ scopeType: ScopeType.SHOW, scopeId: SHOW_ID, roleId: UserRole.SECRETARY }],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(1);
  });

  it('includes all show entries for club admins scoped to the show club', () => {
    setMocks({
      dogs: [makeDog({ ownerId: 'other-user' })],
      hasRole: vi.fn(role => role === UserRole.CLUB_ADMIN),
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-1', roleId: UserRole.CLUB_ADMIN }],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(1);
  });

  it('does not expose all show entries for club admins scoped to a different club', () => {
    setMocks({
      dogs: [makeDog({ ownerId: 'other-user' })],
      hasRole: vi.fn(role => role === UserRole.CLUB_ADMIN),
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'other-club', roleId: UserRole.CLUB_ADMIN }],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('enriches entry with element, level, classTitle from class store', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const entry = result.current.allEntries[0];
    expect(entry.element).toBe('Container');
    expect(entry.level).toBe('Novice');
    expect(entry.classTitle).toContain('Container');
  });

  it('enriches entry with trialDate and dayLabel', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const entry = result.current.allEntries[0];
    expect(entry.trialDate).toBe('2026-05-10');
    // The WHOLE label, not just the weekday: this call site was consolidated
    // onto the shared `formatWeekdayLongMonthDay` (MYK9-564), and a
    // `toContain('Sunday')` assertion would stay green through a change to
    // the month/day half of the string.
    expect(entry.dayLabel).toBe('Sunday, May 10');
  });

  it('carries the canonical check-in state and state to the schedule', () => {
    setMocks({ entries: [makeEntry({ checkInStatus: 'checked-in' })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0]).toMatchObject({
      queue: { kind: 'waiting-unknown' },
      checkInStatus: 'checked-in',
    });
  });

  it('enriches entry with startTime and judgeName', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const entry = result.current.allEntries[0];
    expect(entry.startTime).toBe('9:00 AM');
    expect(entry.judgeName).toBe('Smith');
  });

  it('uses the show judge assignment for the class before stale class judge text', () => {
    setMocks({
      classes: [makeClass({ judge: 'TBD' })],
      shows: [
        {
          id: SHOW_ID,
          clubId: 'club-1',
          assignedJudges: [
            {
              judgeId: 'judge-1',
              judgeName: 'Assigned Judge',
              assignedDate: '2026-05-01',
              assignedClasses: [CLASS_ID],
            },
          ],
        },
      ],
    });

    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));

    expect(result.current.allEntries[0].judgeName).toBe('Assigned Judge');
  });

  it('keeps TBD only for genuinely unassigned classes', () => {
    setMocks({ classes: [makeClass({ judge: 'TBD' })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));

    expect(result.current.allEntries[0].judgeName).toBe('TBD');
  });

  it('hasResult is false when competitionData is absent', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].hasResult).toBe(false);
  });

  it("populates the result from the exhibitor's own masked read (MYK9-1115)", () => {
    setMocks();
    own(makeEntry().id, { searchTimeSeconds: 38.2, finalPlacement: 1, totalFaults: 0 });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const entry = result.current.allEntries[0];
    expect(entry.hasResult).toBe(true);
    expect(entry.result?.qualified).toBe(true);
    expect(entry.result?.time).toBe('0:38.20');
    expect(entry.result?.placement).toBe(1);
    expect(entry.result?.faults).toBe(0);
  });

  it('ignores a result in the device row when the own read withheld it (MYK9-1115)', () => {
    const compData = {
      qualified: true,
      time: '00:38.2',
      placement: '1',
      faults: 0,
      recordedBy: 'judge',
      recordedAt: '2026-05-10T10:00:00Z',
    };
    setMocks({ entries: [makeEntry({ competitionData: compData })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].hasResult).toBe(false);
    expect(result.current.allEntries[0].result).toBeUndefined();
  });

  it('groups entries by dog', () => {
    const dog2 = makeDog({ id: 'dog-2', callName: 'Daisy' });
    const class2 = makeClass({ id: 'class-2' });
    const entry2 = makeEntry({ id: 'entry-2', dogId: 'dog-2', classId: 'class-2' });
    setMocks({
      dogs: [makeDog(), dog2],
      classes: [makeClass(), class2],
      entries: [makeEntry(), entry2],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.dogGroups).toHaveLength(2);
    expect(result.current.totalClasses).toBe(2);
  });

  it('sorts allEntries by date then startTime', () => {
    const class2 = makeClass({ id: 'class-2', trialDate: '2026-05-11', startTime: '10:00 AM' });
    const class3 = makeClass({ id: 'class-3', trialDate: '2026-05-10', startTime: '14:00 PM' });
    const entry2 = makeEntry({ id: 'e2', classId: 'class-2' });
    const entry3 = makeEntry({ id: 'e3', classId: 'class-3' });
    setMocks({
      classes: [makeClass(), class2, class3],
      entries: [makeEntry(), entry2, entry3],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const dates = result.current.allEntries.map(e => e.trialDate);
    expect(dates[0]).toBe('2026-05-10');
    expect(dates[1]).toBe('2026-05-10');
    expect(dates[2]).toBe('2026-05-11');
  });

  it('lists 9:00 AM before 10:00 AM on one day and untimed classes last (MYK9-1193)', () => {
    const classes = [
      makeClass({ id: 'c-untimed', startTime: '' }),
      makeClass({ id: 'c-ten', startTime: '10:00 AM' }),
      makeClass({ id: 'c-nine', startTime: '9:00 AM' }),
    ];
    setMocks({
      classes,
      entries: classes.map(c => makeEntry({ id: `e-${c.id}`, classId: c.id })),
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const order = ['classId'] as const;
    expect(result.current.allEntries.map(e => e[order[0]])).toEqual([
      'c-nine',
      'c-ten',
      'c-untimed',
    ]);
    expect(result.current.dogGroups[0].entries.map(e => e.classId)).toEqual([
      'c-nine',
      'c-ten',
      'c-untimed',
    ]);
  });

  it('computes dogsAhead correctly', () => {
    // entry has runOrder 3; two other unscored entries in same class with orders 1 and 2
    const otherEntry1 = makeEntry({
      id: 'oe1',
      dogId: 'dog-x',
      registrationData: {
        armband: '100',
        runOrder: 1,
        handler: 'x',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
      },
    });
    const otherEntry2 = makeEntry({
      id: 'oe2',
      dogId: 'dog-x',
      registrationData: {
        armband: '102',
        runOrder: 2,
        handler: 'x',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
      },
    });
    setMocks({ entries: [makeEntry(), otherEntry1, otherEntry2] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].dogsAhead).toBe(2);
  });

  describe('queue state (MYK9-992)', () => {
    const reg = (armband: string, runOrder: number) => ({
      armband,
      runOrder,
      handler: 'x',
      submittedAt: '',
      entryFee: 0,
      paymentStatus: 'paid',
    });
    const other = (id: string, armband: string, runOrder: number, extra = {}) =>
      makeEntry({ id, dogId: 'dog-x', registrationData: reg(armband, runOrder), ...extra });
    const mineOf = () =>
      renderHook(() => useShowEntriesForUser(SHOW_ID)).result.current.allEntries.find(
        e => e.entryId === 'entry-1'
      );

    it('never promises a place when other dogs are ahead (stored 31, others at 7, 9)', () => {
      setMocks({
        entries: [
          makeEntry({ registrationData: reg('101', 31) }),
          other('ring', '90', 7, { checkInStatus: 'in-ring' }),
          other('first', '91', 9),
        ],
      });
      const mine = mineOf();
      expect(mine?.queue).toEqual({ kind: 'waiting-unknown' });
      expect(mine).not.toHaveProperty('runOrder');
    });

    it('reads a dog in a class this device holds as paper as the paper line (MYK9-1970)', () => {
      setMocks({
        classes: [makeClass({ scoresOnPaper: true })],
        entries: [makeEntry({ registrationData: reg('101', 31) })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'paper' });
    });

    it('reads a class that follows a show scored on paper as the paper line (MYK9-1970)', () => {
      setMocks({
        classes: [makeClass({ scoresOnPaper: null })],
        shows: [{ id: SHOW_ID, clubId: 'club-1', usesDeviceScoring: false }],
        entries: [makeEntry({ registrationData: reg('101', 31) })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'paper' });
    });

    it('lets a class own phone choice beat a show scored on paper, and keeps a phone show waiting', () => {
      setMocks({
        classes: [makeClass({ scoresOnPaper: false })],
        shows: [{ id: SHOW_ID, clubId: 'club-1', usesDeviceScoring: false }],
        entries: [makeEntry({ registrationData: reg('101', 31) })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'waiting-unknown' });
      setMocks({
        classes: [makeClass({ scoresOnPaper: null })],
        shows: [{ id: SHOW_ID, clubId: 'club-1', usesDeviceScoring: true }],
        entries: [makeEntry({ registrationData: reg('101', 31) })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'waiting-unknown' });
    });

    it('does not call a lone owned dog next when its order is unset', () => {
      setMocks({ entries: [makeEntry({ registrationData: reg('101', 0) })] });
      expect(mineOf()?.queue).toBeNull();
    });

    it('keeps in-ring, pulled and done states even with an unset order', () => {
      setMocks({
        entries: [makeEntry({ registrationData: reg('101', 0), checkInStatus: 'in-ring' })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'in-ring' });
      setMocks({
        entries: [makeEntry({ registrationData: reg('101', 0), checkInStatus: 'pulled' })],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'pulled' });
      setMocks({
        entries: [
          makeEntry({
            registrationData: reg('101', 0),
            competitionData: { qualified: true, recordedBy: 'j', recordedAt: '' },
          }),
        ],
      });
      expect(mineOf()?.queue).toEqual({ kind: 'done' });
    });
  });

  it('excludes withdrawn, moved source, and scratched rows from runnable schedule counts and dogsAhead', () => {
    const liveEntry = makeEntry({
      id: 'live',
      registrationData: {
        armband: '101',
        runOrder: 4,
        handler: 'Sarah',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
      },
    });
    const withdrawnAhead = makeEntry({
      id: 'withdrawn-ahead',
      dogId: 'dog-x',
      status: 'withdrawn',
      registrationData: {
        armband: '102',
        runOrder: 1,
        handler: 'x',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'refunded',
      },
    });
    const movedAhead = makeEntry({
      id: 'moved-ahead',
      dogId: 'dog-y',
      status: 'moved',
      registrationData: {
        armband: '103',
        runOrder: 2,
        handler: 'y',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'waived',
      },
    });
    const scratchedAhead = makeEntry({
      id: 'scratched-ahead',
      dogId: 'dog-z',
      status: 'scratched',
      registrationData: {
        armband: '104',
        runOrder: 3,
        handler: 'z',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
      },
    });
    const alreadyRunAhead = makeEntry({
      id: 'scored-ahead',
      dogId: 'dog-a',
      status: 'completed',
      registrationData: {
        armband: '105',
        runOrder: 1,
        handler: 'a',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
      },
      competitionData: { qualified: true },
    });

    setMocks({
      entries: [liveEntry, withdrawnAhead, movedAhead, scratchedAhead, alreadyRunAhead],
      dogs: [
        makeDog(),
        makeDog({ id: 'dog-x' }),
        makeDog({ id: 'dog-y' }),
        makeDog({ id: 'dog-z' }),
        makeDog({ id: 'dog-a' }),
      ],
    });

    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));

    expect(result.current.allEntries.map(entry => entry.entryId).sort()).toEqual([
      'live',
      'moved-ahead',
      'scored-ahead',
      'scratched-ahead',
      'withdrawn-ahead',
    ]);
    expect(result.current.scheduleEntries.map(entry => entry.entryId).sort()).toEqual([
      'live',
      'scored-ahead',
    ]);
    expect(result.current.totalClasses).toBe(2);
    expect(result.current.allEntries.find(entry => entry.entryId === 'live')?.dogsAhead).toBe(0);
  });

  it('uses dogName from callName', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].dogName).toBe('Maggie');
  });

  it('skips entries whose classId has no matching class', () => {
    setMocks({ entries: [makeEntry({ classId: 'no-such-class' })] });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(0);
  });

  it('carries entryStatus and paymentStatus through enrichment', () => {
    setMocks();
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const entry = result.current.allEntries[0];
    expect(entry.entryStatus).toBe('accepted');
    expect(entry.paymentStatus).toBe('paid');
  });

  it('keeps a withdrawn/refunded entry (does not drop it) with its terminal state', () => {
    setMocks({
      entries: [
        makeEntry({
          status: 'withdrawn',
          registrationData: {
            armband: '101',
            runOrder: 3,
            handler: 'Sarah',
            submittedAt: '',
            entryFee: 30,
            paymentStatus: 'refunded',
          },
        }),
      ],
    });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries).toHaveLength(1);
    const entry = result.current.allEntries[0];
    expect(entry.entryStatus).toBe('withdrawn');
    expect(entry.paymentStatus).toBe('refunded');
  });

  describe('move-up duplicate handling', () => {
    const DEST_CLASS_ID = 'class-2';

    function reg(overrides = {}) {
      return {
        armband: '101',
        runOrder: 3,
        handler: 'Sarah',
        submittedAt: '',
        entryFee: 0,
        paymentStatus: 'paid',
        ...overrides,
      };
    }

    function setupMoveUp(extraEntries: ReturnType<typeof makeEntry>[] = []) {
      const sourceClass = makeClass(); // class-1: Container Novice A
      const destClass = makeClass({
        id: DEST_CLASS_ID,
        element: 'Interior',
        level: 'Excellent',
        section: 'B',
        className: 'Interior Excellent B',
      });
      const sourceEntry = makeEntry({
        id: 'src-1',
        classId: CLASS_ID,
        status: 'moved',
        registrationData: reg({ specialRequests: 'Moved up to Interior Excellent B' }),
      });
      const destEntry = makeEntry({
        id: 'dest-1',
        classId: DEST_CLASS_ID,
        status: 'confirmed',
        registrationData: reg({ runOrder: 1, specialRequests: `Moved up from class ${CLASS_ID}` }),
      });
      setMocks({
        classes: [sourceClass, destClass],
        entries: [sourceEntry, destEntry, ...extraEntries],
      });
    }

    it('suppresses the moved source row, leaving only the destination', () => {
      setupMoveUp();
      const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
      expect(result.current.allEntries).toHaveLength(1);
      expect(result.current.allEntries[0].entryId).toBe('dest-1');
      expect(result.current.allEntries[0].classId).toBe(DEST_CLASS_ID);
      expect(result.current.totalClasses).toBe(1);
    });

    it('annotates the destination row with the source class name', () => {
      setupMoveUp();
      const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
      expect(result.current.allEntries[0].movedUpFrom).toBe('Container Novice A');
    });

    it('suppresses the source but leaves movedUpFrom undefined when the source class is not loaded', () => {
      // Destination references a source class that isn't in the class store (e.g.
      // filtered out). The source row is still suppressed; annotation falls back
      // to undefined rather than rendering a raw class id.
      const destClass = makeClass({
        id: DEST_CLASS_ID,
        element: 'Interior',
        level: 'Excellent',
        section: 'B',
        className: 'Interior Excellent B',
      });
      const sourceEntry = makeEntry({
        id: 'src-1',
        classId: CLASS_ID,
        status: 'moved',
        registrationData: reg({ specialRequests: 'Moved up to Interior Excellent B' }),
      });
      const destEntry = makeEntry({
        id: 'dest-1',
        classId: DEST_CLASS_ID,
        status: 'confirmed',
        registrationData: reg({ runOrder: 1, specialRequests: `Moved up from class ${CLASS_ID}` }),
      });
      // Only the destination class is loaded — the source class (CLASS_ID) is not.
      setMocks({ classes: [destClass], entries: [sourceEntry, destEntry] });
      const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
      expect(result.current.allEntries).toHaveLength(1);
      expect(result.current.allEntries[0].entryId).toBe('dest-1');
      expect(result.current.allEntries[0].movedUpFrom).toBeUndefined();
    });

    it('keeps the moved source row when its destination is absent (half-failed move)', () => {
      // Only the moved source exists — no destination row was inserted.
      const sourceClass = makeClass();
      const orphanSource = makeEntry({
        id: 'src-1',
        classId: CLASS_ID,
        status: 'moved',
        registrationData: reg({ specialRequests: 'Moved up to Interior Excellent B' }),
      });
      setMocks({ classes: [sourceClass], entries: [orphanSource] });
      const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
      expect(result.current.allEntries).toHaveLength(1);
      expect(result.current.allEntries[0].entryId).toBe('src-1');
      expect(result.current.allEntries[0].movedUpFrom).toBeUndefined();
      expect(result.current.scheduleEntries).toHaveLength(0);
      expect(result.current.totalClasses).toBe(0);
    });

    it('shows only the final row for a chained move-up (no phantom intermediate rows)', () => {
      // Novice -> Advanced -> Excellent. Both intermediate rows are 'moved' with
      // their back-pointer overwritten to "Moved up to ..."; only the final
      // Excellent row survives.
      const noviceClass = makeClass({ id: CLASS_ID });
      const advancedClass = makeClass({ id: 'class-adv', level: 'Advanced' });
      const excellentClass = makeClass({ id: 'class-exc', level: 'Excellent' });
      const novice = makeEntry({
        id: 'src-novice',
        classId: CLASS_ID,
        status: 'moved',
        registrationData: reg({ specialRequests: 'Moved up to Advanced' }),
      });
      const advanced = makeEntry({
        id: 'src-advanced',
        classId: 'class-adv',
        status: 'moved',
        registrationData: reg({ specialRequests: 'Moved up to Excellent' }),
      });
      const excellent = makeEntry({
        id: 'dest-excellent',
        classId: 'class-exc',
        status: 'confirmed',
        registrationData: reg({ runOrder: 1, specialRequests: 'Moved up from class class-adv' }),
      });
      setMocks({
        classes: [noviceClass, advancedClass, excellentClass],
        entries: [novice, advanced, excellent],
      });
      const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
      expect(result.current.allEntries).toHaveLength(1);
      expect(result.current.allEntries[0].entryId).toBe('dest-excellent');
      expect(result.current.allEntries[0].movedUpFrom).toBe('Container Advanced A');
    });
  });
});

// MYK9-805: two exhibitor surfaces broke MYK9-263's rule (placement withheld
// until release, unreleased result labelled preliminary) and MYK9-489's rule
// (a class name distinguishing itself from a same-element/level sibling).
// The show page's "My run schedule" is one of them.
describe('useShowEntriesForUser — class-label disambiguation and result release (MYK9-805)', () => {
  beforeEach(() => {
    ownResults.current = new Map();
    vi.clearAllMocks();
  });

  it('adds the disambiguating word only to the class that collides with a same-trial sibling', () => {
    setMocks({
      entries: [
        makeEntry({ id: 'entry-real', classId: 'class-real' }),
        makeEntry({ id: 'entry-prelim', classId: 'class-prelim' }),
      ],
      classes: [
        makeClass({
          id: 'class-real',
          className: 'Interior Advanced',
          element: 'Interior',
          level: 'Advanced',
          section: undefined,
        }),
        makeClass({
          id: 'class-prelim',
          className: 'Interior Advanced Preliminary',
          element: 'Interior',
          level: 'Advanced',
          section: undefined,
        }),
      ],
    });

    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    const titleByClassId = new Map(result.current.allEntries.map(e => [e.classId, e.classTitle]));

    expect(titleByClassId.get('class-real')).toBe('Interior Advanced');
    expect(titleByClassId.get('class-prelim')).toBe('Interior Advanced Preliminary');
  });

  it('leaves an ordinary class name untouched when nothing in its trial collides', () => {
    setMocks({
      entries: [makeEntry({ id: 'entry-1', classId: CLASS_ID })],
      classes: [makeClass()],
    });

    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].classTitle).toBe('Container Novice A');
  });

  it('labels an unreleased result preliminary', () => {
    setMocks({
      entries: [
        makeEntry({
          id: 'entry-prelim',
          classId: 'class-prelim',
          competitionData: { qualified: true, time: '0:52.40', placement: '1' },
        }),
      ],
      classes: [
        makeClass({
          id: 'class-prelim',
          className: 'Interior Advanced Preliminary',
          results_released_at: null,
        }),
      ],
    });

    own('entry-prelim', { searchTimeSeconds: 52.4, finalPlacement: 1, resultsReleasedAt: null });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].result?.isPreliminary).toBe(true);
    // MYK9-2709: an unmasked own read still shows no placement before posting.
    expect(result.current.allEntries[0].result?.placement).toBeUndefined();
  });

  // MYK9-2709: posted is not final; the judge's initials are.
  it('still labels a posted result preliminary until the judge initials', () => {
    setMocks({
      entries: [
        makeEntry({
          id: 'entry-released',
          classId: CLASS_ID,
          competitionData: { qualified: true, time: '0:38.50' },
        }),
      ],
      classes: [makeClass({ id: CLASS_ID, results_released_at: '2026-10-24T15:00:00Z' })],
    });

    own('entry-released', { searchTimeSeconds: 38.5 });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].result?.isPreliminary).toBe(true);
  });

  it('does not label a posted and initialled result preliminary', () => {
    setMocks({
      entries: [
        makeEntry({
          id: 'entry-released',
          classId: CLASS_ID,
          competitionData: { qualified: true, time: '0:38.50' },
        }),
      ],
      classes: [makeClass({ id: CLASS_ID, results_released_at: '2026-10-24T15:00:00Z' })],
    });

    own('entry-released', { searchTimeSeconds: 38.5, judgeSignedOffAt: '2026-10-24T18:00:00Z' });
    const { result } = renderHook(() => useShowEntriesForUser(SHOW_ID));
    expect(result.current.allEntries[0].result?.isPreliminary).toBe(false);
  });
});
