// MYK9-3541: the accepted-entry and reminder emails name a class with its section and list runs by
// day, then trial order.

import { describe, expect, it } from 'vitest';

import { entry, show } from './entryConfirmationRunHarness';
import {
  buildConfirmationEmailData,
  ENTRY_CLASS_EMBED,
  type ConfirmationTrial,
} from './entryConfirmations';

function trial(id: string, number: string, date: string): ConfirmationTrial {
  return {
    id,
    name: `Trial ${number}`,
    trial_number: `Trial ${number}`,
    date,
    timezone: 'America/Chicago',
    registry_id: 'AKC',
  };
}

function cls(element: string, level: string, section: string | null = null) {
  return { name: `${element} ${level}`, element, level, section };
}

function runs(entries: Parameters<typeof buildConfirmationEmailData>[0]['entries']) {
  return buildConfirmationEmailData({
    show: show({
      end_date: '2026-12-06',
      trials: [
        trial('t1', '1', '2026-12-05'),
        trial('t2', '2', '2026-12-06'),
        trial('t3', '3', '2026-12-06'),
        trial('t10', '10', '2026-12-06'),
      ],
    }),
    entries,
    recipient: null,
    judgeByClass: new Map(),
    confirmationNumber: null,
    siteUrl: null,
  }).runs.map(run => `${run.numeral}: ${run.classLabel}`);
}

describe('confirmation run rows', () => {
  it('reads the section with the class', () => {
    expect(ENTRY_CLASS_EMBED).toBe('class:classes(name, level, element, section)');
  });

  it('names the class as the other documents do, with its section', () => {
    expect(
      runs([
        entry({ trial_id: 't1', class: cls('Buried', 'Novice', 'A') }),
        entry({ trial_id: 't2', class: cls('Interior', 'Novice', 'B') }),
        entry({ trial_id: 't3', class: cls('Interior', 'Advanced') }),
      ])
    ).toEqual([
      'Trial 1: Buried Novice A',
      'Trial 2: Interior Novice B',
      'Trial 3: Interior Advanced',
    ]);
  });

  it('keeps a class with no element or level under its name', () => {
    expect(
      runs([
        entry({
          trial_id: 't1',
          class: { name: 'Detective', element: 'Detective', level: null, section: null },
        }),
      ])
    ).toEqual(['Trial 1: Detective']);
  });

  it('sorts by day, then trial order, whatever the dog and class', () => {
    const bea = { name: 'Bea', call_name: 'Bea', breed: null, sex: null };
    const ace = { name: 'Ace', call_name: 'Ace', breed: null, sex: null };
    expect(
      runs([
        entry({ trial_id: 't10', dog_id: 'ace', dog: ace, class: cls('Buried', 'Novice', 'A') }),
        entry({ trial_id: 't3', dog_id: 'ace', dog: ace, class: cls('Containers', 'Novice', 'A') }),
        entry({ trial_id: 't2', dog_id: 'bea', dog: bea, class: cls('Interior', 'Novice', 'B') }),
        entry({ trial_id: 't1', dog_id: 'bea', dog: bea, class: cls('Vehicle', 'Novice', 'B') }),
      ])
    ).toEqual([
      'Trial 1: Bea: Vehicle Novice B',
      'Trial 2: Bea: Interior Novice B',
      'Trial 3: Ace: Containers Novice A',
      'Trial 10: Ace: Buried Novice A',
    ]);
  });
});
