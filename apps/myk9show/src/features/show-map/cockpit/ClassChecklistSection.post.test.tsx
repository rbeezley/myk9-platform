/**
 * MYK9-2693: the finished class's post button wired through the real `FocusedClassResults`,
 * `useFocusedClassResults` and `ClassChecklistSection` print panel. Only the class read and the
 * Results tab's release control are faked (both pinned by their own tests), so this checks that a
 * post that went through opens the class's print panel on the results sheet, and that one that
 * did not opens nothing, with the control bound to this class.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen } from '@/test/utils/testUtils';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { ClassChecklistSection } from './ClassChecklistSection';
import { normalizeCockpitUrlState } from './cockpitRoutes';
import { FocusedClassResultsDataProvider } from './FocusedClassResultsData';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const state = vi.hoisted(() => ({ outcome: { kind: 'released', announce: true } as unknown }));
const handleRelease = vi.hoisted(() => vi.fn());
const boundClass = vi.hoisted(() => ({ id: undefined as string | null | undefined }));

const row = fromPartial<ResultsClassRow>({
  id: 'c1',
  trialId: 't1',
  phase: 'ready-to-release',
  releasedAt: null,
  verifiedAt: null,
  statusCompleted: true,
  resultsCanonical: 'canon',
  scoredCount: 2,
  expectedCount: 2,
  entries: [],
  tieEntries: [],
});
const otherRow = fromPartial<ResultsClassRow>({ ...row, id: 'c2' });

vi.mock('@/features/results-tab/useResultsTabData', () => ({
  useResultsRowsFromPaperwork: () => ({
    readState: 'ready',
    refreshFailed: false,
    rows: [otherRow, row],
    retry: vi.fn(),
    isNationals: false,
    rankingKeyState: 'ready',
    trials: [],
  }),
}));
vi.mock('@/features/results-tab/useClassResultsControl', () => ({
  useClassResultsControl: (_showId: string, classId: string | null) => {
    boundClass.id = classId;
    return {
      isOnline: true,
      releasing: false,
      verifying: false,
      hiding: false,
      releaseBlockedReason: null,
      verifyBlockedReason: null,
      classRowSending: false,
      coinFlipOpen: false,
      setCoinFlipOpen: vi.fn(),
      handleRelease,
      handleHide: vi.fn(),
      undoVerify: vi.fn(),
    };
  },
}));
const fixHref = vi.hoisted(() => ({ returnTo: undefined as string | undefined }));
vi.mock('@/features/results-tab/ClassResultsTable', () => ({
  ClassResultsTable: ({ row: shown, returnTo }: { row: ResultsClassRow; returnTo?: string }) => {
    fixHref.returnTo = returnTo;
    return <table data-testid="class-results-table" data-class={shown.id} />;
  },
}));
vi.mock('@/features/results-tab/CoinFlipPanel', () => ({ CoinFlipPanel: () => null }));

const completeClass = fromPartial<SecretaryCockpitClass>({
  id: 'c1',
  trialId: 't1',
  name: 'Container Novice',
  lifecycle: 'complete',
  entryCount: 2,
  scoredCount: 2,
  wrapUpStatus: SHOW_MAP_WRAP_UP_STATUS.NEEDS_JUDGE_SIGNATURE,
  registryId: 'AKC',
});
const printable = (reportId: string, label: string) => ({
  reportId,
  label,
  state: 'unconfirmed' as const,
  printHref: `/print/${reportId}`,
  confirmation: {
    scope: { kind: 'show' as const, showId: 'show-1' },
    coverage: {},
    fingerprint: 'f',
  },
});

beforeEach(() => {
  state.outcome = { kind: 'released', announce: true };
  handleRelease.mockReset();
  handleRelease.mockImplementation(async () => state.outcome);
  boundClass.id = undefined;
});

function renderSection(
  initialRoute = '/shows/show-1',
  classOverrides: Partial<SecretaryCockpitClass> = {}
) {
  return render(
    <FocusedClassResultsDataProvider showId="show-1" paperwork={fromPartial({})}>
      <ClassChecklistSection
        showId="show-1"
        sourceClass={{ ...completeClass, ...classOverrides }}
        paperwork={[
          printable('check-in-sheet', 'Check-in sheet'),
          printable('results-sheet', 'Preliminary results'),
          printable('result-labels', 'Result labels'),
        ]}
        timeZone="America/New_York"
        onCommand={vi.fn()}
        printTrackingInUse
        canManageShow
        trialDate="2026-07-20"
        classLabel="Container Novice A"
      />
    </FocusedClassResultsDataProvider>,
    { initialRoute }
  );
}

describe('ClassChecklistSection post and print (MYK9-2693)', () => {
  it('binds the scores and the post to the focused class, never another row', async () => {
    const { user } = renderSection();
    expect(screen.getByTestId('class-results-table')).toHaveAttribute('data-class', 'c1');
    expect(boundClass.id).toBe('c1');
    await user.click(screen.getByRole('button', { name: 'Post and print results' }));
    expect(handleRelease).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
  });

  it('names the bar by the full class label, section included, not the bare stored name', () => {
    renderSection();
    expect(
      screen.getByRole('region', { name: 'Post Container Novice A results' })
    ).toBeInTheDocument();
  });

  it('opens the print panel on the results sheet once the post goes through', async () => {
    const { user } = renderSection();
    await user.click(screen.getByRole('button', { name: 'Post and print results' }));
    expect(await screen.findByText('Print Preliminary results')).toBeInTheDocument();
    expect(screen.queryByText('Print Result labels')).toBeNull();
  });

  it('titles the print dialog Results once the class is posted and initialled (MYK9-2763)', async () => {
    const { user } = renderSection('/shows/show-1', {
      resultsReleasedAt: '2026-12-04T10:00:00Z',
      judgeSignedOffAt: '2026-12-04T11:00:00Z',
    });
    await user.click(screen.getByRole('button', { name: 'Post and print results' }));
    expect(await screen.findByText('Print Results')).toBeInTheDocument();
    expect(screen.queryByText('Print Preliminary results')).toBeNull();
  });

  it('brings Fix back to the desk as it was, filters kept and this class open', () => {
    renderSection('/shows/show-1?day=2026-07-20&filter=complete&judge=j1&focus=c1');
    const back = new URL(fixHref.returnTo ?? '', 'https://myk9show.test');
    expect(back.pathname).toBe('/shows/show-1');
    // Read back the way Show Desk reads its own address.
    expect(normalizeCockpitUrlState(back.searchParams)).toMatchObject({
      selectedDays: ['2026-07-20'],
      statuses: ['complete'],
      judges: ['j1'],
      focusedClassId: 'c1',
      anchor: 'c1',
    });
  });

  it('opens no print panel when the post is held back', async () => {
    state.outcome = { kind: 'skipped', reason: 'Scores are still sending' };
    const { user } = renderSection();
    await user.click(screen.getByRole('button', { name: 'Post and print results' }));
    expect(handleRelease).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Print Preliminary results')).toBeNull();
  });
});
