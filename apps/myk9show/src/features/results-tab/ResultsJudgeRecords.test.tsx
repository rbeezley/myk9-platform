import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';

import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { createTestQueryClient, render, screen, waitFor } from '@/test/utils/testUtils';

import type { ResultsClassRow } from './buildResultsClassRows';

const mocks = vi.hoisted(() => ({ previewJudgeRecipient: vi.fn() }));
vi.mock('@/features/show-map/cockpit/trialPacket/emailJudgeRecord', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/features/show-map/cockpit/trialPacket/emailJudgeRecord')
  >()),
  previewJudgeRecipient: mocks.previewJudgeRecipient,
}));

import { judgeRecordPreviewKey } from '@/features/show-map/cockpit/trialPacket/judgeRecordDelivery';
import { ResultsJudgeRecords } from './ResultsJudgeRecords';

function record(overrides: Partial<JudgeRecord> = {}): JudgeRecord {
  const judgeKey = overrides.judgeKey ?? 'judge:p1';
  return {
    key: `${judgeKey}|2026-12-07`,
    judgeKey,
    judgeId: 'p1',
    judgeName: 'Pat Donovan',
    registryId: 'AKC',
    day: '2026-12-07',
    dayLabel: 'Mon, Dec 7',
    ready: true,
    review: { classes: [{ classId: `${judgeKey}-a` }] },
    ...overrides,
  } as unknown as JudgeRecord;
}

function renderList(
  records: JudgeRecord[],
  onOpenRecord = vi.fn(),
  queryClient = createTestQueryClient(),
  rows = records.map(
    item => ({ id: `${item.judgeKey}-a`, judgeDayKey: item.key }) as unknown as ResultsClassRow
  )
) {
  render(
    <ResultsJudgeRecords
      showId="show-1"
      rows={rows}
      records={records}
      timeZone="America/Chicago"
      onOpenRecord={onOpenRecord}
    />,
    { queryClient }
  );
  return onOpenRecord;
}

function preview(overrides: Record<string, unknown> = {}) {
  mocks.previewJudgeRecipient.mockResolvedValue({
    judgeName: 'Pat Donovan',
    email: 'pat@example.com',
    reason: null,
    lastSentAt: null,
    lastSentTo: null,
    latestAttempt: null,
    ...overrides,
  });
}

const attempt = (status: string, at = '2026-12-07T19:05:00Z') => ({
  latestAttempt: { at, to: 'pat@example.com', status, error: null },
});

describe('Email judges their scores (MYK9-3702)', () => {
  beforeEach(() => {
    mocks.previewJudgeRecipient.mockReset();
    preview();
  });

  it('is there before the initials, saying what is missing and linking to that day', () => {
    renderList([record({ ready: false })]);

    expect(screen.getByRole('heading', { name: 'Email judges their scores' })).toBeInTheDocument();
    expect(screen.getByText('Record the initials first')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to initials: Pat Donovan, Mon, Dec 7' })
    ).toHaveAttribute('href', expect.stringContaining('#judge-day-judge'));
    // Undoing initials after a send must not turn into "0 of 1 sent": nothing was asked.
    expect(screen.queryByText(/of 1 sent/)).toBeNull();
    expect(mocks.previewJudgeRecipient).not.toHaveBeenCalled();
  });

  it('says signature outside AKC', () => {
    renderList([record({ ready: false, registryId: 'UKC' })]);

    expect(screen.getByText('Record the signature first')).toBeInTheDocument();
  });

  it('offers Email scores once initialled, and opens that judge-day', async () => {
    const user = userEvent.setup();
    const onOpen = renderList([record()]);

    await screen.findByText('Not sent yet');
    await user.click(screen.getByRole('button', { name: 'Email scores: Pat Donovan, Mon, Dec 7' }));

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'judge:p1|2026-12-07' }));
    expect(mocks.previewJudgeRecipient).toHaveBeenCalledWith({
      showId: 'show-1',
      judgeId: 'p1',
      day: '2026-12-07',
    });
  });

  it('says when it went and to whom, and counts it', async () => {
    preview({
      lastSentAt: '2026-12-07T19:05:00Z',
      lastSentTo: 'pat@example.com',
      ...attempt('delivered'),
    });
    renderList([record()]);

    expect(
      await screen.findByText('Sent on December 7 at 1:05 PM to pat@example.com')
    ).toBeInTheDocument();
    expect(screen.getByText('1 of 1 sent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^View or send again/ })).toBeInTheDocument();
  });

  it('points a judge with no email at the PDF', async () => {
    preview({ email: null, reason: 'no_email' });
    renderList([record()]);

    expect(await screen.findByText('No email on file for the judge')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open to save the PDF/ })).toBeInTheDocument();
  });

  it('says the email did not arrive (MYK9-2713)', async () => {
    preview(attempt('suppressed'));
    renderList([record()]);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'The email to pat@example.com did not arrive.'
    );
    expect(screen.getByText('0 of 1 sent')).toBeInTheDocument();
  });

  it('says a spam complaint as a complaint, not as non-delivery', async () => {
    preview(attempt('complained'));
    renderList([record()]);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'pat@example.com was emailed these scores. The judge marked this as spam.'
    );
  });

  it('keeps checking a send still awaiting confirmation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date('2026-12-07T19:06:00Z'));
      preview(attempt('sent'));
      renderList([record()]);
      await waitFor(() => expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(1));

      preview(attempt('bounced'));
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await screen.findByText(/did not arrive/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says delivery is not confirmed when a mounted line crosses the deadline (MYK9-2737)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date('2026-12-07T19:06:00Z'));
      preview({
        lastSentAt: '2026-12-07T19:05:00Z',
        lastSentTo: 'pat@example.com',
        ...attempt('sent'),
      });
      renderList([record()]);
      await screen.findByText(/^Sent on December 7/);
      expect(screen.queryByText(/have not heard/)).toBeNull();

      await vi.advanceTimersByTimeAsync(15 * 60_000);

      expect(await screen.findByText(/have not heard whether it arrived/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says an old send is unconfirmed at once, and stops checking (MYK9-2737)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date('2026-12-07T19:30:00Z'));
      preview({
        lastSentAt: '2026-12-07T19:05:00Z',
        lastSentTo: 'pat@example.com',
        ...attempt('sent'),
      });
      renderList([record()]);
      expect(await screen.findByText(/have not heard whether it arrived/)).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(60_000);

      expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['still on its way', 'sent'],
    ['delivered', 'delivered'],
    ['never sent', null],
    ['marked as spam', 'complained'],
  ])('raises no non-delivery warning for a send %s', async (_, status) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date('2026-12-07T19:06:00Z'));
      preview(status ? attempt(status) : {});
      renderList([record()]);
      await waitFor(() => expect(screen.queryByText('Checking…')).toBeNull());

      expect(screen.queryByText(/did not arrive|have not heard/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks only about the initialled day when another judge is still to initial', async () => {
    renderList([record(), record({ judgeKey: 'judge:p2', judgeId: 'p2', ready: false })]);

    await screen.findByText('Not sent yet');

    expect(mocks.previewJudgeRecipient).toHaveBeenCalledTimes(1);
    expect(mocks.previewJudgeRecipient).not.toHaveBeenCalledWith(
      expect.objectContaining({ judgeId: 'p2' })
    );
    expect(screen.queryByText(/of 2 sent/)).toBeNull();
  });

  it.each([
    ['the address was removed after a send', { email: null, reason: 'no_email' }],
    ['the judge marked a send as spam', attempt('complained')],
  ])('offers no send when %s', async (_, answer) => {
    preview({ lastSentAt: '2026-12-07T19:05:00Z', lastSentTo: 'pat@example.com', ...answer });
    renderList([record()]);

    expect(
      await screen.findByRole('button', { name: /^Open to save the PDF/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send again|Email scores/ })).toBeNull();
  });

  it('does not count or trust an old answer after a failed refresh', async () => {
    const client = createTestQueryClient();
    client.setQueryData(judgeRecordPreviewKey('show-1', 'p1', '2026-12-07'), {
      judgeName: 'Pat Donovan',
      email: 'pat@example.com',
      reason: null,
      lastSentAt: null,
      lastSentTo: null,
      latestAttempt: null,
    });
    mocks.previewJudgeRecipient.mockRejectedValue(new Error('down'));
    renderList([record()], vi.fn(), client);

    expect(await screen.findByText('Could not check whether it was sent')).toBeInTheDocument();
    expect(screen.queryByText(/of 1 sent/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Open the scores/ })).toBeInTheDocument();
  });

  it('shows no saved answer while offline', async () => {
    const client = createTestQueryClient();
    client.setQueryData(judgeRecordPreviewKey('show-1', 'p1', '2026-12-07'), {
      judgeName: 'Pat Donovan',
      email: 'pat@example.com',
      reason: null,
      lastSentAt: null,
      lastSentTo: null,
      latestAttempt: null,
    });
    onlineManager.setOnline(false);
    try {
      renderList([record()], vi.fn(), client);

      expect(screen.getByText('Emailing needs a connection')).toBeInTheDocument();
      expect(screen.queryByText('Not sent yet')).toBeNull();
      expect(screen.queryByText(/of 1 sent/)).toBeNull();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('offers no send until the answer is in', () => {
    mocks.previewJudgeRecipient.mockReturnValue(new Promise(() => {}));
    renderList([record()]);

    expect(screen.getByText('Checking…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open the scores/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Email scores/ })).toBeNull();
    expect(screen.queryByText(/of 1 sent/)).toBeNull();
  });

  it.each([
    ['a class has no judge', ['Pat Donovan', ''], 'Set a judge on Show Desk first.'],
    [
      'every judge is set but no class has dogs',
      ['Pat Donovan'],
      'A judge shows here once their classes have dogs entered.',
    ],
  ])('says why the list is empty when %s', (_, judges, message) => {
    const rows = judges.map(
      (judgeName, index) => ({ id: `c${index}`, judgeName }) as unknown as ResultsClassRow
    );
    renderList([], vi.fn(), createTestQueryClient(), rows);

    expect(screen.getByText(message)).toBeInTheDocument();
  });
});
