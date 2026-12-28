/**
 * MYK9-3595: Finish never recommends a step the screen it opens would refuse.
 */
import { fromAny } from '@total-typescript/shoehorn';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';

import { NO_FLAGS } from '@/features/show-closeout/flaggedPullsTestUtils';
import type { SyncableTrial } from '@/store/trial-store-types';
import { TEST_CLUB_NOT_SENT_MESSAGE } from '@/pages/secretary/ResultsSubmissionPage/testClubRefusal';
import { render } from '@/test/utils/testUtils';
import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsFinishRow } from './ResultsFinishRow';
import { RESULTS_FILE_REFUSED_NOTE } from './useHoldUnsendableResults';

const mocks = vi.hoisted(() => ({
  unsynced: vi.fn(),
  classSync: vi.fn(),
  akcRead: vi.fn(),
  preflight: vi.fn(),
  records: { isRefetchError: false, fetchStatus: 'idle' },
  online: true,
  club: { isTestClub: false, isPending: false, isOrdinaryClub: true },
}));

vi.mock('@/hooks/useNetworkStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useNetworkStatus')>()),
  useIsOnline: () => mocks.online,
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (select: (state: object) => unknown) =>
    select({ trialsHasConfirmedSnapshot: true, trialClassesHasConfirmedSnapshot: true }),
}));
vi.mock('./useFinishIncidents', () => ({
  useFinishIncidents: () => ({
    status: 'read' as const,
    summary: { reportableCount: 0, urgentCount: 0 },
  }),
}));
vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useResultSubmissions: () => ({ data: [], isSuccess: true, ...mocks.records }),
}));
vi.mock('@/features/results-tab/useClassUnsyncedScores', () => ({
  classHasUnsyncedScores: (id: string) => mocks.unsynced(id),
}));
vi.mock('./useClassRowSyncState', () => ({
  readClassRowSyncState: (id: string) => mocks.classSync(id),
}));
vi.mock('@/hooks/queries/useAKCSubmissionData', () => ({
  useAKCSubmissionData: (showId: string) => mocks.akcRead(showId),
}));
vi.mock('@/pages/secretary/ResultsSubmissionPage/akcPreflight', () => ({
  checkAKCSubmission: () => mocks.preflight(),
}));
vi.mock('@/pages/secretary/ResultsSubmissionPage/useShowClubIsTest', () => ({
  useShowClubIsTest: () => mocks.club,
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { subscribe: () => () => {} },
  replicatedClassesTable: { subscribe: () => () => {} },
}));

const trials = [fromAny<SyncableTrial, unknown>({ id: 't1', showId: 'show-1', registryId: 'AKC' })];
const row = (extra: object) =>
  fromAny<ResultsClassRow, unknown>({
    id: 'c1',
    trialId: 't1',
    phase: 'done',
    expectedCount: 4,
    scoredCount: 4,
    releasedAt: '2026-11-14T18:00:00Z',
    judgeSignedOffAt: '2026-11-14T18:30:00Z',
    takesJudgeSignOff: true,
    statusCompleted: true,
    resultsCanonical: 'lines',
    ...extra,
  });
const TO_POST = [row({ phase: 'ready-to-release', releasedAt: null, judgeSignedOffAt: null })];
const TO_CHECK = [row({ phase: 'needs-checking', releasedAt: null, judgeSignedOffAt: null })];
const ALL_DONE = [row({})];

const show = (rows: ResultsClassRow[]) =>
  render(
    <ResultsFinishRow
      showId="show-1"
      trials={trials}
      rows={rows}
      entries={[]}
      entriesTrusted
      flaggedPulls={NO_FLAGS}
    />
  );
const nextStep = () => document.querySelector('[data-next-step]')?.getAttribute('data-next-step');

beforeEach(() => {
  mocks.online = true;
  mocks.club = { isTestClub: false, isPending: false, isOrdinaryClub: true };
  mocks.records = { isRefetchError: false, fetchStatus: 'idle' };
  mocks.unsynced.mockReset().mockResolvedValue(false);
  mocks.classSync.mockReset().mockResolvedValue('settled');
  mocks.preflight.mockReset().mockReturnValue({ blockedMessage: null });
  mocks.akcRead.mockReset().mockReturnValue({
    data: {},
    isSuccess: true,
    isRefetchError: false,
    fetchStatus: 'idle',
  });
});

describe('Post results', () => {
  it('is recommended once nothing of the class waits to be sent', async () => {
    show(TO_POST);
    await waitFor(() => expect(nextStep()).toBe('unreleased'));
    expect(mocks.unsynced).toHaveBeenCalledWith('c1');
  });

  it.each([
    ['its scores are still to be sent', () => mocks.unsynced.mockResolvedValue(true), TO_POST],
    ['the queue cannot be read', () => mocks.unsynced.mockRejectedValue(new Error('idb')), TO_POST],
    [
      'the class row is still sending',
      () => mocks.classSync.mockResolvedValue('waiting'),
      TO_CHECK,
    ],
  ])('is not recommended while %s', async (_name, hold, rows) => {
    hold();
    show(rows);
    await waitFor(() => expect(mocks.unsynced).toHaveBeenCalled());
    await screen.findByRole('link', { name: '1 class: results not shown to exhibitors yet' });
    expect(nextStep()).toBeUndefined();
  });
});

describe('Submit results', () => {
  const line = () => screen.getByRole('link', { name: 'Send results to AKC' });

  it('is recommended when the submission page would take the file', async () => {
    show(ALL_DONE);
    await waitFor(() => expect(nextStep()).toBe('akc-results-file'));
    expect(mocks.akcRead).toHaveBeenCalledWith('show-1');
  });

  it('is listed with a reason, not recommended, when the page would refuse it', () => {
    mocks.preflight.mockReturnValue({ blockedMessage: 'Assign an armband to every entry.' });
    show(ALL_DONE);
    expect(nextStep()).toBeUndefined();
    expect(within(line()).getByText(RESULTS_FILE_REFUSED_NOTE)).toBeInTheDocument();
  });

  it('is not recommended while the file has not been read', () => {
    mocks.akcRead.mockReturnValue({
      data: undefined,
      isSuccess: false,
      isRefetchError: false,
      fetchStatus: 'fetching',
    });
    show(ALL_DONE);
    expect(nextStep()).toBeUndefined();
    expect(screen.queryByText(RESULTS_FILE_REFUSED_NOTE)).toBeNull();
    expect(line()).toBeInTheDocument();
  });

  it('is not recommended for a practice club, which cannot send', () => {
    mocks.club = { isTestClub: true, isPending: false, isOrdinaryClub: false };
    show(ALL_DONE);
    expect(nextStep()).toBeUndefined();
    expect(within(line()).getByText(TEST_CLUB_NOT_SENT_MESSAGE)).toBeInTheDocument();
  });

  it.each([
    ['is still being read', true],
    ['could not be read', false],
  ])('is not recommended while the club %s', (_name, isPending) => {
    mocks.club = { isTestClub: false, isPending, isOrdinaryClub: false };
    show(ALL_DONE);
    expect(nextStep()).toBeUndefined();
  });

  it('does not read the file while something else comes first', () => {
    show(TO_POST);
    expect(mocks.akcRead).not.toHaveBeenCalledWith('show-1');
  });
});

describe('cached submission records', () => {
  it.each([
    ['offline', () => (mocks.online = false)],
    ['a failed re-read', () => (mocks.records = { isRefetchError: true, fetchStatus: 'idle' })],
    ['a paused read', () => (mocks.records = { isRefetchError: false, fetchStatus: 'paused' })],
  ])('are not shown as confirmed: %s', (_name, age) => {
    age();
    show(ALL_DONE);
    expect(
      screen.getByRole('link', { name: 'Results to AKC: submission records not checked' })
    ).toBeInTheDocument();
  });
});
