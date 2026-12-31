import { describe, expect, it } from 'vitest';
import { calculateTotalFees } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import type { CartCapacityFacts } from '@/features/payments/cartCapacityFromJudgeDays';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { crowdedLineNotices, findCrowdedLines } from './ownEntryCrowding';

/** MYK9-3891: two of one exhibitor's dogs want Exterior Excellent's last spot (card or check). */
const selections = [
  { dogId: 'bandit', selectedClasses: [{ classId: 'ext' }] },
  { dogId: 'pepper', selectedClasses: [{ classId: 'ext' }] },
] as ClassSelectionData[];
const selected = new Set(['bandit', 'pepper']);
const dogs = [
  { id: 'bandit', name: 'Bandit' },
  { id: 'pepper', name: 'Pepper' },
];
const classes = [{ id: 'ext', className: 'Exterior Excellent', entryFee: 30 }];

function facts(takesWaitlist: boolean, spots = 1): CartCapacityFacts {
  return {
    judgeDays: [],
    classSpots: [{ classId: 'ext', availableSpots: spots }],
    showSpots: null,
    trialSpots: [],
    waitlistClassIds: takesWaitlist ? ['ext'] : [],
  };
}

describe('two dogs, one spot, on the review step (MYK9-3891)', () => {
  it('marks the second dog as a wait-list request and totals only the first', () => {
    const lines = findCrowdedLines(selections, selected, facts(true));
    expect(lines).toEqual([
      { dogId: 'pepper', classId: 'ext', lineKey: 'pepper:ext', waitlist: true },
    ]);

    const fees = calculateTotalFees(
      ['bandit', 'pepper'],
      selections,
      dogs,
      classes,
      undefined,
      new Set(),
      new Set(),
      new Set(['pepper:ext'])
    );
    expect(fees.total).toBe(30);
    expect(fees.breakdown[1].classes[0]).toMatchObject({
      fee: 0,
      isWaitlist: true,
      queuedBehindOwnEntry: true,
    });
    expect(fees.breakdown[0].classes[0]).toMatchObject({ fee: 30 });
    expect(fees.breakdown[0].classes[0].isWaitlist).toBeUndefined();

    expect(crowdedLineNotices(lines, dogs, classes)).toEqual([
      {
        lineKey: 'pepper:ext',
        blocked: false,
        text: 'Pepper in Exterior Excellent: your other entries take the last spots, so this is a waitlist request. No payment is due for it now.',
      },
    ]);
  });

  it('names the dog that must be removed when the class takes no wait list', () => {
    const lines = findCrowdedLines(selections, selected, facts(false));
    expect(crowdedLineNotices(lines, dogs, classes)).toEqual([
      {
        lineKey: 'pepper:ext',
        blocked: true,
        text: 'Pepper in Exterior Excellent: your other entries take the last spots, and this class does not take a waitlist. Remove it to continue.',
      },
    ]);
  });

  it('reports nothing when there is room for both, or when the class was full before', () => {
    expect(findCrowdedLines(selections, selected, facts(true, 2))).toEqual([]);
    // Full before this entry: the class-level state already makes both requests.
    expect(findCrowdedLines(selections, selected, facts(true, 0))).toEqual([]);
  });

  it('leaves out a dog that is no longer selected', () => {
    expect(findCrowdedLines(selections, new Set(['pepper']), facts(true))).toEqual([]);
  });
});
