import { describe, expect, it } from 'vitest';
import { buildSecretaryCockpitModel } from './secretaryCockpitModel';
import type { SecretaryCockpitSnapshot } from './secretaryCockpitTypes';

// MYK9-2824: Mariana's show. Two same-day trials tie on display_order 1; Show Desk must list the
// 7:00 AM trial before the 9:00 AM one, the way every other trial order does.
describe('MYK9-2824: Show Desk trial order', () => {
  it('lists the earlier-starting trial first when display_order ties', () => {
    const snapshot: SecretaryCockpitSnapshot = {
      showId: 'show-1',
      timeZone: 'America/Chicago',
      registryId: 'AKC',
      now: new Date('2026-12-13T12:00:00Z'),
      printTrackingInUse: true,
      checklistInUse: true,
      trials: [
        {
          id: 'trial-2',
          date: '2026-12-13',
          name: 'Sunday Trial 2',
          number: '2',
          order: 1,
          plannedStartTime: '09:00',
          displayOrder: '1',
          storedNumber: '2',
        },
        {
          id: 'trial-1',
          date: '2026-12-13',
          name: 'Sunday Trial 1',
          number: 'Sunday Trial 1',
          order: 1,
          plannedStartTime: '07:00',
          displayOrder: '1',
          storedNumber: 'Sunday Trial 1',
        },
      ],
      classes: [],
      administrativeAttention: [],
    } as unknown as SecretaryCockpitSnapshot;

    const model = buildSecretaryCockpitModel(snapshot, { statuses: [] });

    expect(model.trialGroups.map(group => group.trialId)).toEqual(['trial-1', 'trial-2']);
  });
});
