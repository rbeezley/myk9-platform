import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowTodayCard, type ShowTodayCardItem } from './ShowTodayCard';
import { usePreFavoriteAccountTodayEntries } from './accountTodayEntries';
import type { ShowTodayDogLine } from './ShowTodayCard';

vi.mock('./accountTodayEntries');

const preFavoriteShow = vi.fn<() => Promise<boolean>>();

function line(
  dogName: string,
  nextClassName: string | null,
  nextClassTime: string | null,
  allDone = false
): ShowTodayDogLine {
  return { key: dogName, dogName, nextClassName, nextClassTime, allDone };
}

function setDogs(dogs: ShowTodayDogLine[]) {
  items = [{ showId: 'show-1', showName: 'Spring Trial', dogs }];
}

let items: ShowTodayCardItem[] = [];

function renderCard() {
  return render(
    <Routes>
      <Route path="/" element={<ShowTodayCard items={items} />} />
      <Route path="/at-show/:showId" element={<div>AT SHOW</div>} />
    </Routes>,
    { initialRoute: '/' }
  );
}

describe('ShowTodayCard (MYK9-2988)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    preFavoriteShow.mockResolvedValue(true);
    vi.mocked(usePreFavoriteAccountTodayEntries).mockReturnValue(preFavoriteShow);
    items = [];
  });

  it('renders nothing when no show is today', () => {
    const { container } = renderCard();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows show, dog, class and time together, with the time labelled for readers', () => {
    setDogs([line('Hazel', 'Container Novice', '9:15 AM')]);
    renderCard();
    expect(screen.getByText('Spring Trial')).toBeInTheDocument();
    expect(screen.getByText('Hazel')).toBeInTheDocument();
    expect(screen.getByText('Container Novice')).toBeInTheDocument();
    expect(screen.getByText(/Class starts/)).toBeInTheDocument();
    expect(screen.getByText('9:15 AM')).toBeInTheDocument();
  });

  it('says once, for the show, that times are not posted and points to the run order', () => {
    setDogs([line('Willow', 'Exterior 1', null), line('Bear', 'Interior 1', null)]);
    renderCard();
    expect(screen.getAllByText(/times are not posted yet/i)).toHaveLength(1);
    expect(screen.getByText(/Go to show day for the run order/)).toBeInTheDocument();
    expect(screen.queryByText('Time not posted')).not.toBeInTheDocument();
  });

  it('shows the posted ring for the next class, and nothing when none is posted (MYK9-3294)', () => {
    setDogs([
      { ...line('Hazel', 'Container Novice', '9:15 AM'), nextClassRing: '2' },
      { ...line('Bear', 'Interior Novice', '10:40 AM'), nextClassRing: 'Gym' },
      line('Willow', 'Exterior Novice', '11:00 AM'),
    ]);
    renderCard();
    expect(screen.getByText('Ring 2')).toBeInTheDocument();
    expect(screen.getByText('Gym')).toBeInTheDocument();
    expect(screen.queryByText(/Ring/)).toHaveTextContent('Ring 2');
  });

  it('says a finished dog is done for the day, with no time', () => {
    setDogs([line('Hazel', null, null, true)]);
    renderCard();
    expect(screen.getByText('All classes done today')).toBeInTheDocument();
    expect(screen.queryByText('Time not posted')).not.toBeInTheDocument();
  });

  it('caps the list at three dogs and makes "+N more" a real link into show day', async () => {
    setDogs([
      line('Hazel', 'A', '9:00 AM'),
      line('Bear', 'B', '10:00 AM'),
      line('Willow', 'C', '11:00 AM'),
      line('Moss', 'D', '12:00 PM'),
    ]);
    renderCard();
    expect(screen.queryByText('Moss')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /\+1 more dog, see all in show day/ }));
    await waitFor(() => expect(screen.getByText('AT SHOW')).toBeInTheDocument());
    expect(preFavoriteShow).toHaveBeenCalledWith('show-1');
  });

  it('Go to show day pre-favorites then routes', async () => {
    setDogs([line('Hazel', 'A', '9:00 AM')]);
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Go to show day/ }));
    await waitFor(() => expect(screen.getByText('AT SHOW')).toBeInTheDocument());
    expect(preFavoriteShow).toHaveBeenCalledWith('show-1');
  });
});
