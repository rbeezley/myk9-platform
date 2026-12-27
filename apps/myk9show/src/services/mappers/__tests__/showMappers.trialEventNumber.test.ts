import { describe, it, expect } from 'vitest';
import { mapReplicatedTrialToRow } from '../showMappers';
import type { ReplicatedTrial } from '@/services/replication';

describe('mapReplicatedTrialToRow', () => {
  it('carries the AKC event number into a cached show (MYK9-3646)', () => {
    const trial = { id: 't1', eventNumber: '2026193001' } as ReplicatedTrial;
    expect(mapReplicatedTrialToRow(trial)).toMatchObject({ event_number: '2026193001' });
  });
});
