import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { render, screen, waitFor } from '@/test/utils/testUtils';

const mocks = vi.hoisted(() => ({
  printIframeAndWait: vi.fn(),
  getClassScoreAudits: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock('@/pages/secretary/ReportsPage/reportPreviewUtils', () => ({
  printIframeAndWait: mocks.printIframeAndWait,
}));
vi.mock('@/services/database/entries/scoreAudit', () => ({
  getClassScoreAudits: mocks.getClassScoreAudits,
}));

import { TrialPacketPanel } from './TrialPacketPanel';

const BUILT = { timeout: 15000 };

function row(id: string, judgeName: string, overrides: Partial<ResultsClassRow> = {}) {
  return {
    id,
    trialId: 't1',
    trialDate: '2026-12-07',
    trialLabel: 'Trial 1',
    name: `Class ${id}`,
    judgeName,
    judgeId: `id-${judgeName}`,
    judgeSignedOffAt: null,
    registryId: 'AKC',
    runFinished: true,
    takesJudgeSignOff: true,
    entries: [
      {
        entryId: `e-${id}`,
        armband: '101',
        dogName: 'Juni',
        handlerName: 'Jamie Walker',
        placement: 1,
        resultLabel: 'Q',
        qualified: true,
        timeLabel: '0:41.25',
        faults: 0,
      },
    ],
    ...overrides,
  } as unknown as ResultsClassRow;
}

const ROWS = [
  row('interior', 'Pat'),
  row('exterior', 'Sam'),
  row('container', 'Pat'),
  row('cancelled', 'Pat', { takesJudgeSignOff: false }),
];
const REVIEW = {
  rows: ROWS,
  entries: [],
  showName: 'Winter Trial',
  timeZone: 'America/Los_Angeles',
};

function renderPanel(judgeKey: string | null) {
  URL.createObjectURL = vi.fn(() => 'blob:review');
  URL.revokeObjectURL = vi.fn();
  render(
    <TrialPacketPanel
      open
      mode="judge-review"
      showId="show-1"
      onClose={vi.fn()}
      review={{ ...REVIEW, judgeKey }}
    />
  );
}

describe('judge review packet panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.printIframeAndWait.mockResolvedValue(true);
    mocks.getClassScoreAudits.mockResolvedValue(new Map());
    onlineManager.setOnline(true);
  });

  it("opens on the judge it was opened for and reads the history of only the judges' classes", async () => {
    renderPanel('judge:id-Pat');

    expect(await screen.findByText(/one results page per class/)).toBeInTheDocument();
    expect(screen.getByText('Pat', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pat\s*2 classes/ })).toHaveAttribute(
      'aria-current',
      'true'
    );
    expect(screen.getByText('2 classes · 2 pages to initial')).toBeInTheDocument();
    expect(mocks.getClassScoreAudits).toHaveBeenCalledWith(['interior', 'exterior', 'container']);
  });

  it("prints one judge's packet without recording anything as printed", async () => {
    const user = userEvent.setup();
    renderPanel('judge:id-Sam');

    const print = await screen.findByRole('button', { name: "Print Sam's results" });
    await waitFor(() => expect(print).toBeEnabled(), BUILT);
    await user.click(print);

    expect(mocks.printIframeAndWait).toHaveBeenCalledTimes(1);
  });

  it('lets the secretary switch to every judge', async () => {
    const user = userEvent.setup();
    renderPanel('judge:id-Sam');

    await user.click(await screen.findByRole('button', { name: /Every judge/ }));

    expect(screen.getByRole('button', { name: 'Print all 2 packets' })).toBeInTheDocument();
  });

  it('still prints when the score history cannot be read, and says changed scores are not marked', async () => {
    mocks.getClassScoreAudits.mockRejectedValue(new Error('offline'));
    renderPanel(null);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Scores changed after the judge submitted them are not marked'
    );
    const print = await screen.findByRole('button', { name: 'Print all 2 packets' });
    await waitFor(() => expect(print).toBeEnabled(), BUILT);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('builds the packet with the network offline, saying the score history is not available', async () => {
    onlineManager.setOnline(false);
    mocks.getClassScoreAudits.mockImplementation(() => new Promise(() => {}));
    renderPanel(null);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are offline, so the score history is not available.'
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Scores changed after the judge submitted them are not marked'
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(mocks.getClassScoreAudits).not.toHaveBeenCalled();
    const print = await screen.findByRole('button', { name: 'Print all 2 packets' });
    await waitFor(() => expect(print).toBeEnabled(), BUILT);
  });

  it('says so when a judge is still judging', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:review');
    URL.revokeObjectURL = vi.fn();
    render(
      <TrialPacketPanel
        open
        mode="judge-review"
        showId="show-1"
        onClose={vi.fn()}
        review={{ ...REVIEW, rows: [row('a', 'Pat', { runFinished: false })], judgeKey: null }}
      />
    );

    expect(await screen.findByText(/Pat has classes still running/)).toBeInTheDocument();
  });

  describe('opened for one judge-day (MYK9-2693)', () => {
    const SUNDAY = row('sunday', 'Pat', { trialDate: '2026-12-06' });
    function renderDay(
      judgeKey: string | null,
      onPrinted: (printed: unknown) => void,
      rows = [...ROWS, SUNDAY]
    ) {
      URL.createObjectURL = vi.fn(() => 'blob:review');
      URL.revokeObjectURL = vi.fn();
      render(
        <TrialPacketPanel
          open
          mode="judge-review"
          showId="show-1"
          onClose={vi.fn()}
          review={{ ...REVIEW, rows, judgeKey, day: '2026-12-07', onPrinted }}
        />
      );
    }

    it("holds only that day's classes and reports the judge-day once the print dialog closes", async () => {
      const onPrinted = vi.fn();
      const user = userEvent.setup();
      renderDay('judge:id-Pat', onPrinted);

      expect(await screen.findByText(/Mon, Dec 7/)).toBeInTheDocument();
      expect(screen.getByText('2 classes · 2 pages to initial')).toBeInTheDocument();
      expect(onPrinted).not.toHaveBeenCalled();
      const print = await screen.findByRole('button', { name: "Print Pat's results" });
      await waitFor(() => expect(print).toBeEnabled(), BUILT);
      await user.click(print);

      await waitFor(() =>
        expect(onPrinted).toHaveBeenCalledWith([{ judgeKey: 'judge:id-Pat', day: '2026-12-07' }])
      );
    });

    it('reports every judge-day an Every judge packet printed', async () => {
      const onPrinted = vi.fn();
      const user = userEvent.setup();
      renderDay(null, onPrinted);

      const print = await screen.findByRole('button', { name: 'Print all 2 packets' });
      await waitFor(() => expect(print).toBeEnabled(), BUILT);
      await user.click(print);

      await waitFor(() => expect(onPrinted).toHaveBeenCalledTimes(1));
      expect(onPrinted.mock.calls[0]![0]).toEqual(
        expect.arrayContaining([
          { judgeKey: 'judge:id-Pat', day: '2026-12-07' },
          { judgeKey: 'judge:id-Sam', day: '2026-12-07' },
        ])
      );
    });

    it('reports nothing for a packet of results so far', async () => {
      const onPrinted = vi.fn();
      const user = userEvent.setup();
      renderDay('judge:id-Pat', onPrinted, [
        row('a', 'Pat'),
        row('b', 'Pat', { runFinished: false }),
      ]);

      const print = await screen.findByRole('button', { name: "Print Pat's results" });
      await waitFor(() => expect(print).toBeEnabled(), BUILT);
      await user.click(print);
      expect(mocks.printIframeAndWait).toHaveBeenCalledTimes(1);
      expect(onPrinted).not.toHaveBeenCalled();
    });

    it('reports nothing for a finished day when the print dialog did not open', async () => {
      mocks.printIframeAndWait.mockResolvedValue(false);
      const onPrinted = vi.fn();
      const user = userEvent.setup();
      renderDay('judge:id-Pat', onPrinted);

      const print = await screen.findByRole('button', { name: "Print Pat's results" });
      await waitFor(() => expect(print).toBeEnabled(), BUILT);
      await user.click(print);
      await waitFor(() => expect(mocks.printIframeAndWait).toHaveBeenCalledTimes(1));
      expect(onPrinted).not.toHaveBeenCalled();
    });
  });
});
