/**
 * MYK9-2525: the exhibitor's "Change class…" action follows the show's
 * "after entries close" switch, driven through the real list and class row so the
 * wiring in `MyShowClassRow` is what is under test.
 */
import { chooseClassOption, doorButtonName, optionsButtonName } from './classDoor.testHelpers';
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EntryStatus } from '@/types/show-registration-types';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowCards } from '@/test/fixtures/myShowCards';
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
    <MyShowCards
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

const MOVE = { name: /^Move to a different class/ };

async function moveOffered(): Promise<boolean> {
  await chooseClassOption(
    userEvent.setup(),
    screen.getByRole('button', { name: optionsButtonName('Juni', 'Interior Advanced') }),
    doorButtonName('Juni', 'Interior Advanced')
  );
  return screen.queryByRole('button', MOVE) !== null;
}

describe('Change class and the show switch "after entries close"', () => {
  it('is still offered on the close day when the switch is off', async () => {
    renderAt(CLOSE_DAY_NOON, false);
    expect(await moveOffered()).toBe(true);
  });

  it('is hidden the day after entries close when the switch is off', async () => {
    renderAt(DAY_AFTER, false);
    expect(await moveOffered()).toBe(false);
  });

  it.each([
    ['on', true],
    ['unknown', undefined],
  ])('stays offered after close when the switch is %s', async (_label, value) => {
    renderAt(DAY_AFTER, value);
    expect(await moveOffered()).toBe(true);
  });
});
