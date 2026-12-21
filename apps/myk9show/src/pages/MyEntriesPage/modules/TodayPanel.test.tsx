import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';
import { usePreFavoriteAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import { travelNote, type TodayPanelModel, type TodayRun, type TodayShow } from './myShowsToday';
import { TodayPanel } from './TodayPanel';
import { useMyShowJudges } from './useMyShowJudges';

vi.mock('@/features/show-today/accountTodayEntries');
vi.mock('./useMyShowJudges', async importOriginal => ({
  ...(await importOriginal<typeof import('./useMyShowJudges')>()),
  useMyShowJudges: vi.fn(),
}));

const preFavoriteShow = vi.fn<() => Promise<boolean>>();

const heartland: TodayShow = {
  showId: 'show-1',
  showName: 'Heartland Classic',
  place: 'Topeka, KS',
  finishedDogNames: [],
};
const redbud: TodayShow = {
  showId: 'show-2',
  showName: 'Redbud Ridge',
  place: 'Lawrence, KS',
  finishedDogNames: [],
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
    ...overrides,
  };
}

function renderPanel(value: TodayPanelModel) {
  return render(
    <Routes>
      <Route path="/" element={<TodayPanel model={value} />} />
      <Route path="/at-show/:showId" element={<div>AT SHOW</div>} />
    </Routes>,
    { initialRoute: '/' }
  );
}

describe('TodayPanel (MYK9-3294)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    preFavoriteShow.mockResolvedValue(true);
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
    await waitFor(() => expect(screen.getByText('AT SHOW')).toBeInTheDocument());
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
});
