/**
 * MYK9-2679: Edit Show's Save Changes keeps the entry times typed in the entry-period picker, and
 * refuses a same-day window that opens after it closes, beside the entry period.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ShowEditPanel } from '../ShowEditPanel';
import type { Show } from '@/types/show-types';

vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));

const SHOW: Partial<Show> = {
  id: 'show-1',
  name: 'Fall Trial',
  status: 'draft',
  organization: 'AKC',
  clubId: 'club-1',
  startDate: '2026-11-07',
  endDate: '2026-11-08',
  location: 'Expo Hall',
  entryOpenDate: '2026-10-01',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-10-24',
  entryCloseTime: '23:59',
  preEntryFee: '30',
  dayOfShowFee: '35',
  isNationals: false,
};

const setup = (show: Partial<Show> = SHOW) => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <ShowEditPanel
      open
      onClose={vi.fn()}
      showId="show-1"
      showName="Fall Trial"
      onSave={onSave}
      initialShowData={show}
    />
  );
  return { onSave, ...view };
};

/** Types each given time into the entry-period picker, then presses Done. */
async function typeEntryTimes(
  user: ReturnType<typeof render>['user'],
  times: { opens?: string; closes?: string }
) {
  const field = screen.getByTestId('show-entry-period-field');
  await user.click(within(field).getByRole('button', { name: /entry period/i }));
  for (const [label, time] of [
    ['Opens time', times.opens],
    ['Closes time', times.closes],
  ] as const) {
    if (time === undefined) continue;
    const box = await screen.findByLabelText(label);
    await user.clear(box);
    await user.type(box, time);
  }
  await user.click(screen.getByRole('button', { name: 'Done' }));
}

describe('Edit Show saves and checks the entry times (MYK9-2679)', () => {
  it('Save Changes sends the closing time typed in the picker', async () => {
    const { onSave, user } = setup();

    await typeEntryTimes(user, { closes: '5:00 PM' });
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({ entryCloseTime: '17:00', assignedJudges: [] });
  });

  it('refuses a same-day window that opens at 5 PM and closes at 9 AM', async () => {
    const { onSave, user } = setup({ ...SHOW, entryOpenDate: '2026-10-24' });

    await typeEntryTimes(user, { opens: '5:00 PM', closes: '9:00 AM' });
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    const field = screen.getByTestId('show-entry-period-field');
    expect(
      await within(field).findByText('Entry close time must be on or after the entry open time')
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});
