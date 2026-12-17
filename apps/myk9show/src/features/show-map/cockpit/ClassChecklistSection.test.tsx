import { describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';

import { TrialSecretaryAccessProvider } from '@/features/actions/TrialSecretaryAccessContext';
import { EMPTY_STATE, writeLocalPlacements } from '@/features/placements/localPlacementStore';
import { ClassChecklistSection } from './ClassChecklistSection';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const mocks = vi.hoisted(() => ({ entries: [] as Record<string, unknown>[] }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getByClassOrThrow: async () => mocks.entries,
    subscribe: () => () => undefined,
  },
}));

vi.mock('@/features/placements/placementOwner', () => ({
  currentAuthUserId: async () => 'auth-me',
}));

// A finished class's scores and post bar (MYK9-2693) are covered in FocusedClassResults.test.tsx.
vi.mock('./FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));

describe('ClassChecklistSection after-scoring items (MYK9-1032)', () => {
  const completeClass = fromPartial<SecretaryCockpitClass>({
    id: 'c1',
    trialId: 't1',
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
  const paperwork = [
    printable('check-in-sheet', 'Check-in sheet'),
    printable('scoresheet', 'Score sheets'),
    printable('results-sheet', 'Results'),
    printable('result-labels', 'Result labels'),
  ];

  const renderSection = (sourceClass: SecretaryCockpitClass) => {
    const view = render(
      <ClassChecklistSection
        showId="show-1"
        sourceClass={sourceClass}
        paperwork={paperwork}
        timeZone="America/New_York"
        onCommand={vi.fn()}
        printTrackingInUse
        canManageShow
        trialDate="2026-07-20"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show steps' }));
    return view;
  };

  it('finishes a complete class here: its scores and post bar, and no handoff to Results (MYK9-2693)', () => {
    renderSection(completeClass);
    expect(screen.getByTestId('focused-class-results')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue on Results' })).toBeNull();
    expect(
      screen
        .queryAllByRole('link')
        .filter(link => (link.getAttribute('href') ?? '').includes('/results'))
    ).toHaveLength(0);
  });

  const snapshotFor = (extra: object = {}) =>
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'auth-me',
      snapshots: { c1: { classId: 'c1', className: 'Containers Novice', entries: {}, ...extra } },
    });
  const dogs = (secondScored: boolean) => [
    { id: 'e1', entryStatus: 'confirmed', isScored: true, resultStatus: 'qualified' },
    {
      id: 'e2',
      entryStatus: 'confirmed',
      isScored: secondScored,
      resultStatus: secondScored ? 'qualified' : 'pending',
    },
  ];
  const inProgress = { ...completeClass, lifecycle: 'in-progress' as const, wrapUpStatus: null };

  it('shows the results of a class this laptop placed offline before the server marks it complete (MYK9-3162)', async () => {
    localStorage.clear();
    mocks.entries = dogs(true);
    snapshotFor();
    renderSection(inProgress);
    expect(await screen.findByTestId('focused-class-results')).toBeInTheDocument();
    localStorage.clear();
  });

  it('shows nothing extra when this laptop placed nothing: the server status decides', async () => {
    localStorage.clear();
    mocks.entries = dogs(true);
    renderSection(inProgress);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByTestId('focused-class-results')).toBeNull();
    localStorage.clear();
  });

  it('hides the results once a score is undone, even while the cached status still says complete (MYK9-3162)', async () => {
    localStorage.clear();
    mocks.entries = dogs(false);
    snapshotFor();
    renderSection(completeClass);
    await waitFor(() => expect(screen.queryByTestId('focused-class-results')).toBeNull());
    localStorage.clear();
  });

  it('shows the reconnect notice even when the server reopened the class (MYK9-3130)', async () => {
    localStorage.clear();
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'auth-me',
      notices: [
        {
          id: 'n1',
          classId: 'c1',
          className: 'Containers Novice',
          lines: ['Armband 12, Rex: 3rd here, not placed on myK9Show'],
        },
      ],
    });
    renderSection({ ...completeClass, lifecycle: 'in-progress', wrapUpStatus: null });
    expect(await screen.findByText('Placements changed after reconnecting')).toBeInTheDocument();
    expect(
      screen.getByText('Armband 12, Rex: 3rd here, not placed on myK9Show')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() =>
      expect(screen.queryByText('Placements changed after reconnecting')).toBeNull()
    );
    localStorage.clear();
  });

  it('keeps the reconnect notice from someone who cannot manage the show (MYK9-3130)', async () => {
    localStorage.clear();
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'auth-me',
      notices: [{ id: 'n1', classId: 'c1', className: 'Containers Novice', lines: ['Rex: 3rd'] }],
    });
    render(
      <ClassChecklistSection
        showId="show-1"
        sourceClass={{ ...completeClass, lifecycle: 'in-progress', wrapUpStatus: null }}
        paperwork={paperwork}
        timeZone="America/New_York"
        onCommand={vi.fn()}
        printTrackingInUse
        canManageShow={false}
        trialDate="2026-07-20"
      />
    );
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText('Placements changed after reconnecting')).toBeNull();
    localStorage.clear();
  });

  it('has no link into Results for a class that is not complete', () => {
    renderSection({ ...completeClass, lifecycle: 'in-progress', wrapUpStatus: null });
    expect(screen.queryByTestId('focused-class-results')).toBeNull();
    expect(
      screen
        .queryAllByRole('link')
        .filter(link => (link.getAttribute('href') ?? '').includes('/results'))
    ).toHaveLength(0);
  });

  it('opens print from the two results cards, reaches the documents through the Print paperwork card, and ticks every class sheet (MYK9-2693)', async () => {
    const { user } = renderSection(completeClass);
    expect(screen.getAllByRole('button', { name: /Open print preview$/ })).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: /^Print paperwork.*Show print records$/ })
    ).toBeInTheDocument();
    await user.click(screen.getByText('Print records'));
    const ticks = screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'));
    // The result sheets keep Print and their records, but cannot join a one-job batch (MYK9-2693).
    expect(ticks).toEqual(['Select Check-in sheet to print', 'Select Score sheets to print']);
    const hrefs = screen.queryAllByRole('link').map(link => link.getAttribute('href'));
    expect(hrefs).not.toContain('/print/check-in-sheet');
    expect(screen.queryByText(/Other paperwork/)).toBeNull();
  });

  it('opens paper scoring from the Scoring complete step for someone who can operate the show', () => {
    renderSection({ ...completeClass, lifecycle: 'in-progress', wrapUpStatus: null });
    expect(screen.getByRole('link', { name: /Open paper scoring$/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/scoring\//)
    );
  });

  it('keeps a manager who is not the trial secretary off paper scoring: no link, and the step says why (MYK9-1802)', () => {
    const { container } = render(
      <TrialSecretaryAccessProvider reason="Trial secretary access only">
        <ClassChecklistSection
          showId="show-1"
          sourceClass={{ ...completeClass, lifecycle: 'in-progress', wrapUpStatus: null }}
          paperwork={paperwork}
          timeZone="America/New_York"
          onCommand={vi.fn()}
          printTrackingInUse
          canManageShow
          trialDate="2026-07-20"
        />
      </TrialSecretaryAccessProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show steps' }));
    expect(container.querySelector('a[href^="/scoring/"]')).toBeNull();
    const step = screen.getByRole('group', {
      name: /^Scoring complete.*Trial secretary access only$/,
    });
    expect(step).toHaveTextContent('Trial secretary access only');
  });
});

describe('ClassChecklistSection batch print', () => {
  it('ticks several sheets and opens one print panel for them together', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    const completeClass = fromPartial<SecretaryCockpitClass>({
      id: 'c1',
      trialId: 't1',
      name: 'Novice Container',
      lifecycle: 'complete',
      entryCount: 2,
      scoredCount: 0,
      registryId: 'AKC',
    });
    const sheet = (reportId: string, label: string) => ({
      reportId,
      label,
      state: 'unconfirmed' as const,
      printHref: `/print/${reportId}`,
    });
    render(
      <ClassChecklistSection
        showId="show-1"
        sourceClass={completeClass}
        paperwork={[sheet('check-in-sheet', 'Check-in sheet'), sheet('scoresheet', 'Score sheets')]}
        timeZone="America/New_York"
        onCommand={vi.fn()}
        printTrackingInUse
        canManageShow
        trialDate="2026-07-20"
      />
    );
    expect(screen.queryByRole('button', { name: /Print selected/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('Print records'));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (const box of boxes.slice(0, 2)) await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Print selected (2)' }));
    expect(await screen.findByText('Print selected sheets')).toBeInTheDocument();
    expect(screen.getByText('Novice Container')).toBeInTheDocument();
  });

  it('drops the selection when the focused class changes, so it never prints another class', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    const classOf = (id: string, name: string) =>
      fromPartial<SecretaryCockpitClass>({
        id,
        trialId: 't1',
        name,
        lifecycle: 'complete',
        entryCount: 2,
        scoredCount: 0,
        registryId: 'AKC',
      });
    const paperwork = [
      {
        reportId: 'check-in-sheet',
        label: 'Check-in sheet',
        state: 'unconfirmed' as const,
        printHref: '/print/check-in-sheet',
      },
    ];
    const section = (sourceClass: SecretaryCockpitClass) => (
      <ClassChecklistSection
        showId="show-1"
        sourceClass={sourceClass}
        paperwork={paperwork}
        timeZone="America/New_York"
        onCommand={vi.fn()}
        printTrackingInUse
        canManageShow
        trialDate="2026-07-20"
      />
    );
    // Desktop keeps this section mounted while the focused class changes.
    const { rerender } = render(section(classOf('c1', 'Novice Container')));
    await userEvent.click(screen.getByText('Print records'));
    await userEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(screen.getByRole('button', { name: 'Print selected (1)' })).toBeInTheDocument();

    rerender(section(classOf('c2', 'Advanced Interior')));
    expect(screen.queryByRole('button', { name: /Print selected/ })).not.toBeInTheDocument();
    // The disclosure is still open on the next class; none of its ticks carried over.
    for (const box of screen.queryAllByRole('checkbox')) expect(box).not.toBeChecked();

    // Going back does not resurrect the old ticks either: they belonged to that visit.
    rerender(section(classOf('c1', 'Novice Container')));
    expect(screen.queryByRole('button', { name: /Print selected/ })).not.toBeInTheDocument();
  });
});

describe('ClassChecklistSection batch print without checklist items', () => {
  it.each([false, true])(
    'offers Print selected for a class that has only Other paperwork (compact %s)',
    async compact => {
      const { default: userEvent } = await import('@testing-library/user-event');
      render(
        <ClassChecklistSection
          showId="show-1"
          sourceClass={fromPartial<SecretaryCockpitClass>({
            id: 'c1',
            trialId: 't1',
            name: 'Novice Container',
            lifecycle: 'cancelled',
            registryId: 'AKC',
          })}
          paperwork={[
            {
              reportId: 'armband-labels',
              label: 'Armband labels',
              state: 'unconfirmed',
              printHref: '/print/armband-labels',
            },
          ]}
          timeZone="America/New_York"
          onCommand={vi.fn()}
          printTrackingInUse
          canManageShow
          trialDate="2026-07-20"
          compact={compact}
        />
      );
      // No steps means no Show steps button, so even the one-line form shows the paperwork
      // (MYK9-2968).
      expect(screen.queryByRole('region', { name: 'Class checklist' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByText('Other paperwork (1)'));
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select Armband labels to print' })
      );
      expect(screen.getByRole('button', { name: 'Print selected (1)' })).toBeInTheDocument();
    }
  );
});
