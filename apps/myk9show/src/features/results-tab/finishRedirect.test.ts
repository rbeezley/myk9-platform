import { describe, expect, it } from 'vitest';

import type { SecretaryEntry } from '@/services/database/entries';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';
import { buildResultsClassRows } from './buildResultsClassRows';
import { finishRedirect } from './finishRedirect';

const SYNC = {
  _version: 1,
  _lastModified: new Date(0),
  _lastModifiedBy: '',
  _syncStatus: 'synced',
} as const;

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'Scheduled',
  ...SYNC,
} as SyncableTrial;

const level = (id: string, name: string): SyncableTrialClass =>
  ({
    id,
    element: 'Containers',
    level: name,
    section: '',
    judgeId: 'j1',
    judgeName: 'Pat Judge',
    startTime: '08:00',
    status: 'Completed',
    entries: 0,
    ...SYNC,
  }) as SyncableTrialClass;

const entry = (id: string, classId: string) =>
  ({
    id,
    class_id: classId,
    entry_status: 'confirmed',
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    armband: '101',
    dog: { id: `d-${id}`, name: 'Ranger', call_name: 'Rex' },
    handler: 'Jane Doe',
    handler_person: null,
    results_line: `${id}|line`,
  }) as unknown as SecretaryEntry;

const CHECKED = { at: '2026-10-10T15:45:00Z', by: 'auth-me' };
const RELEASED_AT = '2026-10-10T16:00:00Z';

/** Two classes, both scored and checked. `released` is how many of them are posted. */
function rowsWith(released: 0 | 1 | 2) {
  return buildResultsClassRows({
    trials: [trial],
    trialClasses: { 'trial-1': [level('c1', 'Novice'), level('c2', 'Open')] },
    verifiedByClassId: new Map([
      ['c1', CHECKED],
      ['c2', CHECKED],
    ]),
    releasedAtByClassId: new Map<string, string | null>([
      ['c1', released >= 1 ? RELEASED_AT : null],
      ['c2', released >= 2 ? RELEASED_AT : null],
    ]),
    paperworkByClassId: new Map(),
    entries: [entry('e1', 'c1'), entry('e2', 'c2')],
  });
}

const redirect = (search: string, rows = rowsWith(0)) =>
  finishRedirect({ showId: 'show-1', params: new URLSearchParams(search), rows, trials: [trial] });

describe('finishRedirect', () => {
  it('stays on Finish when the link names neither a class nor a line', () => {
    expect(redirect('')).toBeNull();
    expect(redirect('view=leaderboard')).toBeNull();
    expect(redirect('classId=%20')).toBeNull();
  });

  it('sends a known classId to Show Desk on that class and its day', () => {
    expect(redirect('classId=c2')).toBe('/shows/show-1?day=2026-10-10&focus=c2');
  });

  it('keeps the class when an old status filter rides along', () => {
    expect(redirect('status=all&classId=c1')).toBe('/shows/show-1?day=2026-10-10&focus=c1');
  });

  it('keeps an unknown classId named, so Show Desk reports it instead of opening another class', () => {
    expect(redirect('classId=gone')).toBe('/shows/show-1?focus=gone');
  });

  it('a classId wins over a left line', () => {
    expect(redirect('classId=c1&left=unreleased')).toBe('/shows/show-1?day=2026-10-10&focus=c1');
  });

  it('lists the classes an unposted line counted, on every day', () => {
    const href = redirect('left=unreleased');
    expect(href).not.toBeNull();
    const url = new URL(href!, 'http://desk.test');
    expect(url.pathname).toBe('/shows/show-1');
    expect(url.searchParams.get('class')?.split(',').sort()).toEqual(['c1', 'c2']);
    expect(url.searchParams.get('focus')).toBeNull();
  });

  it('opens Show Desk on the one class a line counted, on its day', () => {
    expect(redirect('left=unreleased', rowsWith(1))).toBe(
      '/shows/show-1?day=2026-10-10&class=c2&focus=c2'
    );
  });

  it('sends the to-print line to the posted classes still to print', () => {
    expect(redirect('left=to-print', rowsWith(1))).toBe(
      '/shows/show-1?day=2026-10-10&class=c1&focus=c1'
    );
  });

  it.each(['akc-judge-initials', 'ukc-judge-signature'])(
    'sends the %s line to the judge-day rows',
    left => {
      expect(redirect(`left=${left}`)).toBe('/shows/show-1/results#judge-days');
    }
  );

  it('sends a line that is now done, or one it does not know, to the bare Finish address', () => {
    expect(redirect('left=unreleased', rowsWith(2))).toBe('/shows/show-1/results');
    expect(redirect('left=no-such-line')).toBe('/shows/show-1/results');
  });
});
