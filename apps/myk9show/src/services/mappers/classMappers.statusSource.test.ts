/** MYK9-3728: the replica-backed class read says whether a status was set by hand. */
import { describe, expect, it } from 'vitest';

import { mapReplicatedClassToDbRow } from './classMappers';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const cls = (statusSource?: string) =>
  ({ id: 'c1', trialId: 't1', classStatus: 'in_progress', statusSource }) as ReplicatedClass;

describe('mapReplicatedClassToDbRow status_source', () => {
  it('carries a hand-set marker, and null when the replica has none', () => {
    expect(mapReplicatedClassToDbRow(cls('manual')).status_source).toBe('manual');
    expect(mapReplicatedClassToDbRow(cls()).status_source).toBeNull();
  });
});
