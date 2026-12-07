import { describe, expect, it } from 'vitest';
import {
  deviceOwner,
  groupRefusedScores,
  refusedHeading,
  type RefusedScoreRecord,
} from './refusedScoreRows';

function record(overrides: Partial<RefusedScoreRecord>): RefusedScoreRecord {
  return {
    id: 'r-1',
    entry_id: 'e-1',
    class_id: 'c-1',
    class_name: 'Container Novice A',
    armband: '101',
    dog_call_name: 'Willow',
    fields: { is_scored: true, result_status: 'qualified', search_time_seconds: 45 },
    reason: 'A Qualified needs a time.',
    failure_kind: 'permanent',
    reporter_role: 'judge',
    reporter_name: 'Pat Donovan',
    reported_at: '2026-12-06T15:00:00Z',
    ...overrides,
  };
}

describe('Show Desk refused scores (MYK9-2017)', () => {
  it('says how many scores from whose device were refused', () => {
    expect(refusedHeading(2, "Pat Donovan's device")).toBe(
      "2 scores from Pat Donovan's device were refused"
    );
    expect(refusedHeading(1, "Pat Donovan's device")).toBe(
      "1 score from Pat Donovan's device was refused"
    );
  });

  it('names the device by the judge, the admin code, or neither', () => {
    expect(deviceOwner({ reporter_name: 'Pat Donovan', reporter_role: 'judge' })).toBe(
      "Pat Donovan's device"
    );
    expect(deviceOwner({ reporter_name: null, reporter_role: 'admin' })).toBe(
      "the ring admin code's device"
    );
    expect(deviceOwner({ reporter_name: '  ', reporter_role: null })).toBe("a judge's device");
  });

  it('groups by device and lists each dog with its score and why', () => {
    const groups = groupRefusedScores(
      [
        record({
          id: 'r-2',
          entry_id: 'e-2',
          armband: '102',
          dog_call_name: 'Scout',
          reported_at: '2026-12-06T15:05:00Z',
        }),
        record({}),
        record({
          id: 'r-3',
          entry_id: 'e-3',
          reporter_name: 'Lee Okafor',
          reported_at: '2026-12-06T15:10:00Z',
        }),
      ],
      false
    );

    expect(groups.map(g => g.heading)).toEqual([
      "2 scores from Pat Donovan's device were refused",
      "1 score from Lee Okafor's device was refused",
    ]);
    const [first] = groups[0]?.rows ?? [];
    expect(first).toMatchObject({
      id: 'r-1',
      entryId: 'e-1',
      classId: 'c-1',
      dogLabel: '101 Willow',
      className: 'Container Novice A',
      why: 'A Qualified needs a time.',
    });
    expect(first?.scoreRows).toContainEqual({ label: 'Time', value: '0:45.00' });
    expect(groups[0]?.rows.map(r => r.dogLabel)).toEqual(['101 Willow', '102 Scout']);
  });

  it('shows a row whose stored values are not an object with the result alone', () => {
    const [group] = groupRefusedScores(
      [record({ fields: null, armband: null, dog_call_name: null })],
      false
    );
    expect(group?.rows[0]?.dogLabel).toBe('A dog');
    expect(group?.rows[0]?.scoreRows).toEqual([{ label: 'Result', value: 'Scored' }]);
  });
});
