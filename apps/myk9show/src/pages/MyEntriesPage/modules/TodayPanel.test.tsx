import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router-dom';
import { act } from '@testing-library/react';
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
vi.mock('@/hooks/useOptionalReplicationSync', () => ({
  useOptionalReplicationSync: vi.fn(() => null),
}));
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
    allCheckedIn: false,
  };
}

const heartland: TodayShow = {
  showId: 'show-1',
  showName: 'Heartland Classic',
  place: 'Topeka, KS',
  directionsUrl: null,
  finished: [],
  dogs: [],
  laterDays: [],
};
const redbud: TodayShow = {
  showId: 'show-2',
  showName: 'Redbud Ridge',
  place: 'Lawrence, KS',
  directionsUrl: null,
  finished: [],
  dogs: [],
  laterDays: [],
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
    calls: [],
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

const onRefresh = vi.fn();
const onResultRevealClick = vi.fn();

/** Renders the panel as just answered by the server, unless a test says otherwise. */

/** A run row's facts line, which sets the ring and running order in bold. */
function factsLine(text: string | RegExp) {
  return screen.getByText((_, element) => {
    if (!element?.classList.contains('text-muted-foreground')) return false;
    const content = element.textContent ?? '';
    return typeof text === 'string' ? content === text : text.test(content);
  });
}

function renderPanel(
  value: TodayPanelModel,
  isConfirmed = true,
  lastConfirmedAt: Date | null = new Date()
) {
  return render(
    <Routes>
      <Route
        path="/"
        element={
          <TodayPanel
            model={value}
            onCheckIn={onCheckIn}
            isConfirmed={isConfirmed}
            lastConfirmedAt={lastConfirmedAt}
            onRefresh={onRefresh}
            isSavingCheckIn={false}
            seenResultReleaseKeys={new Set()}
            onResultRevealClick={onResultRevealClick}
          />
        }
      />
      <Route path="/at-show/:showId" element={<AtShowStub />} />
    </Routes>,
    { initialRoute: '/' }
  );
}

describe('TodayPanel (MYK9-3294)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useIsOnline).mockReturnValue(true);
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
    const next = screen.getByRole('group', { name: 'Next scheduled class' });
    expect(within(next).getByText('Willow · Container Novice A')).toBeInTheDocument();
    for (const [label, value] of [
      ['Class starts', '9:00 AM'],
      ['Ring', '2'],
      ['Running order', '7'],
    ]) {
      expect(within(next).getByText(label).nextElementSibling?.textContent).toBe(value);
    }
    expect(within(next).getByText('Armband 214 · Judge Pat Donovan')).toBeInTheDocument();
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
    expect(factsLine('Gym · Armband 215')).toBeInTheDocument();
    expect(screen.getByText('Gym').tagName).toBe('STRONG');
  });

  it('leaves out every fact that is not posted', () => {
    vi.mocked(useMyShowJudges).mockReturnValue({});
    renderPanel(model({ next: run({}) }));
    const next = screen.getByRole('group', { name: 'Next scheduled class' });
    expect(within(next).queryByText(/Ring|Armband|Running order|Judge/)).not.toBeInTheDocument();
  });

  it('puts classes with no posted time in their own group, with no guessed time', () => {
    renderPanel(model({ untimed: [run({ startTime: undefined })] }));
    expect(screen.queryByRole('group', { name: 'Next scheduled class' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Time not posted yet' })).toBeInTheDocument();
    expect(screen.getByText('No time yet')).toBeInTheDocument();
  });

  it('lists a finished class as Run complete until its result is posted', () => {
    const done = classRow('c9', 'Container Novice A');
    renderPanel(
      model({
        shows: [
          {
            ...heartland,
            finished: [
              {
                key: 'c9',
                dogId: 'dog-bear',
                dogName: 'Bear',
                className: 'Container Novice A',
                cls: done,
                order: undefined,
              },
            ],
          },
        ],
      })
    );

    const heading = screen.getByRole('heading', { name: 'Finished today' });
    expect(within(heading.parentElement!).getByRole('listitem')).toHaveTextContent(
      'Bear, Container Novice ARun complete'
    );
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
      within(screen.getByRole('group', { name: 'Next scheduled class' })).getByText('Redbud Ridge')
    ).toBeInTheDocument();
    expect(factsLine(/Judge Pat Donovan · Heartland Classic/)).toBeInTheDocument();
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

    it('greys every check-in control offline, class rows included, and sends nothing', () => {
      vi.mocked(useIsOnline).mockReturnValue(false);
      const exterior = classRow('c3', 'Exterior Novice A');
      const willow = todayDog('Willow', [container, interior, exterior]);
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
          untimed: [
            run({
              key: 'e3',
              className: 'Exterior Novice A',
              startTime: undefined,
              rowKind: 'check-in-available',
              cls: exterior,
            }),
          ],
        })
      );

      const controls = screen.getAllByRole('button', { name: /^Check in/ });
      expect(
        controls.map(button => button.getAttribute('aria-label') ?? button.textContent)
      ).toEqual(
        expect.arrayContaining([
          'Check in for this class: Willow, Container Novice A',
          'Check in Willow for Interior Novice A',
          'Check in Willow for Exterior Novice A',
        ])
      );
      for (const button of controls) {
        expect(button).toBeDisabled();
        fireEvent.click(button);
      }
      expect(onCheckIn).not.toHaveBeenCalled();
    });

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
      const next = screen.getByRole('group', { name: 'Next scheduled class' });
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

    it('checks in just the next run from the next scheduled class', async () => {
      const willow = todayDog('Willow', [container, interior]);
      renderPanel(
        model({
          shows: [{ ...heartland, dogs: [willow] }],
          next: run({ rowKind: 'check-in-available', cls: container }),
        })
      );
      const next = screen.getByRole('group', { name: 'Next scheduled class' });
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
      const next = screen.getByRole('group', { name: 'Next scheduled class' });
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

describe('TodayPanel live call (MYK9-3365, MYK9-3433)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useIsOnline).mockReturnValue(true);
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    vi.mocked(useMyShowJudges).mockReturnValue({});
    vi.mocked(useIsOnline).mockReturnValue(true);
  });

  function callModel(...calls: TodayRun[]): TodayPanelModel {
    return model({ next: calls[0] ?? null, calls });
  }

  it('makes a gate call the headline, with its ring, armband and running order', () => {
    renderPanel(
      callModel(
        run({ dogName: 'Juni', rowKind: 'come-to-gate', ring: '1', armband: '302', runOrder: 4 })
      )
    );

    const call = screen.getByRole('group', { name: 'Juni: go to Ring 1 now' });
    expect(within(call).getByText('Called to the gate')).toBeInTheDocument();
    expect(within(call).getByText('Container Novice A')).toBeInTheDocument();
    expect(within(call).getByText('Armband 302 · Running order 4')).toBeInTheDocument();
    expect(within(call).getByText('Scheduled start 9:00 AM')).toBeInTheDocument();
    // The call comes before the scheduled time: the headline is what to do now.
    expect(within(call).getByText('Juni: go to Ring 1 now')).toBeVisible();
    const text = call.textContent ?? '';
    expect(text.indexOf('Juni: go to Ring 1 now')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Juni: go to Ring 1 now')).toBeLessThan(text.indexOf('Scheduled start'));
    expect(screen.queryByRole('group', { name: 'Next scheduled class' })).not.toBeInTheDocument();
  });

  it('never names a ring that is not posted', () => {
    renderPanel(callModel(run({ rowKind: 'at-gate' })));

    const call = screen.getByRole('group', { name: 'Willow: at the gate' });
    expect(call).not.toHaveTextContent(/Ring \d/);
  });

  it('gives each dog called at once its own card, in the order given', () => {
    renderPanel(
      callModel(
        run({ dogName: 'Juni', rowKind: 'come-to-gate', ring: '1' }),
        run({ key: 'e2', dogName: 'Ranger', rowKind: 'in-ring', ring: '2' })
      )
    );

    const cards = screen
      .getAllByRole('group')
      .map(group => group.getAttribute('aria-label'))
      .filter(name => name?.includes(':'));
    expect(cards).toEqual(['Juni: go to Ring 1 now', 'Ranger: in Ring 2 now']);
  });

  it('keeps the posted ring, time and judge on a saved call when offline', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    vi.mocked(useMyShowJudges).mockReturnValue({ c1: 'Pat Donovan' });
    renderPanel(callModel(run({ rowKind: 'at-gate', ring: '2', classId: 'c1' })), true, null);

    const call = screen.getByRole('group', { name: 'Last saved: Willow was at the gate' });
    expect(within(call).getByText('Ring 2')).toBeInTheDocument();
    expect(
      within(call).getByText('Scheduled start 9:00 AM · Judge Pat Donovan')
    ).toBeInTheDocument();
  });

  it('asks for the judge of every dog called at once', () => {
    renderPanel(
      callModel(
        run({ dogName: 'Juni', rowKind: 'come-to-gate', classId: 'c1' }),
        run({ key: 'e2', dogName: 'Ranger', rowKind: 'in-ring', classId: 'c2' })
      )
    );

    const asked = vi.mocked(useMyShowJudges).mock.calls.at(-1)?.[0];
    expect(asked?.flatMap(target => target.classIds)).toEqual(['c1', 'c2']);
  });

  it('marks a saved call as possibly out of date when offline', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    renderPanel(callModel(run({ rowKind: 'at-gate' })), true, null);

    expect(screen.getByText('Last saved: Willow was at the gate')).toBeInTheDocument();
    expect(screen.getByText(/This may be out of date/)).toBeInTheDocument();
    expect(screen.queryByText('At the gate')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline. Showing what this device last saved.'
    );
  });

  it('names the time of the last confirmed read of these entries', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    renderPanel(
      callModel(run({ dogName: 'Juni', rowKind: 'come-to-gate' })),
      true,
      new Date(2026, 11, 26, 10, 28)
    );

    expect(
      screen.getByText('Last update 10:28 AM: Juni was called to the gate')
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Last updated 10:28 AM.');
  });

  it('offers one button when a later row and the day button would check in the same class', () => {
    const ranger = todayDog('Ranger', [classRow('c2', 'Interior Novice A')]);
    const call = run({ rowKind: 'come-to-gate' });
    renderPanel(
      model({
        shows: [{ ...heartland, dogs: [ranger] }],
        next: call,
        calls: [call],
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

  it('treats a call as out of date when online but the last read was not confirmed', () => {
    renderPanel(callModel(run({ rowKind: 'come-to-gate' })), false, null);

    expect(screen.getByText('Last saved: Willow was called to the gate')).toBeInTheDocument();
  });

  it('marks every saved call out of date, each on its own card', () => {
    renderPanel(
      callModel(
        run({ rowKind: 'at-gate' }),
        run({ key: 'e2', dogName: 'Juni', className: 'Interior Novice A', rowKind: 'come-to-gate' })
      ),
      false,
      null
    );

    expect(screen.getAllByText(/^Last saved: /)).toHaveLength(2);
  });
});

describe('TodayPanel call age (MYK9-3433)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useIsOnline).mockReturnValue(true);
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    vi.mocked(useMyShowJudges).mockReturnValue({});
    vi.mocked(useIsOnline).mockReturnValue(true);
  });

  const juniCall = () => {
    const call = run({ dogName: 'Juni', rowKind: 'come-to-gate', ring: '1' });
    return model({ next: call, calls: [call] });
  };

  it('stops presenting a call as current once the answer is old, and offers Check again', async () => {
    const answered = new Date(Date.now() - 3 * 60 * 1000);
    const { user } = renderPanel(juniCall(), true, answered);

    expect(screen.queryByRole('group', { name: 'Juni: go to Ring 1 now' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Last update .*: Juni was called to the gate$/)).toBeInTheDocument();
    expect(
      screen.getByText('This may be out of date. Check again, or ask the gate steward.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('ages a call out while the page stays open', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      renderPanel(juniCall(), true, new Date());
      expect(screen.getByRole('group', { name: 'Juni: go to Ring 1 now' })).toBeInTheDocument();

      act(() => void vi.advanceTimersByTime(2 * 60 * 1000 + 15_000));
      expect(
        screen.queryByRole('group', { name: 'Juni: go to Ring 1 now' })
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds Check again while the page says a check-in is saving, and offers it after', () => {
    const call = run({ dogName: 'Juni', rowKind: 'come-to-gate', ring: '1' });
    const aged = new Date(Date.now() - 3 * 60 * 1000);
    const panel = (isSavingCheckIn: boolean) => (
      <TodayPanel
        model={model({ next: call, calls: [call] })}
        onCheckIn={onCheckIn}
        isConfirmed
        lastConfirmedAt={aged}
        onRefresh={onRefresh}
        isSavingCheckIn={isSavingCheckIn}
        seenResultReleaseKeys={new Set()}
        onResultRevealClick={onResultRevealClick}
      />
    );
    const { rerender } = render(panel(true));

    expect(screen.getByText(/Juni was called to the gate$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();

    rerender(panel(false));
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("holds Check again while the panel's own check-in is saving, and offers it after", async () => {
    let finish: (ok: boolean) => void = () => undefined;
    onCheckIn.mockImplementation(() => new Promise<boolean>(resolve => (finish = resolve)));
    const container = classRow('c1', 'Container Novice A');
    const call = run({ dogName: 'Juni', rowKind: 'come-to-gate', ring: '1' });
    renderPanel(
      model({
        shows: [{ ...heartland, dogs: [todayDog('Willow', [container])] }],
        next: call,
        calls: [call],
      }),
      true,
      new Date(Date.now() - 3 * 60 * 1000)
    );
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check in Willow for 1 class today' }));
    await waitFor(() => expect(onCheckIn).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();

    await act(async () => finish(true));
    expect(await screen.findByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  it('offers no Check again offline, where it could not reach the server', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    renderPanel(juniCall(), true, new Date());

    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
    expect(screen.getByText(/check again when you have signal/)).toBeInTheDocument();
  });

  it('lets a named ring wrap in its tile while times stay whole', () => {
    renderPanel(model({ next: run({ ring: 'South Building', runOrder: 4 }) }));

    const next = screen.getByRole('group', { name: 'Next scheduled class' });
    expect(within(next).getByText('South Building')).toHaveClass('break-words');
    expect(within(next).getByText('9:00 AM')).toHaveClass('whitespace-nowrap');
    expect(within(next).getByText('4')).toHaveClass('whitespace-nowrap');
  });
});

describe('TodayPanel body (MYK9-3433)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useIsOnline).mockReturnValue(true);
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    vi.mocked(useMyShowJudges).mockReturnValue({});
    vi.mocked(useIsOnline).mockReturnValue(true);
  });

  it('lists the later days of the show', () => {
    renderPanel(
      model({
        shows: [
          {
            ...heartland,
            laterDays: [
              { dayLabel: 'Sun, Dec 27', classCount: 4, firstStart: '8:30 AM' },
              { dayLabel: 'Mon, Dec 28', classCount: 1, firstStart: undefined },
            ],
          },
        ],
        next: run({}),
      })
    );

    const heading = screen.getByRole('heading', { name: 'Later this show' });
    const items = within(heading.parentElement!).getAllByRole('listitem');
    expect(items.map(item => item.textContent)).toEqual([
      'Sun, Dec 27 · 4 classes from 8:30 AM',
      'Mon, Dec 28 · 1 class',
    ]);
  });

  it('has no Later this show on the last day', () => {
    renderPanel(model({ next: run({}) }));
    expect(screen.queryByRole('heading', { name: 'Later this show' })).not.toBeInTheDocument();
  });

  it('links Directions and the show page, and ends with Ringside', () => {
    renderPanel(
      model({
        shows: [{ ...heartland, directionsUrl: 'https://maps.example/dir' }],
        next: run({}),
      })
    );

    expect(screen.getByRole('link', { name: 'Directions to Heartland Classic' })).toHaveAttribute(
      'href',
      'https://maps.example/dir'
    );
    expect(screen.getByRole('link', { name: 'Show page' })).toHaveAttribute(
      'href',
      '/shows/show-1'
    );
    const section = screen.getByRole('region', { name: 'Today' });
    const buttons = within(section).getAllByRole('button');
    expect(buttons.at(-1)).toHaveTextContent('Open Ringside');
  });

  it('offers no Directions link when the show has no address', () => {
    renderPanel(model({ next: run({}) }));
    expect(screen.queryByRole('link', { name: /Directions/ })).not.toBeInTheDocument();
  });
});
