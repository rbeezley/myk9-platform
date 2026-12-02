import { describe, expect, it } from 'vitest';

import { buildJudgeReviews } from '@/features/show-map/cockpit/trialPacket/judgeReview';
import type { SecretaryEntry } from '@/services/database/entries';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';

import { buildResultsClassRows } from './buildResultsClassRows';

const SYNC = {
  _version: 1,
  _lastModified: new Date(0),
  _lastModifiedBy: '',
  _syncStatus: 'synced',
} as const;

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Fall Trial',
  trialDate: '2026-12-06',
  trialNumber: '1',
  status: 'Scheduled',
  ...SYNC,
} as SyncableTrial;

function trialClass(id: string, overrides: Partial<SyncableTrialClass> = {}): SyncableTrialClass {
  return {
    id,
    element: 'Containers',
    level: 'Novice',
    section: '',
    judgeId: 'judge-1',
    judgeName: 'Pat Donovan',
    startTime: '09:00',
    status: 'Completed',
    entries: 0,
    ...SYNC,
    ...overrides,
  } as SyncableTrialClass;
}

function entry(id: string, classId: string, fields: Record<string, unknown> = {}): SecretaryEntry {
  return {
    id,
    class_id: classId,
    entry_status: 'confirmed',
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    armband: id,
    final_placement: null,
    search_time_seconds: null,
    total_faults: null,
    dog: { id: `dog-${id}`, name: `Dog ${id}`, call_name: null },
    handler: null,
    handler_person: null,
    ...fields,
  } as unknown as SecretaryEntry;
}

const SIGNED = '2026-12-06T20:00:00Z';

function patFor(
  secondClass: Partial<SyncableTrialClass>,
  entries: SecretaryEntry[],
  signedOff = SIGNED
) {
  const rows = buildResultsClassRows({
    trials: [trial],
    trialClasses: {
      'trial-1': [
        trialClass('novice-a', { judgeSignedOffAt: SIGNED }),
        trialClass('novice-b', { startTime: '10:00', judgeSignedOffAt: signedOff, ...secondClass }),
      ],
    },
    releasedAtByClassId: new Map(),
    paperworkByClassId: new Map(),
    entries: [entry('1', 'novice-a'), ...entries],
  });
  const judges = buildJudgeReviews({ rows, entryInfo: [], correctionsByEntryId: new Map() });
  return { rows, pat: judges.find(judge => judge.judgeName === 'Pat Donovan')! };
}

describe('MYK9-2705: a class with no dogs does not stop the judge reaching "all initialled"', () => {
  it.each(['Completed', 'In Progress', 'Scheduled'] as const)(
    'a class with no entries at all (%s) needs no initials and is not counted',
    status => {
      const { rows, pat } = patFor({ status, judgeSignedOffAt: undefined }, []);

      expect(rows.find(row => row.id === 'novice-b')).toMatchObject({
        phase: 'no-dogs',
        takesJudgeSignOff: false,
      });
      expect(pat.classes.map(item => item.classId)).toEqual(['novice-a']);
      expect(pat).toMatchObject({ done: true, initialled: true, finishedCount: 1 });
    }
  );

  it('a class whose entered dogs were all absent still owes the judge initials', () => {
    const absent = entry('2', 'novice-b', { entry_status: 'absent', is_scored: false });
    const { pat } = patFor({ judgeSignedOffAt: undefined }, [absent]);

    expect(pat.classes.map(item => item.classId)).toEqual(['novice-a', 'novice-b']);
    expect(pat).toMatchObject({ done: true, initialled: false, finishedCount: 2 });
  });

  it('and reads all initialled once that all-absent class is signed too', () => {
    const absent = entry('2', 'novice-b', { entry_status: 'absent', is_scored: false });
    const { pat } = patFor({}, [absent]);

    expect(pat).toMatchObject({ done: true, initialled: true, finishedCount: 2 });
  });
});

describe('MYK9-2705: a class whose only entry was moved up (retired source record)', () => {
  it('is not a live entry: it needs no initials and the judge reads all initialled', () => {
    const moved = entry('3', 'novice-b', { entry_status: 'moved', is_scored: false });
    const { rows, pat } = patFor({ judgeSignedOffAt: undefined }, [moved]);

    expect(rows.find(row => row.id === 'novice-b')).toMatchObject({
      phase: 'no-dogs',
      takesJudgeSignOff: false,
    });
    expect(pat.classes.map(item => item.classId)).toEqual(['novice-a']);
    expect(pat).toMatchObject({ done: true, initialled: true, finishedCount: 1 });
  });
});

describe('MYK9-2705: a class whose only entries were declined (not accepted)', () => {
  it('has no dogs to judge: it needs no initials and the judge reads all initialled', () => {
    const declined = entry('4', 'novice-b', { entry_status: 'not_accepted', is_scored: false });
    const { rows, pat } = patFor({ judgeSignedOffAt: undefined }, [declined]);

    expect(rows.find(row => row.id === 'novice-b')).toMatchObject({
      phase: 'no-dogs',
      takesJudgeSignOff: false,
    });
    expect(pat.classes.map(item => item.classId)).toEqual(['novice-a']);
    expect(pat).toMatchObject({ done: true, initialled: true, finishedCount: 1 });
  });
});
