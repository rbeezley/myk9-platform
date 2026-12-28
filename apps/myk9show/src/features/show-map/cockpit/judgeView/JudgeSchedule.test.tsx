import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import type { JudgeDayCapacity } from '@/types/waitlist-types';

import { SecretaryCockpit } from '../SecretaryCockpit';
import type { SecretaryCockpitClass, SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';
import { dropJudgeListScroll, requestJudgeListScroll } from '../useScrollToClassSelection';

const capacity = vi.hoisted(() => ({ judgeDays: [] as JudgeDayCapacity[], isKnown: true }));
const upsert = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/queries/useJudgeDayCapacity', () => ({
  judgeDayCapacityKey: (showId: string) => ['judge-day-capacity', showId],
  useJudgeDayCapacity: () => ({ ...capacity, isPaused: false, error: null }),
}));
vi.mock('@/components/shows/waitListSettingsQuery', () => ({
  waitListSettingsQueryOptions: (showId: string) => ({
    queryKey: ['wait-list-settings', showId],
    queryFn: async () => ({ config: { defaultJudgeDayCapacity: 125 } }),
  }),
}));
vi.mock('@/services/database/judges', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/judges')>()),
  upsertClassJudgeAssignment: upsert,
}));
vi.mock('@/components/classes/useClassJudgeAssignment', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/classes/useClassJudgeAssignment')>()),
  useClassJudgeAssignment: () => ({
    availableJudges: [
      { id: 'robert', name: 'Robert Jones' },
      { id: 'susan', name: 'Susan Smith' },
    ],
    judgeListStatus: 'ready',
    judgeNamesFor: () => undefined,
    assignJudge: vi.fn(),
    assignJudgeAsync: vi.fn(),
  }),
}));

const classOf = (
  id: string,
  trialId: string,
  element: string,
  level: string,
  time: string,
  entryCount: number,
  judge?: [string, string]
): SecretaryCockpitClass => ({
  id,
  trialId,
  name: `${element} ${level}`,
  element,
  level,
  classOrder: 0,
  lifecycle: 'not-started',
  scheduledStart: time,
  entryCount,
  seatCount: entryCount,
  scoredCount: 0,
  judgeId: judge?.[0] ?? null,
  judgeName: judge?.[1] ?? null,
  actions: [],
  paperwork: [],
  entryRows: [],
  attention: [],
});

const robert: [string, string] = ['robert', 'Robert Jones'];
const susan: [string, string] = ['susan', 'Susan Smith'];

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2027-02-01T14:00:00.000Z'),
  printTrackingInUse: false,
  checklistInUse: false,
  trials: [
    { id: 't1', date: '2027-03-06', number: '1', name: 'Trial 1', order: 0 },
    { id: 't2', date: '2027-03-06', number: '2', name: 'Trial 2', order: 1 },
  ],
  classes: [
    classOf('sn', 't1', 'Interior', 'Novice', '08:00', 28, susan),
    classOf('sa', 't1', 'Interior', 'Advanced', '08:00', 24, susan),
    classOf('rj', 't2', 'Container', 'Novice', '13:00', 121, robert),
    classOf('u1', 't1', 'Buried', 'Excellent', '09:00', 22),
    classOf('u2', 't2', 'Buried', 'Excellent', '13:30', 20),
  ],
};

const day = (
  judgeId: string,
  confirmedCount: number,
  classIds: string[],
  waitlistCount = 0
): JudgeDayCapacity => ({
  judgeId,
  judgeName: judgeId,
  showDate: '2027-03-06',
  capacity: 125,
  confirmedCount,
  waitlistCount,
  mailInReserved: 0,
  availableSpots: Math.max(0, 125 - confirmedCount),
  classIds,
  classNames: [],
});

const renderView = (search = '?group=judge', shown = snapshot) =>
  render(<SecretaryCockpit snapshot={shown} canManageShow onCommand={vi.fn()} />, {
    initialRoute: `/shows/show-1${search}`,
  });

const card = (name: string) =>
  screen
    .getByRole('button', { name: new RegExp(`(Expand|Collapse) ${name}`) })
    .closest('[data-testid="judge-group"]') as HTMLElement;

describe('Show Desk grouped by judge (MYK9-3662)', () => {
  beforeEach(() => {
    upsert.mockReset();
    upsert.mockResolvedValue(undefined);
    capacity.isKnown = true;
    capacity.judgeDays = [day('robert', 125, ['rj'], 5), day('susan', 52, ['sn', 'sa'])];
  });

  it('switches from Trial, the default, and lists Unassigned first', () => {
    renderView('');
    expect(screen.queryAllByTestId('judge-group')).toHaveLength(0);
    expect(screen.getByRole('radio', { name: 'Trial' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Judge' }));

    const names = screen
      .getAllByTestId('judge-group')
      .map(group => group.querySelector('.font-semibold')?.textContent);
    expect(names).toEqual(['Unassigned', 'Robert Jones', 'Susan Smith']);
    expect(card('Unassigned')).toHaveTextContent('2 classes · 42 entries');
  });

  it("shows each day's figure, Full, waiting and a shared start on the header", () => {
    renderView();

    expect(card('Robert Jones')).toHaveTextContent('1 class · 1 trial');
    expect(card('Robert Jones')).toHaveTextContent('Sat 125 of 125 entries · Full');
    expect(within(card('Robert Jones')).getByRole('link', { name: /5 waiting/ })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=waitlist&judgeDay=robert%7C2027-03-06'
    );
    expect(card('Susan Smith')).toHaveTextContent('52 of 125 entries');
    expect(card('Susan Smith')).toHaveTextContent('2 classes start at 8:00 AM');
  });

  it('shows the count with no limit when the figures cannot be read', () => {
    capacity.isKnown = false;
    renderView();

    expect(card('Robert Jones')).toHaveTextContent('Sat 121 entries');
    expect(card('Robert Jones')).not.toHaveTextContent('of 125');
  });

  it('marks the clashing times and names the trial where the judge was', () => {
    // Her card is open already: the schedule's default focused class is one of hers.
    renderView();

    expect(
      within(card('Susan Smith')).getAllByLabelText('Same start time as another class')
    ).toHaveLength(2);
    expect(within(card('Susan Smith')).getAllByTestId('class-trial')[0]).toHaveTextContent(
      'Trial 1'
    );
    expect(within(card('Susan Smith')).queryByTestId('class-judge')).not.toBeInTheDocument();
  });

  it('assigns classes from two trials at once, showing what each judge would hold', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Assign judges' }));

    expect(screen.getByRole('toolbar', { name: 'Bulk actions' })).toHaveTextContent(
      '2 classes selected'
    );
    fireEvent.click(screen.getByRole('button', { name: /^Assign judge($| \()/ }));
    const susanItem = await screen.findByRole('menuitem', { name: /Susan Smith/ });
    expect(screen.getByRole('menuitem', { name: /Robert Jones/ })).toHaveTextContent(
      '167 of 125 entries · 42 over'
    );
    expect(susanItem).toHaveTextContent('94 of 125 entries');
    fireEvent.click(susanItem);

    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(upsert).toHaveBeenCalledWith('show-1', 'u1', 'susan', undefined);
    expect(upsert).toHaveBeenCalledWith('show-1', 'u2', 'susan', undefined);
  });

  it("moves a judge's classes, leaving that judge out and keeping unticked ones", async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Susan Smith' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move classes to another judge' }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Interior Advanced' }));
    fireEvent.click(screen.getByRole('button', { name: /^Move to judge/ }));
    expect(screen.queryByRole('menuitem', { name: /Susan Smith/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Robert Jones/ }));

    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    expect(upsert).toHaveBeenCalledWith('show-1', 'sn', 'robert', undefined);
  });

  it('opens on Unassigned from the Edit show link', () => {
    renderView('?select=classes&group=judge');

    expect(screen.getAllByRole('checkbox', { name: 'Select Buried Excellent' })).toHaveLength(2);
  });

  // MYK9-3698: the button used to leave the page at its top, with the judge list off screen.
  it('brings the schedule into view only when the Edit show button asked for it', () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderView('?select=classes&group=judge').unmount();
      expect(scrollIntoView).not.toHaveBeenCalledWith({ block: 'start' });

      requestJudgeListScroll();
      renderView('?select=classes&group=judge');
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    } finally {
      dropJudgeListScroll();
      Element.prototype.scrollIntoView = original;
    }
  });

  it('offers no assigning or menus to a viewer who cannot manage the show', () => {
    render(<SecretaryCockpit snapshot={snapshot} canManageShow={false} onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1?group=judge',
    });

    expect(screen.queryByRole('button', { name: 'Assign judges' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
  });

  // Codex round 1 on PR 6057.
  it('counts entries still waiting for approval against the limit', () => {
    capacity.isKnown = false;
    renderView('?group=judge', {
      ...snapshot,
      classes: snapshot.classes.map(cls =>
        cls.id === 'rj' ? { ...cls, entryCount: 100, seatCount: 130 } : cls
      ),
    });

    expect(card('Robert Jones')).toHaveTextContent('Sat 130 entries');
  });

  it('flags one element and level booked at the same time in two trials', () => {
    renderView('?group=judge', {
      ...snapshot,
      classes: [
        classOf('a', 't1', 'Interior', 'Novice', '08:00', 5, susan),
        classOf('b', 't2', 'Interior', 'Novice', '08:00', 5, susan),
      ],
    });

    expect(card('Susan Smith')).toHaveTextContent('2 classes start at 8:00 AM');
  });

  it('says there are no classes when the trials have none', () => {
    renderView('?group=judge', { ...snapshot, classes: [] });

    expect(screen.getByRole('link', { name: 'Add classes' })).toBeInTheDocument();
  });

  it('drops ticks made in the trial view when the grouping changes', () => {
    renderView('?select=classes');
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select Buried Excellent' })[0]!);
    expect(screen.getByRole('toolbar', { name: 'Bulk actions' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Judge' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Trial' }));

    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument();
  });

  it('asks for ticks only while classes are being selected', () => {
    renderView();
    expect(screen.queryByText(/Tick the classes/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Susan Smith' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move classes to another judge' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Interior Advanced' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Interior Novice' }));
    expect(screen.getByText(/Tick the classes to move/)).toBeInTheDocument();
  });
});
