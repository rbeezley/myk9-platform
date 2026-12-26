import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';

import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';

import type { ResultsClassRow } from './buildResultsClassRows';

const mocks = vi.hoisted(() => ({ previewJudgeRecipient: vi.fn() }));
vi.mock('@/features/show-map/cockpit/trialPacket/emailJudgeRecord', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/features/show-map/cockpit/trialPacket/emailJudgeRecord')
  >()),
  previewJudgeRecipient: mocks.previewJudgeRecipient,
}));

import { ResultsJudgeProgress } from './ResultsJudgeProgress';
import { getJudgeDayHref } from './resultsTabRoutes';

function record(overrides: Partial<JudgeRecord> & { done?: boolean; finished?: number }) {
  const { done = true, finished = 2, ...rest } = overrides;
  const judgeKey = rest.judgeKey ?? 'judge:p1';
  const day = rest.day ?? '2026-12-07';
  return {
    key: `${judgeKey}|${day}`,
    judgeKey,
    judgeId: 'p1',
    judgeName: 'Pat Donovan',
    registryId: 'AKC',
    day,
    dayLabel: 'Mon, Dec 7',
    sections: [],
    classCount: 2,
    pageCount: 2,
    ready: false,
    review: { classes: [{ classId: `${judgeKey}-${day}-a` }], done, finishedCount: finished },
    ...rest,
  } as unknown as JudgeRecord;
}

/** The sign-off rows behind a record: two classes of the judge's day. */
function rowsFor(item: JudgeRecord, overrides: Partial<ResultsClassRow> = {}): ResultsClassRow[] {
  return ['a', 'b'].map(
    suffix =>
      ({
        id: `${item.judgeKey}-${item.day}-${suffix}`,
        name: `Class ${suffix.toUpperCase()}`,
        trialId: 't1',
        trialLabel: 'Trial 1',
        trialDate: item.day,
        judgeId: 'p1',
        judgeName: item.judgeName,
        judgeDayKey: `${item.judgeKey}|${item.day}`,
        registryId: item.registryId,
        takesJudgeSignOff: true,
        runFinished: true,
        signOffRecordable: true,
        signOffNeedsCompletion: false,
        judgeSignedOffAt: item.ready ? '2026-12-07T20:00:00Z' : null,
        ...overrides,
      }) as unknown as ResultsClassRow
  );
}

function props(
  overrides: Partial<React.ComponentProps<typeof ResultsJudgeProgress>> = {}
): React.ComponentProps<typeof ResultsJudgeProgress> {
  const records = overrides.records ?? [record({})];
  return {
    showId: 'show-1',
    rows: records.flatMap(item => rowsFor(item)),
    records,
    printed: new Set(),
    returnTo: '/shows/show-1/results',
    pending: false,
    onPrint: vi.fn(),
    onOpenRecord: vi.fn(),
    onRecordInitials: vi.fn(),
    onUndo: vi.fn(),
    ...overrides,
  };
}

describe('ResultsJudgeProgress', () => {
  it('counts judge days, grouped under each day', () => {
    const sunday = record({
      judgeKey: 'judge:p2',
      judgeName: 'Sam Lee',
      day: '2026-12-06',
      dayLabel: 'Sun, Dec 6',
      ready: true,
    });
    render(<ResultsJudgeProgress {...props({ records: [sunday, record({})] })} />);

    expect(screen.getByRole('heading', { name: 'Judge initials' })).toBeInTheDocument();
    expect(screen.getByText('1 of 2 recorded')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sun, Dec 6' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Mon, Dec 7' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print every judge/ })).toBeNull();
  });

  it('puts a class with no judge under its own day, never under the last dated day (MYK9-3249)', () => {
    const monday = record({});
    const tuesday = record({
      judgeKey: 'judge:p2',
      judgeName: 'Sam Lee',
      day: '2026-12-08',
      dayLabel: 'Tue, Dec 8',
    });
    const loose = (id: string, trialDate: string | null): ResultsClassRow =>
      ({
        ...rowsFor(monday)[0]!,
        id,
        name: `Loose ${id}`,
        judgeId: '',
        judgeName: '',
        judgeDayKey: `class:${id}`,
        trialDate,
        runFinished: true,
      }) as ResultsClassRow;
    const p = props({ records: [tuesday, monday] });
    render(
      <ResultsJudgeProgress {...p} rows={[...p.rows, loose('x', '2026-12-07'), loose('y', null)]} />
    );

    const headings = screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent);
    expect(headings).toEqual(['Mon, Dec 7', 'Tue, Dec 8', 'Date not set']);
    const dayOf = (name: string) => screen.getByRole('heading', { name }).closest('details')!;
    const monday4 = dayOf('Mon, Dec 7');
    expect(monday4).toHaveTextContent('Loose x');
    expect(monday4).not.toHaveTextContent('Loose y');
    expect(dayOf('Tue, Dec 8')).not.toHaveTextContent('Loose');
    expect(dayOf('Date not set')).toHaveTextContent('Loose y');
  });

  it('splits initials due now from days still in progress', () => {
    const inProgress = record({
      judgeKey: 'judge:p2',
      day: '2026-12-08',
      dayLabel: 'Tue, Dec 8',
      done: false,
      finished: 1,
    });
    const initialled = record({
      judgeKey: 'judge:p3',
      day: '2026-12-09',
      dayLabel: 'Wed',
      ready: true,
    });
    render(<ResultsJudgeProgress {...props({ records: [record({}), inProgress, initialled] })} />);

    expect(screen.getByText('1 of 3 recorded')).toBeInTheDocument();
    // MYK9-3249: the day with initials due opens itself; later days wait for a tap.
    const dayOf = (name: string) => screen.getByRole('heading', { name }).closest('details')!;
    expect(dayOf('Mon, Dec 7')).toHaveAttribute('open');
    // A day with scores opens; a finished day folds away.
    expect(dayOf('Tue, Dec 8')).toHaveAttribute('open');
    expect(dayOf('Tue, Dec 8')).toHaveTextContent('Judging');
    expect(dayOf('Wed')).not.toHaveAttribute('open');
    expect(dayOf('Wed')).toHaveTextContent('Complete');
  });

  it('offers what is finished so far while the judge is still judging', async () => {
    const user = userEvent.setup();
    const p = props({ records: [record({ done: false, finished: 1 })] });
    render(<ResultsJudgeProgress {...p} />);

    expect(screen.getByText('1 of 2 classes done')).toBeInTheDocument();
    // A day with scores opens itself.
    expect(screen.getByRole('heading', { name: 'Mon, Dec 7' }).closest('details')).toHaveAttribute(
      'open'
    );
    await user.click(
      screen.getByRole('button', { name: 'Print results so far: Pat Donovan, Mon, Dec 7' })
    );
    expect(p.onPrint).toHaveBeenCalledWith(expect.objectContaining({ key: 'judge:p1|2026-12-07' }));
    expect(screen.queryByRole('button', { name: /Record initials/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Judge's record/ })).toBeNull();
  });

  const dayOf = (name: string) => screen.getByRole('heading', { name }).closest('details')!;
  const tuesdayOf = (overrides: { done: boolean; finished: number }) =>
    record({
      judgeKey: 'judge:p2',
      day: '2026-12-08',
      dayLabel: 'Tue, Dec 8',
      ...overrides,
    });

  it("opens at the judge's day a Needs Attention link names, and scrolls to that row (MYK9-3254)", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const monday = record({});
    const tuesday = tuesdayOf({ done: false, finished: 1 });
    const href = getJudgeDayHref('show-1', 'judge:p2|2026-12-08');
    render(<ResultsJudgeProgress {...props({ records: [monday, tuesday] })} />, {
      initialRoute: href.replace('/shows/show-1/results', '/results'),
    });

    // Tuesday is still being judged, so it would wait closed; the link opens it.
    expect(dayOf('Tue, Dec 8')).toHaveAttribute('open');
    const row = document.getElementById('judge-day-judge:p2|2026-12-08');
    expect(row).not.toBeNull();
    expect(dayOf('Tue, Dec 8')).toContainElement(row);
    expect(scrollIntoView.mock.instances).toContain(row);
  });

  it('lands a link on an assigned judge whose name is not on this device (MYK9-3254)', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const monday = record({});
    // Judge p3 is assigned by id, but no name resolved: no judge record, an unjudged group.
    const nameless = rowsFor(record({ judgeKey: 'judge:p3', day: '2026-12-08' }), {
      judgeId: 'p3',
      judgeName: '',
    });
    const p = props({ records: [monday] });
    const href = getJudgeDayHref('show-1', 'judge:p3|2026-12-08');
    render(<ResultsJudgeProgress {...p} rows={[...p.rows, ...nameless]} />, {
      initialRoute: href.replace('/shows/show-1/results', '/results'),
    });

    const row = document.getElementById('judge-day-judge:p3|2026-12-08');
    expect(row).not.toBeNull();
    expect(row!.closest('details')).toHaveAttribute('open');
    expect(scrollIntoView.mock.instances).toContain(row);
  });

  it('scrolls to the linked judge once per navigation, not on every rebuilt record (MYK9-3254)', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const href = getJudgeDayHref('show-1', 'judge:p2|2026-12-08').replace(
      '/shows/show-1/results',
      '/results'
    );
    function FollowLink() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(href)}>
          Follow the link again
        </button>
      );
    }
    const build = (finished: number) => {
      const monday = record({});
      const tuesday = tuesdayOf({ done: false, finished });
      return { records: [monday, tuesday], rows: [...rowsFor(monday), ...rowsFor(tuesday)] };
    };
    const { rerender } = render(
      <>
        <ResultsJudgeProgress {...props(build(1))} />
        <FollowLink />
      </>,
      { initialRoute: href }
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // Scores or initials arrive: every record is a new object for the same target.
    rerender(
      <>
        <ResultsJudgeProgress {...props(build(2))} />
        <FollowLink />
      </>
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // Following the link again is a new navigation, so it scrolls again.
    await userEvent.click(screen.getByRole('button', { name: 'Follow the link again' }));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(2));
  });

  it('keeps a day open after its last initials are recorded (MYK9-3249)', () => {
    const monday = record({});
    const tuesday = tuesdayOf({ done: false, finished: 1 });
    const p = props({ records: [monday, tuesday] });
    const { rerender } = render(<ResultsJudgeProgress {...p} />);
    expect(dayOf('Mon, Dec 7')).toHaveAttribute('open');

    const initialled = record({ ready: true });
    rerender(
      <ResultsJudgeProgress
        {...p}
        records={[initialled, tuesday]}
        rows={[...rowsFor(initialled), ...rowsFor(tuesday)]}
      />
    );
    expect(dayOf('Mon, Dec 7')).toHaveAttribute('open');
    expect(dayOf('Mon, Dec 7')).toHaveTextContent('Complete');
  });

  it('folds a day not started, and keeps a day open once its work shows (MYK9-3249)', () => {
    const monday = record({ done: false, finished: 1 });
    const tuesday = tuesdayOf({ done: false, finished: 0 });
    const notStarted = rowsFor(tuesday, { runFinished: false, scoredCount: 0 });
    const p = props({ records: [monday, tuesday], rows: [...rowsFor(monday), ...notStarted] });
    const { rerender } = render(<ResultsJudgeProgress {...p} />);
    expect(dayOf('Mon, Dec 7')).toHaveAttribute('open');
    expect(dayOf('Tue, Dec 8')).not.toHaveAttribute('open');
    expect(dayOf('Tue, Dec 8')).toHaveTextContent('Not started');

    const tuesdayDue = tuesdayOf({ done: true, finished: 2 });
    rerender(
      <ResultsJudgeProgress
        {...p}
        records={[monday, tuesdayDue]}
        rows={[...rowsFor(monday), ...rowsFor(tuesdayDue)]}
      />
    );
    expect(dayOf('Tue, Dec 8')).toHaveAttribute('open');
    expect(dayOf('Mon, Dec 7')).toHaveAttribute('open');
  });

  it('keeps a day the secretary closed closed when it would open on its own (MYK9-3249)', async () => {
    const user = userEvent.setup();
    const monday = record({ done: false, finished: 1 });
    const tuesday = tuesdayOf({ done: false, finished: 0 });
    const p = props({
      records: [monday, tuesday],
      rows: [...rowsFor(monday), ...rowsFor(tuesday, { runFinished: false, scoredCount: 0 })],
    });
    const { rerender } = render(<ResultsJudgeProgress {...p} />);
    expect(dayOf('Tue, Dec 8')).not.toHaveAttribute('open');

    await user.click(screen.getByText('Tue, Dec 8'));
    expect(dayOf('Tue, Dec 8')).toHaveAttribute('open');
    await user.click(screen.getByText('Tue, Dec 8'));
    expect(dayOf('Tue, Dec 8')).not.toHaveAttribute('open');

    // Tuesday's initials become due, which would open it by default; the secretary's choice wins.
    const tuesdayDue = tuesdayOf({ done: true, finished: 2 });
    rerender(
      <ResultsJudgeProgress
        {...p}
        records={[monday, tuesdayDue]}
        rows={[...rowsFor(monday), ...rowsFor(tuesdayDue)]}
      />
    );
    expect(dayOf('Tue, Dec 8')).toHaveTextContent('1 ready');
    expect(dayOf('Tue, Dec 8')).not.toHaveAttribute('open');
  });

  it('says when results become available instead of offering an empty print (MYK9-3249)', () => {
    const item = record({ done: false, finished: 0 });
    render(
      <ResultsJudgeProgress
        {...props({
          records: [item],
          rows: rowsFor(item, { runFinished: false, scoredCount: 0 }),
        })}
      />
    );

    const day = document.querySelector('[data-judge-day-group]') as HTMLDetailsElement;
    day.open = true;
    fireEvent(day, new Event('toggle'));
    expect(screen.getByRole('button', { name: /^Not started: Pat Donovan/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Print results so far/ })).toBeNull();
  });

  it('keeps the partial print once a dog is scored, before any class finishes', () => {
    const item = record({ done: false, finished: 0 });
    render(
      <ResultsJudgeProgress
        {...props({
          records: [item],
          rows: rowsFor(item, { runFinished: false, scoredCount: 1 }),
        })}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Print results so far: Pat Donovan, Mon, Dec 7' })
    ).toBeInTheDocument();
  });

  it('asks for the print for initials once the day is done, with recording offered quietly', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ResultsJudgeProgress {...p} />);

    const [, first, second] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Print for initials: Pat Donovan, Mon, Dec 7');
    expect(second).toHaveAccessibleName('Record initials: Pat Donovan, Mon, Dec 7');
    expect(screen.queryByRole('button', { name: /Judge's record/ })).toBeNull();
    await user.click(first!);
    expect(p.onPrint).toHaveBeenCalledWith(expect.objectContaining({ key: 'judge:p1|2026-12-07' }));
    await user.click(second!);
    expect(p.onRecordInitials).toHaveBeenCalledWith(
      ['judge:p1-2026-12-07-a', 'judge:p1-2026-12-07-b'],
      'AKC'
    );
  });

  it('leaves the solid primary button to the promoted next step, never a judge-day row (MYK9-3249)', () => {
    const { unmount } = render(<ResultsJudgeProgress {...props()} />);
    for (const button of screen.getAllByRole('button')) {
      expect(button.className).not.toMatch(/(^|\s)bg-primary(\s|$)/);
    }
    unmount();

    render(<ResultsJudgeProgress {...props({ printed: new Set(['judge:p1|2026-12-07']) })} />);
    const record = screen.getByRole('button', { name: /^Record initials/ });
    expect(record.className).not.toMatch(/(^|\s)bg-primary(\s|$)/);
    expect(record.className).toMatch(/border/);
  });

  it('keeps one emphasized action in the record step: Print again is quieter than Record initials', () => {
    render(<ResultsJudgeProgress {...props({ printed: new Set(['judge:p1|2026-12-07']) })} />);
    const record = screen.getByRole('button', { name: /^Record initials/ });
    const again = screen.getByRole('button', { name: /^Print again/ });
    expect(record.className).toMatch(/(^|\s)border-border(\s|$)/);
    expect(again.className).not.toMatch(/(^|\s)border-border(\s|$)/);
    expect(again.className).toMatch(/min-h-11/);
    expect(again.className).not.toMatch(/(^|\s)bg-primary(\s|$)/);
  });

  it('keeps one emphasized action in the initials step: recording is quieter than the print', () => {
    render(<ResultsJudgeProgress {...props()} />);
    const print = screen.getByRole('button', { name: /^Print for initials/ });
    const already = screen.getByRole('button', { name: /^Record initials/ });
    expect(print.className).toMatch(/(^|\s)border-border(\s|$)/);
    expect(already.className).not.toMatch(/(^|\s)border-border(\s|$)/);
    expect(already.className).toMatch(/min-h-11/);
  });

  it('moves only the printed day on to recording the initials', async () => {
    const user = userEvent.setup();
    const sunday = record({ day: '2026-12-06', dayLabel: 'Sun, Dec 6' });
    const p = props({ records: [sunday], printed: new Set(['judge:p1|2026-12-07']) });
    const { unmount } = render(<ResultsJudgeProgress {...p} />);
    expect(
      screen.getByRole('button', { name: 'Print for initials: Pat Donovan, Sun, Dec 6' })
    ).toBeInTheDocument();
    unmount();

    const monday = props({ printed: new Set(['judge:p1|2026-12-07']) });
    render(<ResultsJudgeProgress {...monday} />);

    const [, ...buttons] = screen.getAllByRole('button');
    expect(buttons[0]).toHaveAccessibleName('Record initials: Pat Donovan, Mon, Dec 7');
    expect(buttons[1]).toHaveAccessibleName('Print again: Pat Donovan, Mon, Dec 7');
    expect(screen.queryByRole('button', { name: /Print for initials/ })).toBeNull();
    await user.click(buttons[1]!);
    expect(monday.onPrint).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'judge:p1|2026-12-07' })
    );
  });

  it('holds the initials until every class is marked complete', () => {
    const item = record({});
    render(
      <ResultsJudgeProgress
        {...props({
          records: [item],
          rows: rowsFor(item, { signOffRecordable: false, signOffNeedsCompletion: true }),
        })}
      />
    );

    expect(screen.getByRole('button', { name: /Record initials/ })).toBeDisabled();
    expect(screen.getByText('Mark each class complete first.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Mark complete first/ })).toHaveLength(2);
  });

  it("offers the judge's record and an undo per class once the day is initialled", async () => {
    const user = userEvent.setup();
    const p = props({ records: [record({ ready: true })] });
    render(<ResultsJudgeProgress {...p} />);

    expect(screen.getByText('Initials recorded')).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
    // A finished day is folded until it is asked for.
    await user.click(screen.getByText('Mon, Dec 7'));
    await user.click(screen.getByRole('button', { name: 'Print again: Pat Donovan, Mon, Dec 7' }));
    expect(p.onPrint).toHaveBeenCalledWith(expect.objectContaining({ key: 'judge:p1|2026-12-07' }));
    await user.click(
      screen.getByRole('button', { name: "Judge's record: Pat Donovan, Mon, Dec 7" })
    );
    expect(p.onOpenRecord).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'judge:p1|2026-12-07' })
    );
    await user.click(screen.getByRole('button', { name: /^Initials recorded: .* classes$/ }));
    await user.click(screen.getByRole('button', { name: 'Undo initials: Class A' }));
    expect(p.onUndo).toHaveBeenCalledWith('judge:p1-2026-12-07-a', 'AKC');
  });

  it('says signed outside AKC, with the UKC reminder once signed', () => {
    render(
      <ResultsJudgeProgress {...props({ records: [record({ registryId: 'UKC', ready: true })] })} />
    );

    expect(screen.getByRole('heading', { name: 'Judge signatures' })).toBeInTheDocument();
    expect(screen.getByText('1 of 1 recorded')).toBeInTheDocument();
    expect(
      screen.getByText("UKC: give the judge a copy of the signed judge's book before they leave.")
    ).toBeVisible();
  });

  it("words each judge's row from that judge's registry on a mixed day", () => {
    const ukc = record({
      judgeKey: 'judge:p2',
      judgeId: 'p2',
      judgeName: 'Sam Lee',
      registryId: 'UKC',
    });
    render(<ResultsJudgeProgress {...props({ records: [record({}), ukc] })} />);

    expect(
      screen.getByRole('button', { name: /^Ready for signature: Sam Lee/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Ready for initials: Pat Donovan/ })
    ).toBeInTheDocument();
  });

  it('records a signature, not initials, outside AKC', () => {
    render(<ResultsJudgeProgress {...props({ records: [record({ registryId: 'UKC' })] })} />);

    expect(
      screen.getByRole('button', {
        name: 'Record signature: Pat Donovan, Mon, Dec 7',
      })
    ).toBeInTheDocument();
  });

  it('shows no reminder for AKC', () => {
    render(<ResultsJudgeProgress {...props({ records: [record({ ready: true })] })} />);

    expect(screen.queryByText(/signed judge's book/)).toBeNull();
  });

  it('shows nothing when no judge has a day to review', () => {
    const { container } = render(<ResultsJudgeProgress {...props({ records: [] })} />);

    expect(container).toBeEmptyDOMElement();
  });

  beforeEach(() => {
    mocks.previewJudgeRecipient.mockReset();
  });

  describe('delivery of the emailed record (MYK9-2713)', () => {
    const preview = (latestAttempt: unknown) =>
      mocks.previewJudgeRecipient.mockResolvedValue({
        judgeName: 'Pat Donovan',
        email: 'pat@example.com',
        reason: null,
        lastSentAt: null,
        lastSentTo: null,
        latestAttempt,
      });
    const renderRow = () =>
      render(<ResultsJudgeProgress {...props({ records: [record({ ready: true })] })} />);

    it('says the email did not arrive when the newest attempt was suppressed', async () => {
      preview({
        at: '2026-12-07T19:05:00Z',
        to: 'pat@example.com',
        status: 'suppressed',
        error: null,
      });
      renderRow();

      expect(await screen.findByText(/did not arrive/)).toHaveTextContent(
        'Pat Donovan: the email to pat@example.com did not arrive.'
      );
      expect(mocks.previewJudgeRecipient).toHaveBeenCalledWith({
        showId: 'show-1',
        judgeId: 'p1',
        day: '2026-12-07',
      });
    });

    it('keeps the warning when a day with a judge still judging is folded', async () => {
      preview({
        at: '2026-12-07T19:05:00Z',
        to: 'pat@example.com',
        status: 'suppressed',
        error: null,
      });
      const stillJudging = record({
        judgeKey: 'judge:p2',
        judgeId: 'p2',
        judgeName: 'Sam Lee',
        done: false,
        finished: 1,
      });
      render(
        <ResultsJudgeProgress {...props({ records: [record({ ready: true }), stillJudging] })} />
      );
      const day = document.querySelector('[data-judge-day-group]') as HTMLDetailsElement;
      day.open = false;
      fireEvent(day, new Event('toggle'));

      expect(await screen.findByText(/did not arrive/)).toBeVisible();
      expect(screen.getAllByText(/did not arrive/)).toHaveLength(1);
      expect(mocks.previewJudgeRecipient).not.toHaveBeenCalledWith(
        expect.objectContaining({ judgeId: 'p2' })
      );
    });

    it('says a spam complaint as a complaint, not as non-delivery', async () => {
      preview({
        at: '2026-12-07T19:05:00Z',
        to: 'pat@example.com',
        status: 'complained',
        error: null,
      });
      renderRow();

      expect(await screen.findByText(/marked this as spam/)).toHaveTextContent(
        'Pat Donovan: pat@example.com was emailed this record. The judge marked this as spam.'
      );
      expect(screen.queryByText(/did not arrive/)).toBeNull();
    });

    it('keeps checking a send still awaiting confirmation, with no dialog open', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.setSystemTime(new Date('2026-12-07T19:06:00Z'));
        preview({
          at: '2026-12-07T19:05:00Z',
          to: 'pat@example.com',
          status: 'sent',
          error: null,
        });
        renderRow();
        await waitFor(() => expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(1));
        expect(screen.queryByText(/did not arrive/)).toBeNull();

        preview({
          at: '2026-12-07T19:05:00Z',
          to: 'pat@example.com',
          status: 'bounced',
          error: null,
        });
        await vi.advanceTimersByTimeAsync(10_000);

        expect(await screen.findByText(/did not arrive/)).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('stops checking an old sent attempt and says delivery is not confirmed (MYK9-2737)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.setSystemTime(new Date('2026-12-07T19:20:00Z'));
        preview({
          at: '2026-12-07T19:00:00Z',
          to: 'pat@example.com',
          status: 'sent',
          error: null,
        });
        renderRow();

        expect(await screen.findByText(/have not heard whether it arrived/)).toHaveTextContent(
          'Pat Donovan: the email to pat@example.com was sent, but we have not heard whether it arrived.'
        );
        await vi.advanceTimersByTimeAsync(60_000);
        expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows the unconfirmed note when a mounted row crosses the deadline with no new data', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.setSystemTime(new Date('2026-12-07T19:06:00Z'));
        preview({
          at: '2026-12-07T19:05:00Z',
          to: 'pat@example.com',
          status: 'sent',
          error: null,
        });
        renderRow();
        await waitFor(() => expect(mocks.previewJudgeRecipient).toHaveBeenCalled());
        expect(screen.queryByText(/have not heard/)).toBeNull();

        await vi.advanceTimersByTimeAsync(15 * 60_000);

        expect(await screen.findByText(/have not heard whether it arrived/)).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('says nothing when it was delivered or never sent', async () => {
      preview({
        at: '2026-12-07T19:05:00Z',
        to: 'pat@example.com',
        status: 'delivered',
        error: null,
      });
      const { unmount } = renderRow();
      await waitFor(() => expect(mocks.previewJudgeRecipient).toHaveBeenCalled());
      expect(screen.queryByText(/did not arrive/)).toBeNull();
      unmount();

      preview(null);
      renderRow();
      await waitFor(() => expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(2));
      expect(screen.queryByText(/did not arrive/)).toBeNull();
    });
  });
});
