// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { computeDayTrialNumber } from '../../../apps/myk9show/src/pages/secretary/ReportsPage/dayTrialNumber';
import { trialOrder, type OrderedTrial } from './trialOrder';

function trial(id: string, fields: Partial<OrderedTrial> = {}): OrderedTrial {
  return { id, date: '2026-12-05', name: id, trial_number: id, ...fields };
}

const DAYS: Array<[string, OrderedTrial[]]> = [
  [
    'named trials by start time, not by name (MYK9-3541)',
    [
      trial('Afternoon', { planned_start_time: '1:00 PM', display_order: 1 }),
      trial('Morning', { planned_start_time: '09:00', display_order: 2 }),
    ],
  ],
  [
    'typed numbers over start time',
    [
      trial('a', { trial_number: '2', planned_start_time: '8:00 AM' }),
      trial('b', { trial_number: '1', planned_start_time: '1:00 PM' }),
    ],
  ],
  [
    'creation sequence when there are no start times',
    [trial('Sprouts', { display_order: 2 }), trial('Zest', { display_order: 1 })],
  ],
  [
    'actual start, then created_at',
    [
      trial('x', { actual_start_time: '10:00 AM' }),
      trial('y', { created_at: '2026-01-02' }),
      trial('z', { created_at: '2026-01-01' }),
    ],
  ],
];

describe('confirmation email trial order', () => {
  it.each(DAYS)('orders as the app numbers the day: %s', (_name, trials) => {
    const order = trialOrder(trials);
    const mine = [...trials].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    expect(mine.map(t => computeDayTrialNumber(t as never, trials as never))).toEqual(
      trials.map((_, index) => index + 1)
    );
  });

  it('puts days first, and labels in numeric order when nothing else differs', () => {
    const order = trialOrder([
      trial('Trial 10'),
      trial('Trial 2'),
      trial('later', { date: '2026-12-06', trial_number: '1' }),
    ]);
    expect([...order.keys()]).toEqual(['Trial 2', 'Trial 10', 'later']);
  });
});
