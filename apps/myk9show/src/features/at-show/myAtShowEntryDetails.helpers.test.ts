import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type OwnShowResult,
  buildMyAtShowEntryDetails,
  deriveAtShowNextAction,
  deriveAtShowQueueLine,
  isAwaitingPlaceInLine,
  isExhibitorOnlyForAtShow,
  type AtShowClassSummary,
  type AtShowEntryDetail,
  type AtShowTrialSummary,
} from './myAtShowEntryDetails.helpers';
import type { ReplicatedEntry } from '@/services/replication';
import { UserRole } from '@/types/auth-types';

const noTrials: ReadonlyMap<string, AtShowTrialSummary> = new Map();

const entries: ReplicatedEntry[] = [
  {
    id: 'entry-1',
    showId: 'show-1',
    classId: 'class-1',
    dogCallName: 'Rex',
    armband: '101',
    checkInStatus: 'no-status',
    runOrder: 3,
    isScored: false,
  },
  {
    id: 'entry-2',
    showId: 'show-1',
    classId: 'class-2',
    dogCallName: 'Bella',
    armband: '202',
    checkInStatus: 'checked-in',
    runOrder: undefined,
    isScored: false,
  },
  {
    id: 'entry-3',
    showId: 'show-1',
    classId: undefined,
    dogCallName: 'Duke',
    armband: undefined,
    checkInStatus: 'no-status',
    isScored: true,
  },
  // Not owned — must never appear in the output.
  {
    id: 'entry-unowned',
    showId: 'show-1',
    classId: 'class-1',
    dogCallName: 'Not Mine',
    isScored: false,
  },
];

const classesById = new Map<string, AtShowClassSummary>([
  [
    'class-1',
    {
      className: 'Novice Container',
      classStatus: 'in_progress',
      expectedStartLabel: '10:15 AM',
      isRevisedStart: true,
    },
  ],
]);

const trialWithLabel: ReadonlyMap<string, AtShowTrialSummary> = new Map([
  ['trial-1', { date: '2026-09-27', timezone: 'America/Chicago', label: 'Trial 2 · Sun, Sep 27' }],
]);

describe('buildMyAtShowEntryDetails', () => {
  // MYK9-1026: the row's result comes from the exhibitor's own masked read
  // (`getUserEntries`, the source My Entries uses), never from the raw show
  // replica, which a staff session on the same device may have filled unmasked.
  const ownScored: ReplicatedEntry = { id: 'scored-1', classId: 'class-1', dogCallName: 'Ranger' };
  const classAt = (resultsReleasedAt: string | null) =>
    new Map<string, AtShowClassSummary>([
      ['class-1', { className: 'Novice Container', classStatus: 'completed', resultsReleasedAt }],
    ]);
  const ownResult = (
    resultsReleasedAt: string | null,
    judgeSignedOffAt: string | null = null
  ): ReadonlyMap<string, OwnShowResult> =>
    new Map([
      [
        'scored-1',
        {
          isScored: true,
          resultStatus: 'qualified',
          searchTimeSeconds: 58,
          totalFaults: 2,
          finalPlacement: null,
          resultsReleasedAt,
          judgeSignedOffAt,
        },
      ],
    ]);

  it.each(['', 'Not/AZone'])(
    'reads a %j trial timezone as America/New_York on the detail',
    timezone => {
      const trials: ReadonlyMap<string, AtShowTrialSummary> = new Map([
        ['trial-1', { date: '2026-09-27', timezone }],
      ]);
      const entry: ReplicatedEntry = {
        id: 'scored-1',
        classId: 'class-1',
        trialId: 'trial-1',
        dogCallName: 'Ranger',
      };
      const [detail] = buildMyAtShowEntryDetails(
        [entry],
        new Set(['scored-1']),
        classAt(null),
        trials,
        undefined,
        new Date('2026-09-27T18:00:00Z')
      );
      expect(detail?.trialTimezone).toBe('America/New_York');
    }
  );

  // MYK9-2709: posted is not final until the judge initials.
  it('labels a posted own result preliminary until the judge initials', () => {
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt('2026-10-06T15:00:00Z'),
        noTrials,
        ownResult('2026-10-06T15:00:00Z')
      )[0]
    ).toMatchObject({ resultStatus: 'qualified', isPreliminary: true });
  });

  it('shows a posted and initialled own result as final', () => {
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt('2026-10-06T15:00:00Z'),
        noTrials,
        ownResult('2026-10-06T15:00:00Z', '2026-10-06T18:00:00Z')
      )[0]
    ).toMatchObject({
      resultStatus: 'qualified',
      resultTimeSeconds: 58,
      resultFaults: 2,
      isPreliminary: false,
    });
  });

  it('shows an unreleased own result labelled preliminary', () => {
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt(null),
        noTrials,
        ownResult(null)
      )[0]
    ).toMatchObject({ resultStatus: 'qualified', resultTimeSeconds: 58, isPreliminary: true });
  });

  it('says where a released own result placed, of the dogs that ran', () => {
    const placed = new Map<string, OwnShowResult>([
      [
        'scored-1',
        {
          isScored: true,
          resultStatus: 'qualified',
          searchTimeSeconds: 52.4,
          totalFaults: 0,
          finalPlacement: 2,
          resultsReleasedAt: '2026-10-06T15:00:00Z',
          classScoredCount: 14,
        },
      ],
    ]);
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt('2026-10-06T15:00:00Z'),
        noTrials,
        placed
      )[0]?.resultLine
    ).toBe('Qualified, 0:52.40, 2nd of 14');
  });

  it('makes no placement claim for an unreleased own result', () => {
    const unreleased = new Map<string, OwnShowResult>([
      [
        'scored-1',
        {
          isScored: true,
          resultStatus: 'qualified',
          searchTimeSeconds: 52.4,
          totalFaults: 0,
          finalPlacement: 2,
          resultsReleasedAt: null,
          classScoredCount: 14,
        },
      ],
    ]);
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt(null),
        noTrials,
        unreleased
      )[0]
    ).toMatchObject({ resultLine: 'Qualified, 0:52.40', isPreliminary: true });
  });

  it("trusts the own read's unreleased state over a stale class release time", () => {
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt('2026-10-06T15:00:00Z'),
        noTrials,
        ownResult(null)
      )[0]
    ).toMatchObject({ resultStatus: 'qualified', isPreliminary: true });
  });

  it('never reads a result from the raw show replica', () => {
    const unmaskedReplicaRow: ReplicatedEntry = {
      ...ownScored,
      isScored: true,
      resultStatus: 'qualified',
      searchTimeSeconds: 58,
    };
    expect(
      buildMyAtShowEntryDetails(
        [unmaskedReplicaRow],
        new Set(['scored-1']),
        classAt('2026-10-06T15:00:00Z'),
        noTrials
      )[0]
    ).toMatchObject({ resultStatus: null, resultTimeSeconds: null });
  });

  it('shows nothing when the own read withheld the result, or for an unowned entry', () => {
    const withheld: ReadonlyMap<string, OwnShowResult> = new Map([
      [
        'scored-1',
        {
          isScored: true,
          resultStatus: null,
          searchTimeSeconds: null,
          totalFaults: null,
          finalPlacement: null,
          resultsReleasedAt: null,
        },
      ],
    ]);
    expect(
      buildMyAtShowEntryDetails(
        [ownScored],
        new Set(['scored-1']),
        classAt(null),
        noTrials,
        withheld
      )[0]
    ).toMatchObject({ resultStatus: null, resultTimeSeconds: null, resultFaults: null });
    expect(
      buildMyAtShowEntryDetails([ownScored], new Set(), classAt(null), noTrials, ownResult(null))
    ).toEqual([]);
  });

  it('only includes owned entries, in entry order', () => {
    const details = buildMyAtShowEntryDetails(
      entries,
      new Set(['entry-1', 'entry-2', 'entry-3']),
      classesById,
      noTrials
    );

    expect(details.map(d => d.entryId)).toEqual(['entry-1', 'entry-2', 'entry-3']);
  });

  it('resolves class name from the already-loaded class summary map', () => {
    const details = buildMyAtShowEntryDetails(entries, new Set(['entry-1']), classesById, noTrials);

    expect(details[0]).toMatchObject({
      dogName: 'Rex',
      armband: '101',
      className: 'Novice Container',
      expectedStartLabel: '10:15 AM',
      isRevisedStart: true,
      hasRunOrder: true,
      // A class summary with no `selfCheckinState` answer yet is 'unknown' —
      // never 'allowed' — so a class the cascade hasn't resolved never
      // exposes Check In on its own (MYK9-800 follow-up P1 fix).
      selfCheckinState: 'unknown',
    });
  });

  it("carries a class's resolved self-check-in cascade onto the entry detail (MYK9-800 follow-up)", () => {
    const withDisabledCheckin = new Map<string, AtShowClassSummary>([
      [
        'class-1',
        {
          className: 'Novice Container',
          classStatus: 'in_progress',
          selfCheckinState: 'not-allowed',
        },
      ],
    ]);

    const details = buildMyAtShowEntryDetails(
      entries,
      new Set(['entry-1']),
      withDisabledCheckin,
      noTrials
    );

    expect(details[0]).toMatchObject({ selfCheckinState: 'not-allowed' });
  });

  it("carries an 'allowed' resolved cascade onto the entry detail", () => {
    const withAllowedCheckin = new Map<string, AtShowClassSummary>([
      [
        'class-1',
        { className: 'Novice Container', classStatus: 'in_progress', selfCheckinState: 'allowed' },
      ],
    ]);

    const details = buildMyAtShowEntryDetails(
      entries,
      new Set(['entry-1']),
      withAllowedCheckin,
      noTrials
    );

    expect(details[0]).toMatchObject({ selfCheckinState: 'allowed' });
  });

  it("carries the trial's rendered heading onto the entry detail so the row can show trial date + number (MYK9-800 walk finding #2)", () => {
    const withTrialId: ReplicatedEntry[] = [
      { id: 'entry-t1', showId: 'show-1', classId: 'class-1', trialId: 'trial-1', isScored: false },
    ];

    const details = buildMyAtShowEntryDetails(
      withTrialId,
      new Set(['entry-t1']),
      classesById,
      trialWithLabel,
      new Map(),
      new Date('2026-09-27T17:00:00Z') // midday Chicago on the trial's own date, well clear of the day-filter's midnight edge
    );

    expect(details[0]).toMatchObject({ trialLabel: 'Trial 2 · Sun, Sep 27' });
  });

  it('leaves className null when the class is not in the summary map yet (running order not posted)', () => {
    const details = buildMyAtShowEntryDetails(entries, new Set(['entry-2']), classesById, noTrials);

    expect(details[0]).toMatchObject({ className: null, hasRunOrder: false });
  });

  it('falls back to a generic dog label when the call name is missing', () => {
    const noNameEntries: ReplicatedEntry[] = [{ id: 'entry-x', showId: 'show-1', isScored: false }];
    const details = buildMyAtShowEntryDetails(
      noNameEntries,
      new Set(['entry-x']),
      classesById,
      noTrials
    );

    expect(details[0]?.dogName).toBe('Your dog');
  });
});

describe('buildMyAtShowEntryDetails — trial-day filtering (MYK9-800)', () => {
  // The seeded 'Heartland Scent Work Week' shape: one trial per day, Fri
  // Sep 25 through Thu Oct 1 2026, America/Chicago — with Willow entered in
  // every trial, exactly as the failing show reported the bug.
  const WEEK_DATES = [
    '2026-09-25',
    '2026-09-26',
    '2026-09-27',
    '2026-09-28',
    '2026-09-29',
    '2026-09-30',
    '2026-10-01',
  ];
  const TIMEZONE = 'America/Chicago';

  function weekEntries(): ReplicatedEntry[] {
    return WEEK_DATES.map((_, index) => ({
      id: `entry-day-${index + 1}`,
      showId: 'show-week',
      classId: `class-day-${index + 1}`,
      trialId: `trial-day-${index + 1}`,
      dogCallName: 'Willow',
      armband: '100',
      checkInStatus: 'no-status',
      runOrder: 3,
      isScored: false,
    }));
  }

  function weekTrials(): ReadonlyMap<string, AtShowTrialSummary> {
    return new Map(
      WEEK_DATES.map((date, index) => [`trial-day-${index + 1}`, { date, timezone: TIMEZONE }])
    );
  }

  function weekClasses(): ReadonlyMap<string, AtShowClassSummary> {
    return new Map(
      WEEK_DATES.map((_, index) => [
        `class-day-${index + 1}`,
        {
          className: `Day ${index + 1} Class`,
          classStatus: 'not_started',
          selfCheckinState: 'allowed' as const,
        },
      ])
    );
  }

  const ownEntryIds = new Set(weekEntries().map(e => e.id));

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns exactly the day-2 entry when the clock reads day 2, and never offers check-in for the rest', () => {
    // Midday Chicago on day 2 (Sep 26) — well clear of any midnight edge.
    vi.setSystemTime(new Date('2026-09-26T17:00:00Z'));

    const details = buildMyAtShowEntryDetails(
      weekEntries(),
      ownEntryIds,
      weekClasses(),
      weekTrials()
    );

    expect(details.map(d => d.entryId)).toEqual(['entry-day-2']);
    for (const detail of details) {
      expect(deriveAtShowNextAction(detail)).toEqual({ kind: 'check-in' });
    }
  });

  it('picks the trial day in the TRIAL zone, not the UTC day, right after Chicago midnight rolls over', () => {
    // 02:00 UTC on Sep 26 is 21:00 CDT on Sep 25 — UTC has already rolled to
    // the 26th, but Chicago has not. Day 2 (Sep 26) must NOT show yet.
    vi.setSystemTime(new Date('2026-09-26T02:00:00Z'));
    const beforeChicagoMidnight = buildMyAtShowEntryDetails(
      weekEntries(),
      ownEntryIds,
      weekClasses(),
      weekTrials()
    );
    expect(beforeChicagoMidnight.map(d => d.entryId)).toEqual(['entry-day-1']);

    // 08:00 UTC on Sep 26 is 03:00 CDT on Sep 26 — Chicago has now rolled
    // over, so day 2 becomes the only entry shown.
    vi.setSystemTime(new Date('2026-09-26T08:00:00Z'));
    const afterChicagoMidnight = buildMyAtShowEntryDetails(
      weekEntries(),
      ownEntryIds,
      weekClasses(),
      weekTrials()
    );
    expect(afterChicagoMidnight.map(d => d.entryId)).toEqual(['entry-day-2']);
  });

  it('keeps an entry whose trial has not synced yet rather than hiding it', () => {
    vi.setSystemTime(new Date('2026-09-26T17:00:00Z'));

    const details = buildMyAtShowEntryDetails(
      weekEntries(),
      ownEntryIds,
      weekClasses(),
      new Map() // no trial data available yet
    );

    expect(details.map(d => d.entryId)).toEqual(weekEntries().map(e => e.id));
  });
});

describe('deriveAtShowNextAction', () => {
  const base: AtShowEntryDetail = {
    entryId: 'e',
    classId: 'class-1',
    dogName: 'Rex',
    armband: '101',
    checkInStatus: 'no-status',
    className: 'Novice Container',
    expectedStartLabel: null,
    isRevisedStart: false,
    hasRunOrder: true,
    isScored: false,
    resultStatus: null,
    resultTimeSeconds: null,
    resultFaults: null,
    isPreliminary: false,
    selfCheckinState: 'allowed',
    trialLabel: null,
  };

  it('recommends check-in when the class is posted and the exhibitor has not checked in', () => {
    expect(deriveAtShowNextAction(base)).toEqual({ kind: 'check-in' });
  });

  it('does not offer check-in for a cancelled class (MYK9-1847)', () => {
    expect(deriveAtShowNextAction({ ...base, isCancelled: true })).toEqual({
      kind: 'view-class',
    });
    expect(deriveAtShowNextAction({ ...base, isCancelled: false })).toEqual({
      kind: 'check-in',
    });
  });

  it('recommends waiting when the running order is not posted yet', () => {
    expect(deriveAtShowNextAction({ ...base, hasRunOrder: false, className: null })).toEqual({
      kind: 'wait-running-order',
    });
  });

  it('recommends waiting when there is no class id at all', () => {
    expect(deriveAtShowNextAction({ ...base, classId: null, className: null })).toEqual({
      kind: 'wait-running-order',
    });
  });

  it('does not recommend a check-in tap once already checked in', () => {
    expect(deriveAtShowNextAction({ ...base, checkInStatus: 'checked-in' })).toEqual({
      kind: 'view-class',
    });
  });

  it('recommends nothing further once scored', () => {
    expect(
      deriveAtShowNextAction({ ...base, isScored: true, checkInStatus: 'checked-in' })
    ).toEqual({
      kind: 'scored',
    });
  });

  // MYK9-800 follow-up: the owner's production walk hit "Check-in failed —
  // ask the secretary to check you in" after tapping a Check In button the
  // page had no business offering. `self_checkin_entry` (the RPC this button
  // calls) refuses the write whenever the class/trial/show visibility
  // cascade has self-check-in off, but `deriveAtShowNextAction` never
  // consulted that cascade before this fix — it offered Check In on
  // `hasRunOrder` alone. This pins the client and the server to the same
  // rule so the button never promises a write the RPC will reject.
  it('never offers a check-in tap the self_checkin_entry RPC would refuse', () => {
    expect(deriveAtShowNextAction({ ...base, selfCheckinState: 'not-allowed' })).toEqual({
      kind: 'self-checkin-disabled',
    });
  });

  // MYK9-800 follow-up P1 (Codex): a batch-query error or an offline device
  // must never fall through to 'check-in' — that is the exact bug the P1
  // caught. This assertion is red on 73dec6f89 (that commit has no
  // 'unknown' state; a missing/errored answer resolves to 'check-in' there)
  // and green after the tri-state fix.
  it('never offers a check-in tap while the cascade is unresolved (error, loading, or offline)', () => {
    expect(deriveAtShowNextAction({ ...base, selfCheckinState: 'unknown' })).toEqual({
      kind: 'self-checkin-unknown',
    });
  });

  it('still waits for the running order before mentioning self-check-in at all', () => {
    // No run order AND self-check-in disabled — the running-order message is
    // the more actionable one (there is nothing to check into yet).
    expect(
      deriveAtShowNextAction({
        ...base,
        hasRunOrder: false,
        className: null,
        selfCheckinState: 'not-allowed',
      })
    ).toEqual({ kind: 'wait-running-order' });
  });

  it('still waits for the running order over an unresolved self-check-in cascade', () => {
    expect(
      deriveAtShowNextAction({
        ...base,
        hasRunOrder: false,
        className: null,
        selfCheckinState: 'unknown',
      })
    ).toEqual({ kind: 'wait-running-order' });
  });
});

describe('isExhibitorOnlyForAtShow', () => {
  function hasRoleFrom(roles: UserRole[]) {
    return (role: UserRole) => roles.includes(role);
  }

  it('is true for an exhibitor-only account', () => {
    expect(isExhibitorOnlyForAtShow(hasRoleFrom([UserRole.EXHIBITOR]))).toBe(true);
  });

  it('is false for a secretary who also exhibits (keeps the class-first default)', () => {
    expect(isExhibitorOnlyForAtShow(hasRoleFrom([UserRole.EXHIBITOR, UserRole.SECRETARY]))).toBe(
      false
    );
  });

  it('is false for a judge, club admin, chairman, steward, or site admin', () => {
    for (const staffRole of [
      UserRole.JUDGE,
      UserRole.CLUB_ADMIN,
      UserRole.CHAIRMAN,
      UserRole.STEWARD,
      UserRole.SITE_ADMIN,
    ]) {
      expect(isExhibitorOnlyForAtShow(hasRoleFrom([staffRole]))).toBe(false);
    }
  });

  it('is false for an account without the exhibitor role at all', () => {
    expect(isExhibitorOnlyForAtShow(hasRoleFrom([]))).toBe(false);
  });
});

describe('place in line on a paper class (MYK9-1970)', () => {
  const detail = {
    entryId: 'e1',
    classId: 'c1',
    dogName: 'Juni',
    armband: '1',
    checkInStatus: 'checked-in',
    className: 'Container Novice',
    expectedStartLabel: null,
    isRevisedStart: false,
    hasRunOrder: true,
    isScored: false,
    resultStatus: null,
    resultTimeSeconds: null,
    resultFaults: null,
    isPreliminary: false,
    selfCheckinState: 'allowed',
    trialLabel: null,
  } satisfies AtShowEntryDetail;

  it('reads a paper class as a position, never a countdown, when the server answers', () => {
    expect(deriveAtShowQueueLine(detail, { place: 7, claimState: 'paper' })).toEqual({
      kind: 'paper',
      place: 7,
    });
    expect(deriveAtShowQueueLine(detail, { place: 7, claimState: 'stale' })).toEqual({
      kind: 'stale',
    });
    expect(deriveAtShowQueueLine(detail, { place: 7, claimState: 'live' })).toEqual({
      kind: 'waiting',
      place: 7,
    });
  });

  it('shows the paper line before check-in too, but not without a posted order (MYK9-1970)', () => {
    const preCheckIn = { ...detail, checkInStatus: 'no-status' as const, scoresOnPaper: true };
    expect(deriveAtShowQueueLine(preCheckIn, undefined)).toEqual({ kind: 'paper' });
    expect(deriveAtShowQueueLine({ ...preCheckIn, hasRunOrder: false }, undefined)).toBeNull();
    expect(deriveAtShowQueueLine({ ...preCheckIn, scoresOnPaper: false }, undefined)).toBeNull();
  });

  it('shows the paper line with no place for a class this device holds as paper', () => {
    expect(deriveAtShowQueueLine({ ...detail, scoresOnPaper: true }, undefined)).toEqual({
      kind: 'paper',
    });
  });

  it('says nothing about a place for a Pending dog, checked in or on paper (MYK9-2391)', () => {
    const pending = { ...detail, awaitingApproval: true };
    expect(deriveAtShowQueueLine(pending, undefined)).toBeNull();
    expect(deriveAtShowQueueLine({ ...pending, scoresOnPaper: true }, undefined)).toBeNull();
    expect(
      deriveAtShowQueueLine(
        { ...pending, checkInStatus: 'no-status' as const, scoresOnPaper: true },
        undefined
      )
    ).toBeNull();
    expect(isAwaitingPlaceInLine(pending)).toBe(false);
    expect(isAwaitingPlaceInLine(detail)).toBe(true);
  });

  it('flags a Pending entry as awaiting approval when the details are built', () => {
    const row = {
      ...entries[0],
      entryStatus: 'pending',
    } as ReplicatedEntry;
    const [built] = buildMyAtShowEntryDetails([row], new Set([row.id]), classesById, noTrials);
    expect(built?.awaitingApproval).toBe(true);
  });

  it('says nothing about a place, and offers no check-in, for a settled dog (MYK9-2788)', () => {
    const settled = { ...detail, isSettled: true };
    expect(deriveAtShowQueueLine(settled, { place: 2, claimState: 'live' })).toBeNull();
    expect(deriveAtShowQueueLine({ ...settled, scoresOnPaper: true }, undefined)).toBeNull();
    expect(isAwaitingPlaceInLine(settled)).toBe(false);
    expect(deriveAtShowNextAction({ ...settled, checkInStatus: 'no-status' as const })).toEqual({
      kind: 'view-class',
    });
  });

  it("flags a dog the server calls finished as settled, never from the replica's result", () => {
    const finished = { ...entries[0], isFinished: true } as ReplicatedEntry;
    const [built] = buildMyAtShowEntryDetails(
      [finished],
      new Set([finished.id]),
      classesById,
      noTrials
    );
    expect(built?.isSettled).toBe(true);
    // The result itself still shows only from the exhibitor's masked own read.
    expect(built?.resultStatus).toBeNull();
    // A recorded Withdrawn result is accounted for, like Absent (MYK9-2770).
    const staffLeftover = { ...entries[0], resultStatus: 'withdrawn' } as ReplicatedEntry;
    const [withdrawnResult] = buildMyAtShowEntryDetails(
      [staffLeftover],
      new Set([staffLeftover.id]),
      classesById,
      noTrials
    );
    expect(withdrawnResult?.isSettled).toBe(true);
    // A score reset on this device (result back to 'pending') wins over a flag synced before it.
    const reset = { ...entries[0], isFinished: true, resultStatus: 'pending' } as ReplicatedEntry;
    const [cleared] = buildMyAtShowEntryDetails(
      [reset],
      new Set([reset.id]),
      classesById,
      noTrials
    );
    expect(cleared?.isSettled).toBeUndefined();
    // Once released, the own read names the result and the dog stays settled (Codex round 4).
    const released = { ...entries[0], isFinished: true, resultStatus: 'absent' } as ReplicatedEntry;
    const ownAbsent = new Map([
      [
        released.id,
        {
          isScored: false,
          resultStatus: 'absent',
          searchTimeSeconds: null,
          totalFaults: null,
          finalPlacement: null,
          resultsReleasedAt: '2026-12-05T12:00:00Z',
          serverConfirmed: true,
        },
      ],
    ]);
    const [stillSettled] = buildMyAtShowEntryDetails(
      [released],
      new Set([released.id]),
      classesById,
      noTrials,
      ownAbsent
    );
    expect(stillSettled?.isSettled).toBe(true);
    // The own read is not a second source: a stale replica `pending` or a cached own outcome never
    // flips the replica's verdict either way (MYK9-2826, owner choice "replica row only").
    const [resetAfterAbsent] = buildMyAtShowEntryDetails(
      [reset],
      new Set([reset.id]),
      classesById,
      noTrials,
      new Map([[reset.id, { ...ownAbsent.get(released.id)! }]])
    );
    expect(resetAfterAbsent?.isSettled).toBeUndefined();
    // Offline the own read masks the released result; the replica's flag still settles it (round 5).
    const [offline] = buildMyAtShowEntryDetails(
      [released],
      new Set([released.id]),
      classesById,
      noTrials
    );
    expect(offline?.isSettled).toBe(true);
    expect(offline?.resultStatus).toBeNull();
  });
});
