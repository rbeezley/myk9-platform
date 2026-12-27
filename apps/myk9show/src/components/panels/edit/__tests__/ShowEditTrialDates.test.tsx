import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ShowEditTrialDates } from '../ShowEditTrialDates';
import { formatShowDatesText } from '../formatShowDatesText';
import { formDataToShow } from '../ShowEditPanel.helpers';
import { showSchemas } from '@/lib/validation';
import type { ShowEditFormData } from '../ShowEditPanel.types';

describe('formatShowDatesText', () => {
  it('names one day once (a one-day show)', () => {
    expect(formatShowDatesText('2026-12-12T00:00:00+00:00', '2026-12-12T00:00:00+00:00')).toBe(
      'Dec 12, 2026'
    );
  });

  it('names the first and last day of a multi-day show', () => {
    expect(formatShowDatesText('2026-12-12T00:00:00+00:00', '2026-12-13T00:00:00+00:00')).toBe(
      'Dec 12, 2026 to Dec 13, 2026'
    );
  });

  it('says so when the show has no dates yet', () => {
    expect(formatShowDatesText('', '')).toBe('No dates yet');
  });
});

const mockUseShowTrials = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useShowTrials', () => ({ useShowTrials: mockUseShowTrials }));

const TRIALS = [
  { id: 'trial-1', name: 'Trial 1', trial_number: '1', date: '2026-12-12' },
  { id: 'trial-2', name: 'Trial 2', trial_number: '2', date: '2026-12-13' },
];

function renderDates(opts: { onEditTrial?: (id: string) => void } = {}) {
  const onEditTrial = 'onEditTrial' in opts ? opts.onEditTrial : vi.fn();
  const result = render(<ShowEditTrialDates showId="show-1" onEditTrial={onEditTrial} />);
  return { ...result, onEditTrial };
}

describe('ShowEditTrialDates', () => {
  beforeEach(() => {
    mockUseShowTrials.mockReturnValue({ data: TRIALS });
  });

  it.each([
    ['is still loading', { isPending: true }, 'Loading trials…'],
    ['could not be read', { isError: true }, 'Could not load the trials.'],
    ['is empty', { data: [] }, 'No trials to show yet.'],
  ])('says so when the trial list %s', (_case, result, text) => {
    mockUseShowTrials.mockReturnValue(result);
    renderDates();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('offers one Edit trial button per trial', () => {
    renderDates();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: /^Trial 1 · .*Dec 12, 2026 · Edit trial$/ })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: /^Trial 2 · .*Dec 13, 2026 · Edit trial$/ })
    ).toBeVisible();
  });

  it('works with a single trial', () => {
    mockUseShowTrials.mockReturnValue({ data: [TRIALS[0]] });
    renderDates();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('opens Edit Trial for the chosen trial only', async () => {
    const { user, onEditTrial } = renderDates();
    await user.click(screen.getByRole('button', { name: /^Trial 2 / }));
    expect(onEditTrial).toHaveBeenCalledTimes(1);
    expect(onEditTrial).toHaveBeenCalledWith('trial-2');
  });

  it('offers no buttons when the host has no trial dialogs', () => {
    renderDates({ onEditTrial: undefined });
    expect(mockUseShowTrials).toHaveBeenCalledWith(null, expect.anything());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

const formData: ShowEditFormData = {
  id: 'show-1',
  name: 'Show',
  status: 'draft',
  organization: 'AKC',
  clubId: 'club-1',
  startDate: '2026-12-12T00:00:00+00:00',
  endDate: '2026-12-13T00:00:00+00:00',
  location: '',
  entryOpenDate: '',
  entryCloseDate: '',
  preEntryFee: '0',
  dayOfShowFee: '0',
  assignedJudges: [],
  acceptCheckPayments: false,
  acceptCashPayments: false,
  style: 'monogram',
};

describe('Show Edit payload', () => {
  it('does not carry the show dates', () => {
    const payload = formDataToShow(formData);
    expect(payload).not.toHaveProperty('startDate');
    expect(payload).not.toHaveProperty('endDate');
  });

  it('does not ask for dates the form no longer edits', () => {
    const result = showSchemas.edit.safeParse({ ...formData, startDate: '', endDate: '' });
    expect(result.success).toBe(true);
  });
});

describe('Move all trials', () => {
  const renderWithMove = (onMoveAll: () => void) =>
    render(<ShowEditTrialDates showId="show-1" onEditTrial={vi.fn()} onMoveAll={onMoveAll} />);

  it('is offered with two or more trials', async () => {
    mockUseShowTrials.mockReturnValue({ data: TRIALS });
    const onMoveAll = vi.fn();
    const { user } = renderWithMove(onMoveAll);
    await user.click(screen.getByRole('button', { name: 'Move all trials' }));
    expect(onMoveAll).toHaveBeenCalledTimes(1);
  });

  it('is not offered with one trial, where Edit trial does the same', () => {
    mockUseShowTrials.mockReturnValue({ data: [TRIALS[0]] });
    renderWithMove(vi.fn());
    expect(screen.queryByRole('button', { name: 'Move all trials' })).not.toBeInTheDocument();
  });
});
