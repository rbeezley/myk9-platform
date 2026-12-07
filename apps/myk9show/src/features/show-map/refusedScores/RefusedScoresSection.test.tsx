import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

import {
  act,
  createTestQueryClient,
  render,
  screen,
  userEvent,
  waitFor,
} from '@/test/utils/testUtils';
import { RefusedScoresSection } from './RefusedScoresSection';
import type { RefusedScoreRecord } from './refusedScoreRows';
import { refusedScoresKey } from './useRefusedScores';

const ROW: RefusedScoreRecord = {
  id: 'r-1',
  entry_id: 'e-1',
  class_id: 'c-1',
  class_name: 'Container Novice A',
  armband: '101',
  dog_call_name: 'Willow',
  fields: { is_scored: true, result_status: 'qualified', search_time_seconds: 45 },
  reason: 'This class is now judged by Lee Okafor.',
  failure_kind: 'permanent',
  reporter_role: 'judge',
  reporter_name: 'Pat Donovan',
  reported_at: '2026-12-06T15:00:00Z',
};

function listAnswers(rows: RefusedScoreRecord[]) {
  rpc.mockImplementation((name: string) =>
    Promise.resolve(
      name === 'list_open_refused_scores' ? { data: rows, error: null } : { data: 1, error: null }
    )
  );
}

describe('RefusedScoresSection (MYK9-2017)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('lists each refused dog with its score, why, and a way to key it', async () => {
    listAnswers([ROW]);
    render(<RefusedScoresSection showId="show-1" isNationals={false} />);

    expect(
      await screen.findByText("1 score from Pat Donovan's device was refused")
    ).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('list_open_refused_scores', { p_show_id: 'show-1' });
    expect(screen.getByText('101 Willow')).toBeInTheDocument();
    expect(screen.getByText('Container Novice A')).toBeInTheDocument();
    expect(screen.getByText('0:45.00')).toBeInTheDocument();
    expect(screen.getByText('This class is now judged by Lee Okafor.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Key it in' })).toHaveAttribute(
      'href',
      '/scoring/classes/c-1/entries?entryId=e-1'
    );
  });

  it('marks a dog done', async () => {
    listAnswers([ROW]);
    render(<RefusedScoresSection showId="show-1" isNationals={false} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Done' }));

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('mark_refused_score_handled', { p_report_id: 'r-1' })
    );
  });

  it('shows nothing when no score was refused', async () => {
    listAnswers([]);
    const { container } = render(<RefusedScoresSection showId="show-1" isNationals={false} />);

    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('says so when the list could not be read, never "nothing refused"', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    render(<RefusedScoresSection showId="show-1" isNationals={false} />);

    expect(
      await screen.findByText(/Could not check for scores refused on judges' devices/)
    ).toBeInTheDocument();
  });

  it('says so when a later read fails, even after an earlier empty answer', async () => {
    listAnswers([]);
    const queryClient = createTestQueryClient();
    render(<RefusedScoresSection showId="show-1" isNationals={false} />, { queryClient });
    await waitFor(() => expect(rpc).toHaveBeenCalled());

    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await act(() => queryClient.refetchQueries({ queryKey: refusedScoresKey('show-1') }));

    expect(
      await screen.findByText(/Could not check for scores refused on judges' devices/)
    ).toBeInTheDocument();
  });

  describe('offline', () => {
    afterEach(() => {
      onlineManager.setOnline(true);
    });

    it('says it could not check, never an empty list, when Show Desk opens offline', async () => {
      onlineManager.setOnline(false);
      rpc.mockRejectedValue(new TypeError('Failed to fetch'));
      render(<RefusedScoresSection showId="show-1" isNationals={false} />);

      expect(
        await screen.findByText(/Could not check for scores refused on judges' devices/)
      ).toBeInTheDocument();
    });
  });
});
