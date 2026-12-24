import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';

import { render, screen } from '@/test/utils/testUtils';

import { BeforeTrialPacketCard } from '../BeforeTrialPacketCard';

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  panel: vi.fn(),
  query: vi.fn(),
  showRead: {} as { show?: null; isError: boolean; refetch: () => void },
  online: { value: true },
}));

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: { id: 'show-1' }, ...mocks.showRead }),
}));
vi.mock('@/hooks/guestServerRead', () => ({
  useQueryOnlineStatus: () => mocks.online.value,
}));
vi.mock('@/hooks/queries/useReportData', () => ({
  useReportData: (options: unknown) => {
    mocks.query(options);
    return mocks.data;
  },
}));
vi.mock('@/features/show-map/cockpit/trialPacket/TrialPacketPanel', () => ({
  TrialPacketPanel: (props: { trialId: string; showId: string; onClose: () => void }) => {
    mocks.panel(props);
    return (
      <div role="dialog">
        packet {props.trialId}
        <button type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
    );
  },
}));

const trial = (id: string, number: string, date: string) => ({
  id,
  name: `Trial ${number}`,
  trial_number: number,
  date,
});

function setData(trials: unknown[], classes: unknown[] = [], dataState = 'ready') {
  mocks.data = {
    show: { assignedJudges: [] },
    trials,
    classes,
    dataState,
    refetch: vi.fn(),
  };
}

describe('BeforeTrialPacketCard', () => {
  beforeEach(() => {
    mocks.panel.mockClear();
    mocks.query.mockClear();
    mocks.showRead = { isError: false, refetch: vi.fn() };
    mocks.online.value = true;
  });

  it('lists the trials in order with their live classes and judges, and reads the whole show', () => {
    setData(
      [trial('t2', '2', '2027-02-07'), trial('t1', '1', '2027-02-06')],
      [
        { id: 'c1', trial_id: 't1', judge: 'Pat Donovan' },
        { id: 'c2', trial_id: 't1', judge: 'Pat Donovan' },
        { id: 'c3', trial_id: 't1', judge: 'Pat Donovan', status: 'cancelled' },
        { id: 'c4', trial_id: 't2' },
      ]
    );
    render(<BeforeTrialPacketCard showId="show-1" visible />);

    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Trial 1');
    expect(rows[0]).toHaveTextContent('2 classes · Pat Donovan');
    expect(rows[1]).toHaveTextContent('1 class · Judge to be announced');
    expect(mocks.query).toHaveBeenCalledWith(
      expect.objectContaining({ trialId: 'all', classId: 'all' })
    );
    expect(mocks.panel).not.toHaveBeenCalled();
  });

  it('opens the existing packet panel for the chosen trial', async () => {
    setData([trial('t1', '1', '2027-02-06'), trial('t2', '2', '2027-02-07')]);
    render(<BeforeTrialPacketCard showId="show-1" visible />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Open packet for Trial 2, Sun, Feb 7' })
    );

    expect(await screen.findByRole('dialog')).toHaveTextContent('packet t2');
    expect(mocks.panel).toHaveBeenLastCalledWith(
      expect.objectContaining({ showId: 'show-1', trialId: 't2' })
    );
  });

  it('opens a single trial straight away and stays closed once she closes it', async () => {
    setData([trial('t1', '1', '2027-02-06')]);
    render(<BeforeTrialPacketCard showId="show-1" visible />);

    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open packet for Trial 1,/ })).toBeInTheDocument();
  });

  it('says to add a trial only once the trials have loaded', () => {
    setData([], [], 'loading');
    const { rerender } = render(<BeforeTrialPacketCard showId="show-1" visible />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading trials.');

    setData([]);
    rerender(<BeforeTrialPacketCard showId="show-1" visible />);
    expect(screen.getByRole('status')).toHaveTextContent('Add a trial before printing the packet.');
  });

  it('never counts classes it has not read, and offers a retry when the read failed', async () => {
    setData([trial('t1', '1', '2027-02-06'), trial('t2', '2', '2027-02-07')], [], 'loading');
    mocks.data.classes = undefined;
    const { rerender } = render(<BeforeTrialPacketCard showId="show-1" visible />);
    expect(screen.getAllByText('Loading classes.')).toHaveLength(2);
    expect(screen.queryByText(/0 classes/)).not.toBeInTheDocument();

    mocks.data.dataState = 'error';
    rerender(<BeforeTrialPacketCard showId="show-1" visible />);
    expect(screen.getAllByText('The classes could not be loaded.')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.data.refetch).toHaveBeenCalled();
  });

  it('retries the show itself when the show lookup failed', async () => {
    setData([], [], 'loading');
    mocks.showRead.isError = true;
    mocks.showRead.show = null;
    render(<BeforeTrialPacketCard showId="show-1" visible />);

    expect(screen.getByRole('status')).toHaveTextContent('The trials could not be loaded.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.showRead.refetch).toHaveBeenCalled();
    // The report reads wait on the show; asking them now would query with no show.
    expect(mocks.data.refetch).not.toHaveBeenCalled();
  });

  it('retries the show, not the report reads, while offline with no saved show', async () => {
    setData([], [], 'loading');
    mocks.showRead.show = null;
    mocks.online.value = false;
    render(<BeforeTrialPacketCard showId="show-1" visible />);

    expect(screen.getByRole('status')).toHaveTextContent('Reconnect, then try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.showRead.refetch).toHaveBeenCalled();
    expect(mocks.data.refetch).not.toHaveBeenCalled();
  });

  it('does not open a single trial over the report list on a phone', async () => {
    setData([trial('t1', '1', '2027-02-06')]);
    const { rerender } = render(<BeforeTrialPacketCard showId="show-1" visible={false} />);
    expect(mocks.panel).not.toHaveBeenCalled();

    rerender(<BeforeTrialPacketCard showId="show-1" visible />);
    expect(await screen.findByRole('dialog')).toHaveTextContent('packet t1');
  });
});
