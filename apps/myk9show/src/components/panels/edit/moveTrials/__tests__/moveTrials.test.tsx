import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useMoveTrials } from '../useMoveTrials';
import { MoveTrialsView } from '../MoveTrialsView';
import { MoveTrialsFooter } from '../MoveTrialsFooter';
import type { MoveTrialsResult } from '../moveTrialsApi';
import { addDays, blockerNotice, dayAndTime, trialRows } from '../moveTrialsText';

const api = vi.hoisted(() => ({
  call: vi.fn(),
  unsent: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('../moveTrialsApi', () => ({
  callMoveShowTrialDays: api.call,
  hasUnsentChanges: api.unsent,
  refreshAfterMove: api.refresh,
}));
// The calendar has its own tests; here the day is picked with one press.
vi.mock('@/components/ui/date-time-picker', () => ({
  DateTimePicker: ({ onChange }: { onChange: (date: Date) => void }) => (
    <button type="button" onClick={() => onChange(new Date(2027, 1, 10))}>
      Pick Feb 10
    </button>
  ),
}));

const RESULT: MoveTrialsResult = {
  applied: false,
  fingerprint: 'fp-1',
  delta_days: 7,
  trials: [
    { id: 't1', name: 'Trial 1', trial_number: '1', date: '2027-02-03' },
    { id: 't2', name: 'Trial 2', trial_number: '2', date: '2027-02-04' },
    { id: 't3', name: 'Trial 3', trial_number: '3', date: '2027-02-04' },
  ],
  entry_open: '2026-12-14',
  entry_open_time: '08:00:00',
  new_entry_open: '2026-12-14',
  entry_close: '2027-01-20',
  entry_close_time: '23:59:00',
  new_entry_close: '2027-01-20',
  draw_ran: false,
  draw_close: null,
  draw_close_time: null,
  new_draw_close: null,
  draw_held_on: null,
  early_discount_ends: null,
  waitlist_close: null,
  withdrawal_cutoff: null,
  mail_in_release: null,
  premium_published: true,
  email_count: 38,
  blockers: [],
  warnings: [],
};

const onDone = vi.fn();
const onPublishPremium = vi.fn();

function Harness() {
  const move = useMoveTrials('show-1');
  if (!move.isOpen) {
    return (
      <button type="button" onClick={move.open}>
        Open
      </button>
    );
  }
  return (
    <>
      <MoveTrialsView move={move} />
      <MoveTrialsFooter move={move} onDone={onDone} onPublishPremium={onPublishPremium} />
    </>
  );
}

async function openAndPick() {
  const { user } = render(<Harness />);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  await user.click(screen.getByRole('button', { name: 'Pick Feb 10' }));
  return user;
}

describe('move all trials', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.unsent.mockResolvedValue(false);
    api.refresh.mockResolvedValue(undefined);
    api.call.mockImplementation((_request: unknown, fingerprint?: string) =>
      Promise.resolve({ ...RESULT, applied: fingerprint !== undefined })
    );
  });

  it('says on opening that a started trial stops the move, and nothing about the day', async () => {
    api.call.mockResolvedValue({
      ...RESULT,
      blockers: [{ code: 'trial_started', trial: 'Trial 1' }, { code: 'same_day' }],
    });
    const { user } = render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText(/Trial 1 has started/)).toBeVisible();
    expect(screen.queryByText('Pick a different day')).not.toBeInTheDocument();
  });

  it('previews, then applies with the preview fingerprint and the box off', async () => {
    const user = await openAndPick();
    const button = await screen.findByRole('button', {
      name: 'Move trials and email exhibitors',
    });
    expect(screen.getByText('Entry dates stay the same')).toBeInTheDocument();
    expect(
      screen.getByText('38 entered exhibitors will get an email with the new dates.')
    ).toBeInTheDocument();
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    expect(api.call).toHaveBeenLastCalledWith(
      { showId: 'show-1', newFirstDay: '2027-02-10', shiftEntryWindow: false },
      'fp-1'
    );
    expect(await screen.findByText('Moved 3 trials')).toBeInTheDocument();
    expect(api.refresh).toHaveBeenCalledWith('show-1');
    await user.click(screen.getByRole('button', { name: 'Publish the premium again' }));
    expect(onPublishPremium).toHaveBeenCalled();
  });

  it('asks the server again with the box ticked', async () => {
    const user = await openAndPick();
    await user.click(screen.getByRole('checkbox'));
    await waitFor(() =>
      expect(api.call).toHaveBeenLastCalledWith({
        showId: 'show-1',
        newFirstDay: '2027-02-10',
        shiftEntryWindow: true,
      })
    );
  });

  it('holds the button and says why when something blocks', async () => {
    api.call.mockResolvedValue({
      ...RESULT,
      blockers: [{ code: 'trial_started', trial: 'Trial 1' }],
    });
    await openAndPick();
    expect(await screen.findByText(/Trial 1 has started/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Move trials/ })).toBeDisabled();
  });

  it('moves nothing while this device has unsent changes', async () => {
    api.unsent.mockResolvedValue(true);
    const user = await openAndPick();
    const button = await screen.findByRole('button', { name: /Move trials/ });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByText('Changes are still being sent')).toBeInTheDocument();
    // Previews only: no call carried a fingerprint, so nothing was applied.
    expect(api.call.mock.calls.filter(call => call[1] !== undefined)).toEqual([]);
  });
});

describe('move all trials words', () => {
  it('moves calendar days across a daylight-saving change', () => {
    expect(addDays('2027-03-13', 1)).toBe('2027-03-14');
    expect(addDays('2027-03-03', 21)).toBe('2027-03-24');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('gives trials on one day one row', () => {
    const rows = trialRows(RESULT);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.label).toBe('Trial 2, Trial 3');
    expect(rows[1]!.to).toContain('Feb 11');
  });

  it('writes the stored clock time beside the day', () => {
    expect(dayAndTime('2027-01-20', '23:59:00')).toMatch(/Jan 20.*11:59 PM$/);
    expect(dayAndTime(null, '08:00:00')).toBe('Not set');
  });

  it('names the new first day when entries would close too late', () => {
    const notice = blockerNotice(
      { code: 'closes_after_start', close: '2027-01-20' },
      { trials: RESULT.trials, delta_days: -21 }
    );
    expect(notice.body).toContain('Jan 13');
  });
});
