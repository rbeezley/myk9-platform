import { describe, expect, it } from 'vitest';
import {
  classToFormData,
  formDataToClass,
  formDataToTrialClass,
  trialClassToFormData,
} from '@/components/panels/edit/ClassEditPanel.helpers';
import type { ClassInput } from '@/store/classStore';
import {
  mapClassInputToUpdate,
  mapDatabaseToClass,
  mapReplicatedClassToDbRow,
  type DbClassWithRelations,
} from '../classMappers';

function createDbClass(status: string | null): DbClassWithRelations {
  return {
    id: 'class-1',
    trial_id: 'trial-1',
    name: 'Interior Novice A',
    status,
    start_time: null,
    class_number: '101',
    description: null,
    element: 'Interior',
    level: 'Novice',
    section: 'A',
    entry_fee: null,
    max_entries: null,
    jump_heights: null,
    display_order: null,
    results_released_at: null,
    updated_at: '2026-06-05T12:00:00.000Z',
    created_at: '2026-06-05T12:00:00.000Z',
    trial: {
      name: 'Spring Trial',
      date: '2026-06-05',
      trial_number: '1',
    },
  } as DbClassWithRelations;
}

describe('mapDatabaseToClass judge (MYK9-1853)', () => {
  it('stores no judge as an empty name, never the literal TBD', () => {
    expect(mapDatabaseToClass(createDbClass('upcoming')).judge).toBe('');
  });
});

describe('mapDatabaseToClass', () => {
  it('carries a stored class start time to the exhibitor schedule', () => {
    expect(
      mapDatabaseToClass({ ...createDbClass('upcoming'), start_time: '09:00:00' }).startTime
    ).toBe('9:00 AM');
  });

  it('maps persisted in_progress class status back to In Progress', () => {
    expect(mapDatabaseToClass(createDbClass('in_progress')).status).toBe('In Progress');
  });

  // Regression (P1-04 live walk, 2026-06-18): a NULL section was defaulted to 'A',
  // printing a phantom "Interior Advanced A" / "Exterior Excellent A" in the
  // exhibitor My Entries tab (only AKC Scent Work Novice is split into A/B; all
  // other levels are single-section and store NULL). It also mis-grouped run
  // order (runOrderUtils filters on section === 'A'). NULL must map to ''.
  describe('section handling', () => {
    it('keeps a real A/B section', () => {
      expect(mapDatabaseToClass({ ...createDbClass('upcoming'), section: 'A' }).section).toBe('A');
      expect(mapDatabaseToClass({ ...createDbClass('upcoming'), section: 'B' }).section).toBe('B');
    });

    it('maps a NULL section to empty string, not "A"', () => {
      const mapped = mapDatabaseToClass({
        ...createDbClass('upcoming'),
        name: 'Exterior Excellent',
        level: 'Excellent',
        element: 'Exterior',
        section: null,
      } as DbClassWithRelations);
      expect(mapped.section).toBe('');
    });
  });
});

/**
 * MYK9-198. The emergency trial packet and the Reports page read classes back
 * through this mapper on the replication-backed route — the normal
 * authenticated/offline path. It dropped every trial-day timing field, so a
 * fix that worked against a PostgREST row was a silent no-op in production.
 * Pin the fields here rather than trusting the packet's own tests, which never
 * exercise this route.
 */
describe('mapReplicatedClassToDbRow — trial-day timing', () => {
  it('carries the class start and finish times back out (MYK9-3835)', () => {
    const row = mapReplicatedClassToDbRow({
      id: 'c1',
      trialId: 't1',
      name: 'Interior Advanced',
      actual_start_time: '2027-01-09T15:00:00.000Z',
      actual_end_time: '2027-01-09T16:30:00.000Z',
    } as Parameters<typeof mapReplicatedClassToDbRow>[0]);

    expect(row.actual_start_time).toBe('2027-01-09T15:00:00.000Z');
    expect(row.actual_end_time).toBe('2027-01-09T16:30:00.000Z');
  });

  it('carries the class time limits and area count back out', () => {
    const row = mapReplicatedClassToDbRow({
      id: 'c1',
      trialId: 't1',
      name: 'Interior Advanced',
      timeLimitSeconds: 180,
      timeLimitArea2Seconds: 120,
      timeLimitArea3Seconds: 90,
      areaCount: 3,
    } as Parameters<typeof mapReplicatedClassToDbRow>[0]);

    expect(row.time_limit_seconds).toBe(180);
    expect(row.time_limit_area2_seconds).toBe(120);
    expect(row.time_limit_area3_seconds).toBe(90);
    expect(row.num_areas).toBe(3);
  });
});

/** MYK9-2108: the Reports scoresheet prints Hides and Distractions from these two columns. */
describe('mapReplicatedClassToDbRow — hides and distractions (MYK9-2108)', () => {
  type ReplicatedClass = Parameters<typeof mapReplicatedClassToDbRow>[0];

  it('carries the replica hide and distraction counts into the row', () => {
    const row = mapReplicatedClassToDbRow({
      id: 'c1',
      trialId: 't1',
      name: 'Buried Master',
      hideCount: 4,
      distractionCount: 2,
    } as ReplicatedClass);

    expect(row.num_hides).toBe(4);
    expect(row.distraction_count).toBe(2);
  });

  it('maps a class without them to null', () => {
    const row = mapReplicatedClassToDbRow({
      id: 'c1',
      trialId: 't1',
      name: 'Buried Master',
    } as ReplicatedClass);

    expect(row.num_hides).toBeNull();
    expect(row.distraction_count).toBeNull();
  });
});

describe('mapClassInputToUpdate judging time (MYK9-3769)', () => {
  it('writes judging_seconds_per_dog, including a clear', () => {
    expect(mapClassInputToUpdate({ judgingSecondsPerDog: 75 }).judging_seconds_per_dog).toBe(75);
    expect(
      mapClassInputToUpdate({ judgingSecondsPerDog: null }).judging_seconds_per_dog
    ).toBeNull();
    expect(mapClassInputToUpdate({})).not.toHaveProperty('judging_seconds_per_dog');
  });
});

describe('judging time from the replica (MYK9-3769)', () => {
  const row = (judgingSecondsPerDog: number | null | undefined) =>
    mapReplicatedClassToDbRow({ id: 'c1', judgingSecondsPerDog } as unknown as Parameters<
      typeof mapReplicatedClassToDbRow
    >[0]);

  it('carries a stored or blank time, and stays absent for a row synced before the column', () => {
    expect(row(75).judging_seconds_per_dog).toBe(75);
    expect(row(null).judging_seconds_per_dog).toBeNull();
    expect(row(undefined)).not.toHaveProperty('judging_seconds_per_dog');
  });
});

// MYK9-3756: the edit panel hands back '' for a class with no level (AKC Detective). The rule
// lookups match NULL, so '' cuts the class loose from its rulebook rule.
describe('mapClassInputToUpdate — a class with no level', () => {
  it('writes NULL for the level the Detective edit panel returns', () => {
    const saved = formDataToTrialClass(
      trialClassToFormData({ element: 'Detective', level: undefined })
    );
    expect(mapClassInputToUpdate(saved as Partial<ClassInput>).level).toBeNull();

    const full = formDataToClass(classToFormData({ element: 'Detective', level: '' }));
    expect(mapClassInputToUpdate(full as Partial<ClassInput>).level).toBeNull();
  });

  it('keeps a real level', () => {
    expect(mapClassInputToUpdate({ level: 'Master' }).level).toBe('Master');
  });
});
