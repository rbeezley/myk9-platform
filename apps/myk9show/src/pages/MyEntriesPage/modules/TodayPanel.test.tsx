import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';
import { usePreFavoriteAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import {
  travelNote,
  type TodayDog,
  type TodayPanelModel,
  type TodayRun,
  type TodayShow,
} from './myShowsToday';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { TodayPanel } from './TodayPanel';
import { useMyShowJudges } from './useMyShowJudges';
import { useIsOnline } from '@/hooks/useNetworkStatus';

vi.mock('@/features/show-today/accountTodayEntries');
vi.mock('@/hooks/useNetworkStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useNetworkStatus')>()),
  useIsOnline: vi.fn(() => true),
}));
vi.mock('./useMyShowJudges', async importOriginal => ({
  ...(await importOriginal<typeof import('./useMyShowJudges')>()),
  useMyShowJudges: vi.fn(),
}));

const preFavoriteShow = vi.fn<() => Promise<boolean>>();
const onCheckIn = vi.fn<(dog: MyShowDog, classes: MyShowClass[]) => Promise<boolean>>();

function classRow(id: string, name: string): MyShowClass {
  return { id, name } as MyShowClass;
}

function todayDog(
  name: string,
  targets: MyShowClass[],
  confirmation: string | null = null
): TodayDog {
  const count = targets.length;
  return {
    key: `dog-${name}`,
    dogName: name,
    dog: { id: `dog-${name}`, dogName: name, classes: targets } as MyShowDog,
    targets,
    label: `Check in ${name} for ${count} ${count === 1 ? 'class' : 'classes'} today`,
    confirmation,
  };
}

const heartland: TodayShow = {
  showId: 'show-1',
  showName: 'Heartland Classic',
  place: 'Topeka, KS',
  finishedDogNames: [],
  dogs: [],
};
const redbud: TodayShow = {
  showId: 'show-2',
  showName: 'Redbud Ridge',
  place: 'Lawrence, KS',
  finishedDogNames: [],
  dogs: [],
};

function run(overrides: Partial<TodayRun>): TodayRun {
  return {
    key: 'e1',
    showId: 'show-1',
    showName: 'Heartland Classic',
    dogName: 'Willow',
    armband: undefined,
    className: 'Container Novice A',
    classId: 'class-1',
    startTime: '9:00 AM',
    ring: undefined,
    runOrder: undefined,
    dogKey: 'dog-Willow',
    cls: classRow('e1', 'Container Novice A'),
    rowKind: 'opens-later',
    ...overrides,
  };
}

function model(overrides: Partial<TodayPanelModel>): TodayPanelModel {
  return {
    shows: [heartland],
    next: null,
    later: [],
    untimed: [],
    dayLabel: 'Sat, Oct 24',
    dayCheckInKeys: new Set(),
    ...overrides,
  };
}

function AtShowStub() {
  const { pathname, search } = useLocation();
  return <div data-testid="at-show-url">{pathname + search}</div>;
}

function renderPanel(value: TodayPanelModel, isConfirmed = true) {
  return render(
    <Routes>
      <Route
        path="/"
        element={<TodayPanel model={value} onCheckIn={onCheckIn} isConfirmed={isConfirmed} />}
      />
      <Route path="/at-show/:showId" element={<AtShowStub />} />
    </Routes>,
    { initialRoute: '/' }
  );
}

describe('TodayPanel (MYK9-3294)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    preFavoriteShow.mockResolvedValue(true);
    onCheckIn.mockResolvedValue(true);
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    vi.mocked(useMyShowJudges).mockReturnValue({ 'class-1': 'Pat Donovan' });
  });

  it('renders nothing when no show is today', () => {
    const { container } = renderPanel(model({ shows: [] }));
    expect(container).toBeEmptyDOMElement();
  });

  it('leads with the next run and its posted facts', () => {
    renderPanel(
      model({
        next: run({ armband: '214', ring: '2', runOrder: 7 }),
        later: [
          run({
            key: 'e2',
            classId: 'class-2',
            className: 'Interior Novice A',
            startTime: '1:00 PM',
          }),
        ],
      })
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Today' })).toBeInTheDocument();
    expect(screen.getByText('Sat, Oct 24 · Heartland Classic')).toBeInTheDocument();
    const next = screen.getByRole('group', { name: 'Next up' });
    expect(within(next).getByText('Willow · Container Novice A')).toBeInTheDocument();
    expect(within(next).getByText('Class starts 9:00 AM')).toBeInTheDocument();
    for (const fact of ['Ring 2', 'Armband 214', 'Running order 7', 'Judge Pat Donovan']) {
      expect(within(next).getByText(fact)).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Later today' })).toBeInTheDocument();
    expect(screen.getByText('Interior Novice A', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('1:00 PM')).toBeInTheDocument();
  });

  it('shows a named ring on a later run, as posted', () => {
    vi.mocked(useMyShowJudges).mockReturnValue({});
    renderPanel(
      model({
        next: run({}),
        later: [
          run({ key: 'e2', dogName: 'Ranger', startTime: '1:00 PM', ring: 'Gym', armband: '215' }),
        ],
      })
    );
    expect(screen.getByText('Gym · Armband 215')).toBeInTheDocument();
  });

  it('leaves out every fact that is not posted', () => {
    vi.mocked(useMyShowJudges).mockReturnValue({});
    renderPanel(model({ next: run({}) }));
    const next = screen.getByRole('group', { name: 'Next up' });
    expect(within(next).queryByText(/Ring|Armband|Running order|Judge/)).not.toBeInTheDocument();
  });

  it('puts classes with no posted time in their own group, with no guessed time', () => {
    renderPanel(model({ untimed: [run({ startTime: undefined })] }));
    expect(screen.queryByRole('group', { name: 'Next up' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Time not posted yet' })).toBeInTheDocument();
    expect(screen.getByText('No time yet')).toBeInTheDocument();
  });

  it('says which dogs have finished for the day', () => {
    renderPanel(model({ shows: [{ ...heartland, finishedDogNames: ['Bear', 'Juni'] }] }));
    expect(screen.getByText("Bear and Juni have finished today's classes.")).toBeInTheDocument();
  });

  it('opens Ringside for the show after favoriting its dogs', async () => {
    renderPanel(model({ next: run({}) }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Ringside' }));
    await waitFor(() =>
      expect(screen.getByTestId('at-show-url')).toHaveTextContent('/at-show/show-1?view=mine')
    );
    expect(preFavoriteShow).toHaveBeenCalledWith('show-1');
  });

  it('names both shows on a two-show day, with one Ringside button each', () => {
    renderPanel(
      model({
        shows: [redbud, heartland],
        next: run({ showId: 'show-2', showName: 'Redbud Ridge', dogName: 'Juni' }),
        later: [run({ key: 'e2', startTime: '1:00 PM' })],
      })
    );
    expect(screen.getByText('Sat, Oct 24')).toBeInTheDocument();
    expect(screen.getByText(travelNote([redbud, heartland]))).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Next up' })).getByText('Redbud Ridge')
    ).toBeInTheDocument();
    expect(screen.getByText(/Judge Pat Donovan · Heartland Classic/)).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /Open Ringside for/ }).map(b => b.textContent)
    ).toEqual(['Open Ringside for Redbud Ridge', 'Open Ringside for Heartland Classic']);
  });

  it('never states a travel time it cannot know', () => {
    expect(travelNote([redbud, heartland])).toBe(
      "Two shows today: Redbud Ridge in Lawrence, KS and Heartland Classic in Topeka, KS. Check each show's class times before you travel between them."
    );
  });

  describe('check-in (part 2)', () => {
    const container = classRow('c1', 'Container Novice A');
    const interior = classRow('c2', 'Interior Novice A');

    it("offers the next dog's day check-in and writes exactly its open classes", async () => {
      const willow = todayDog('Willow', [container, interior]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
          later: [
            run({
              key: 'e2',
              className: 'Interior Novice A',
              startTime: '1:00 PM',
              rowKind: 'check-in-available',
              cls: interior,
            }),
          ],
        })
      );
      fireEvent.click(screen.getByRole('button', { name: 'Check in Willow for 2 classes today' }));
      await waitFor(() =>
        expect(onCheckIn).toHaveBeenCalledWith(willow.dog, [container, interior])
      );
    });

    it('checks in one class from its own row', async () => {
      const willow = todayDog('Willow', [container, interior]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
          later: [
            run({
              key: 'e2',
              className: 'Interior Novice A',
              startTime: '1:00 PM',
              rowKind: 'check-in-available',
              cls: interior,
            }),
          ],
        })
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Check in Willow for Interior Novice A' })
      );
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledWith(willow.dog, [interior]));
    });

    it('says how far a half-finished check-in got and offers to try again', async () => {
      onCheckIn.mockResolvedValue(false);
      const willow = todayDog('Willow', [interior], 'Checked in for 1 of 2 today');
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'checked-in' }),
        })
      );
      fireEvent.click(screen.getByRole('button', { name: 'Check in Willow for 1 class today' }));
      expect(
        await screen.findByText(
          'Willow: Checked in for 1 of 2 today. Interior Novice A did not go through.'
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Try again for Willow: Interior Novice A' })
      ).toBeInTheDocument();
    });

    it('shows a class that is already checked in as a state, with no button', () => {
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [todayDog('Willow', [])] }],
          next: run({ rowKind: 'checked-in' }),
        })
      );
      const next = screen.getByRole('group', { name: 'Next up' });
      expect(within(next).getByText('Checked in')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Check in/ })).not.toBeInTheDocument();
    });

    it('checks in every dog at the show, one dog after another', async () => {
      const willow = todayDog('Willow', [container]);
      const ranger = todayDog('Ranger', [interior]);
      const order: string[] = [];
      onCheckIn.mockImplementation(async dog => {
        order.push(dog.dogName);
        return true;
      });
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow, ranger] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
        })
      );
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Check in all dogs at Heartland Classic (Willow and Ranger)',
        })
      );
      await waitFor(() => expect(order).toEqual(['Willow', 'Ranger']));
    });

    it('checks in just the next run from Next up', async () => {
      const willow = todayDog('Willow', [container, interior]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
        })
      );
      const next = screen.getByRole('group', { name: 'Next up' });
      fireEvent.click(
        within(next).getByRole('button', {
          name: 'Check in for this class: Willow, Container Novice A',
        })
      );
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledWith(willow.dog, [container]));
      expect(onCheckIn).toHaveBeenCalledTimes(1);
    });

    it('offers one button, not two, when the day check-in is just the next class', async () => {
      const willow = todayDog('Willow', [container]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
        })
      );
      const next = screen.getByRole('group', { name: 'Next up' });
      expect(within(next).queryByRole('button')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^Check in/ })).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Check in Willow for 1 class today' }));
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledWith(willow.dog, [container]));
    });

    it('retries only the class that failed, never other open classes', async () => {
      onCheckIn.mockResolvedValueOnce(false);
      const willow = todayDog('Willow', [container, interior]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
          later: [
            run({
              key: 'e2',
              className: 'Interior Novice A',
              startTime: '1:00 PM',
              rowKind: 'check-in-available',
              cls: interior,
            }),
          ],
        })
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Check in Willow for Interior Novice A' })
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Try again for Willow: Interior Novice A' })
      );
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledTimes(2));
      expect(onCheckIn).toHaveBeenLastCalledWith(willow.dog, [interior]);
    });

    it('gives every dog and every show its own check-in and failure line', async () => {
      onCheckIn.mockImplementation(async dog => dog.dogName !== 'Ranger');
      const willow = todayDog('Willow', [container]);
      const ranger = todayDog('Ranger', [interior]);
      const scout = todayDog('Scout', [classRow('c3', 'Buried Novice A')]);
      renderPanel(
        model({
          shows: [
            { ...heartland, dogs: [willow, ranger] },
            { ...redbud, dogs: [scout] },
          ],
          next: run({ rowKind: 'check-in-available', cls: container }),
        })
      );
      expect(
        screen.getByRole('button', { name: 'Check in Scout for 1 class today' })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Check in Ranger for 1 class today' }));
      expect(
        await screen.findByText(
          'Ranger: no classes checked in yet. Interior Novice A did not go through.'
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Try again for Ranger: Interior Novice A' })
      ).toBeInTheDocument();
    });

    it('holds every dog in a batch until the batch ends', async () => {
      let release: (ok: boolean) => void = () => undefined;
      onCheckIn.mockImplementationOnce(() => new Promise<boolean>(resolve => (release = resolve)));
      const willow = todayDog('Willow', [container]);
      // Two open classes, so the row's button is not a copy of the dog's day button.
      const ranger = todayDog('Ranger', [interior, classRow('c9', 'Buried Novice A')]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow, ranger] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
          later: [
            run({
              key: 'e2',
              dogName: 'Ranger',
              dogKey: 'dog-Ranger',
              className: 'Interior Novice A',
              startTime: '1:00 PM',
              rowKind: 'check-in-available',
              cls: interior,
            }),
          ],
        })
      );
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Check in all dogs at Heartland Classic (Willow and Ranger)',
        })
      );
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledTimes(1));
      expect(
        screen.getByRole('button', { name: 'Check in Ranger for Interior Novice A' })
      ).toBeDisabled();
      release(true);
      await waitFor(() => expect(onCheckIn).toHaveBeenCalledTimes(2));
      expect(onCheckIn).toHaveBeenLastCalledWith(ranger.dog, ranger.targets);
    });
  });
});

describe('TodayPanel live call (MYK9-3365)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    vi.mocked(useMyShowJudges).mockReturnValue({});
    vi.mocked(useIsOnline).mockReturnValue(true);
  });

  it('puts the call above the posted start time', () => {
    renderPanel(model({ next: run({ rowKind: 'at-gate' }) }));

    const next = screen.getByRole('group', { name: 'Next up' });
    const text = next.textContent ?? '';
    expect(text).toMatch(/at gate/i);
    expect(text.search(/at gate/i)).toBeLessThan(text.indexOf('Class starts'));
  });

  it('calls a saved call the last known one when offline', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    renderPanel(model({ next: run({ rowKind: 'at-gate' }) }));

    expect(screen.getByText(/^Last known: /)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Offline');
  });

  it('offers one button when a later row and the day button would check in the same class', () => {
    const ranger = todayDog('Ranger', [classRow('c2', 'Interior Novice A')]);
    renderPanel(
      model({
        shows: [{ ...heartland, dogs: [ranger] }],
        next: run({ rowKind: 'come-to-gate' }),
        later: [
          run({
            key: 'e2',
            dogName: 'Ranger',
            dogKey: 'dog-Ranger',
            className: 'Interior Novice A',
            rowKind: 'check-in-available',
            cls: classRow('c2', 'Interior Novice A'),
          }),
        ],
      })
    );

    expect(screen.getAllByRole('button', { name: /Check in Ranger/ })).toHaveLength(1);
  });

  it('calls it last known when online but the last read was not confirmed', () => {
    renderPanel(model({ next: run({ rowKind: 'come-to-gate' }) }), false);

    expect(screen.getByText(/^Last known: /)).toBeInTheDocument();
  });

  it('names a second live call on its own row, last known when unconfirmed', () => {
    renderPanel(
      model({
        next: run({ rowKind: 'at-gate' }),
        later: [run({ key: 'e2', className: 'Interior Novice A', rowKind: 'come-to-gate' })],
      }),
      false
    );

    expect(screen.getAllByText(/^Last known: /)).toHaveLength(2);
  });
});
