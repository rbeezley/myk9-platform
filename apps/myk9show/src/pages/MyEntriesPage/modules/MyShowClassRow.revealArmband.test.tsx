/**
 * MYK9-2776: a class row names the dog that ran, with that dog's armband, on the result reveal
 * card and in the check-in dialog. `MyEntry.dogName` / `armband` mirror the order's FIRST dog
 * only, so on a two-dog order the second dog's row used to carry the first dog's armband.
 */
import { chooseClassOption, optionsButtonName } from './classDoor.testHelpers';
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowsList } from './MyShowsList';
import type { EntryClass } from './my-entries-types';

vi.mock('@/hooks/queries/useShowSettingsDatabase', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useShowSettingsDatabase')>()),
  useResultsPromptableShowIds: () => new Set<string>(),
}));

/** One order (both rows share registration `r1`): Ranger first, Willow second. */
function renderTwoDogOrder(willowClass: Partial<EntryClass>) {
  const rows = [
    makeRow({
      id: 'e-ranger',
      dogId: 'dog-ranger',
      dogName: 'Ranger',
      armband: '107',
      classes: [makeClass({ id: 'c-ranger', name: 'Buried Excellent' })],
    }),
    makeRow({
      id: 'e-willow',
      dogId: 'dog-willow',
      dogName: 'Willow',
      armband: '100',
      classes: [makeClass({ id: 'c-willow', classId: 'class-2', ...willowClass })],
    }),
  ];
  const onResultRevealClick = vi.fn();
  const onOpenCheckIn = vi.fn();
  render(
    <MyShowsList
      filteredEntries={toOrders(rows)}
      source="confirmed"
      seenResultReleaseKeys={new Set<string>()}
      now={NOW}
      onCheckInDay={vi.fn()}
      onOpenCheckIn={onOpenCheckIn}
      onOpenEdit={vi.fn()}
      onOpenReceipts={vi.fn()}
      onLeaveClass={vi.fn()}
      onResultRevealClick={onResultRevealClick}
    />
  );
  return { onResultRevealClick, onOpenCheckIn };
}

describe('second dog on a two-dog order (MYK9-2776)', () => {
  it("opens the result reveal card with the second dog's armband", async () => {
    const { onResultRevealClick } = renderTwoDogOrder({
      isScored: true,
      resultStatus: 'qualified',
      resultsReleasedAt: '2026-10-24T18:00:00Z',
    });

    await userEvent.click(screen.getByRole('button', { name: 'New result' }));

    expect(onResultRevealClick).toHaveBeenCalledWith(
      expect.objectContaining({ dogName: 'Willow', armband: '100' })
    );
  });

  it("opens the check-in dialog with the second dog's name and armband", async () => {
    const { onOpenCheckIn } = renderTwoDogOrder({ checkInStatus: 'at-gate' });

    await chooseClassOption(
      userEvent.setup(),
      screen.getByRole('button', { name: optionsButtonName('Willow', 'Container Novice A') }),
      'Change check-in for Willow, Container Novice A'
    );

    expect(onOpenCheckIn).toHaveBeenCalledWith(
      expect.objectContaining({ dogName: 'Willow', armband: '100' }),
      expect.objectContaining({ id: 'c-willow' })
    );
  });
});
