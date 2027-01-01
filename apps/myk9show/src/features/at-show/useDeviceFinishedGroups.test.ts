import { beforeEach, describe, expect, it } from 'vitest';
import type { AtShowClassGroup } from './atShowClassListAdapter';
import { forgetDeviceFinishes } from './deviceFinishedClass';
import { applyDeviceFinish } from './useDeviceFinishedGroups';

const card = (id: string, completed = 2) => ({
  id,
  class_status: 'no-status' as const,
  entry_count: 2,
  completed_count: completed,
});
const group = (handSet: string[] = []) =>
  ({
    trial: { id: 't1' },
    classes: [card('c1'), card('c2', 1)],
    nextUpByClassId: new Map(),
    handSetClassIds: new Set(handSet),
  }) as unknown as AtShowClassGroup;
const queue = (queued: [string, number][], refused: [string, number][] = []) => ({
  queued: new Map(queued),
  refused: new Map(refused),
});
const statuses = (groups: AtShowClassGroup[]) => groups[0]?.classes.map(c => c.class_status);

describe('class cards for a class finished on this phone (MYK9-3796)', () => {
  beforeEach(forgetDeviceFinishes);

  it('reads Completed only where every dog has a result and a score waits', () => {
    const result = applyDeviceFinish(
      [group()],
      queue([
        ['c1', 1],
        ['c2', 1],
      ])
    );
    expect(statuses(result)).toEqual(['completed', 'no-status']);
  });

  it('changes nothing with no score waiting', () => {
    expect(statuses(applyDeviceFinish([group()], queue([])))).toEqual(['no-status', 'no-status']);
  });

  it('stays Completed after the scores are sent, until the class row catches up', () => {
    applyDeviceFinish([group()], queue([['c1', 1]]));
    expect(statuses(applyDeviceFinish([group()], queue([])))).toEqual(['completed', 'no-status']);
  });

  it('leaves a class with a refused score, or a status set by hand', () => {
    const refused = applyDeviceFinish([group()], queue([['c1', 1]], [['c1', 1]]));
    expect(statuses(refused)?.[0]).toBe('no-status');
    const handSet = applyDeviceFinish([group(['c1'])], queue([['c1', 1]]));
    expect(statuses(handSet)?.[0]).toBe('no-status');
  });
});
