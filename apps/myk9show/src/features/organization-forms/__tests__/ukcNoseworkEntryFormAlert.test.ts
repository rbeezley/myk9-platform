import { describe, expect, it } from 'vitest';
import { computeUKCEntryFormAlertMarks } from '../ukcNoseworkEntryFormGrid';

const entry = (level: string, entryStatus = 'confirmed') => ({
  id: level,
  trialId: 't',
  classId: 'c',
  element: 'Container',
  level,
  armband: 1,
  handler: null,
  handlerId: null,
  submittedAt: null,
  entryStatus,
});

describe('UKC entry form alert line (MYK9-3828)', () => {
  it('prints the alert for a Master or Elite entry', () => {
    const marks = computeUKCEntryFormAlertMarks({
      alertBehavior: 'Sits\nand stares',
      entries: [entry('Elite')],
    });
    expect(marks.map(mark => mark.text)).toEqual(['Sits and stares']);
  });

  it('leaves the line blank below Master, when withdrawn, or with nothing saved', () => {
    for (const dog of [
      { alertBehavior: 'Sits', entries: [entry('Novice')] },
      { alertBehavior: 'Sits', entries: [entry('Master', 'withdrawn')] },
      { alertBehavior: null, entries: [entry('Master')] },
    ]) {
      expect(computeUKCEntryFormAlertMarks(dog)).toEqual([]);
    }
  });
});
