/**
 * MYK9-2525: the exhibitor's "Change class…" action follows the show's
 * "after entries close" switch, driven through the real list and class row so the
 * wiring in `MyShowClassRow` is what is under test.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { EntryStatus } from '@/types/show-registration-types';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowsList } from './MyShowsList';
import type { MyEntry } from './my-entries-types';

const CLOSE_DAY_NOON = NOW; // 2026-10-24 12:00 in the trial zone (America/Chicago)
const DAY_AFTER = new Date('2026-10-25T17:00:00Z');

function renderAt(now: Date, allowClassChangesAfterClose: boolean | undefined) {
  const row: MyEntry = makeRow({
    id: 'e-juni',
    showId: 'show-flint',
    showName: 'Flint Hills Fall Classic',
    showDate: day('2026-11-14'),
    showEndDate: day('2026-11-15'),
    entryCloseDate: day('2026-10-24'),
    allowClassChangesAfterClose,
    dogId: 'dog-juni',
    dogName: 'Juni',
    entryStatus: EntryStatus.ACCEPTED,
    classes: [
      makeClass({
        id: 'c-juni-1',
        classId: 'class-int-adv',
        name: 'Interior Advanced',
        trialDate: day('2026-11-14'),
      }),
    ],
  });
  render(
    <MyShowsList
      filteredEntries={toOrders([row])}
      source="confirmed"
      seenResultReleaseKeys={new Set<string>()}
      now={now}
      onCheckInDay={vi.fn()}
      onOpenCheckIn={vi.fn()}
      onOpenEdit={vi.fn()}
      onOpenReceipts={vi.fn()}
      onLeaveClass={vi.fn()}
    />
  );
}

const CHANGE = { name: /^Change class: Juni out of Interior Advanced/ };

describe('Change class and the show switch "after entries close"', () => {
  it('is still offered on the close day when the switch is off', () => {
    renderAt(CLOSE_DAY_NOON, false);
    expect(screen.getByRole('button', CHANGE)).toBeInTheDocument();
  });

  it('is hidden the day after entries close when the switch is off', () => {
    renderAt(DAY_AFTER, false);
    expect(screen.queryByRole('button', CHANGE)).not.toBeInTheDocument();
  });

  it.each([
    ['on', true],
    ['unknown', undefined],
  ])('stays offered after close when the switch is %s', (_label, value) => {
    renderAt(DAY_AFTER, value);
    expect(screen.getByRole('button', CHANGE)).toBeInTheDocument();
  });
});
