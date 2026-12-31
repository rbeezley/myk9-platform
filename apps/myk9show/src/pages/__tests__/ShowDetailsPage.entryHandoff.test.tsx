import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { handoffEntryAnswer, ManagerEntryHandoff } from '../ShowDetailsPage.entryHandoff';

const dogRead = vi.fn();
const viewer = vi.fn();

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogWithQuery: (id: string) => dogRead(id) }));
vi.mock('@/components/dogs/DogDetailsMain/useDogViewerRelationship', () => ({
  useViewerPersonId: () => viewer(),
}));

const dogs = [
  { id: 'mine', ownerId: 'me' },
  { id: 'shared', ownerId: 'them', coOwnerId: 'me' },
  { id: 'clients', ownerId: 'them' },
];

function Wizard() {
  const location = useLocation();
  return <p>{`wizard ${location.pathname}${location.search}`}</p>;
}

const readDog = (id: string) => ({
  dog: dogs.find(dog => dog.id === id) ?? null,
  isLoading: false,
});

function tree(entryDogId: string | null, canEnter: boolean | null) {
  return (
    <Routes>
      <Route
        path="/shows/:id"
        element={
          <ManagerEntryHandoff showId="s1" entryDogId={entryDogId} canEnter={canEnter}>
            <p>show desk</p>
          </ManagerEntryHandoff>
        }
      />
      <Route path="/shows/:id/register" element={<Wizard />} />
    </Routes>
  );
}

function renderHandoff(entryDogId: string | null, canEnter: boolean | null = true) {
  return render(tree(entryDogId, canEnter), { initialRoute: '/shows/s1' });
}

function expectStillChoosing() {
  expect(screen.queryByText('show desk')).not.toBeInTheDocument();
  expect(screen.queryByText(/^wizard/)).not.toBeInTheDocument();
}

describe('ManagerEntryHandoff (MYK9-3730)', () => {
  beforeEach(() => {
    dogRead.mockImplementation(readDog);
    viewer.mockReturnValue('me');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['mine', 'shared'])('takes a manager with their dog %s into the entry steps', id => {
    renderHandoff(id);
    expect(screen.getByText(`wizard /shows/s1/register?dogId=${id}`)).toBeInTheDocument();
  });

  it.each([
    ['no dog was carried', null, true],
    ["the dog is another owner's", 'clients', true],
    ['the dog is unknown', 'gone', true],
    ['the show takes no entries', 'mine', false],
  ])('keeps Show Desk when %s', (_why, id, canEnter) => {
    renderHandoff(id, canEnter);
    expect(screen.getByText('show desk')).toBeInTheDocument();
  });

  // The check that reopened this issue: on a slower device the first answers are
  // not in yet, and a "no" taken then kept the manager on Show Desk for good.
  it.each([
    ['whether the show takes entries', () => {}, null],
    ['the dog', () => dogRead.mockReturnValue({ dog: null, isLoading: true }), true],
    ['who the viewer is', () => viewer.mockReturnValue(undefined), true],
  ])('waits for %s, then goes into entry', (_what, notYet, canEnter) => {
    notYet();
    const view = renderHandoff('mine', canEnter);
    expectStillChoosing();

    dogRead.mockImplementation(readDog);
    viewer.mockReturnValue('me');
    view.rerender(tree('mine', true));
    expect(screen.getByText('wizard /shows/s1/register?dogId=mine')).toBeInTheDocument();
  });

  it('gives up waiting and shows Show Desk, and stays there', () => {
    vi.useFakeTimers();
    const view = renderHandoff('mine', null);
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByText('show desk')).toBeInTheDocument();

    view.rerender(tree('mine', true));
    expect(screen.getByText('show desk')).toBeInTheDocument();
  });

  it('never pulls a manager off Show Desk once entries become possible', () => {
    function Page() {
      const [canEnter, setCanEnter] = useState(false);
      return (
        <ManagerEntryHandoff showId="s1" entryDogId="mine" canEnter={canEnter}>
          <button onClick={() => setCanEnter(true)}>show desk</button>
        </ManagerEntryHandoff>
      );
    }
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'show desk' }));
    expect(screen.getByRole('button', { name: 'show desk' })).toBeInTheDocument();
  });
});

describe('handoffEntryAnswer', () => {
  it.each([
    [{ blocked: false, canEnter: true, settling: true }, true],
    [{ blocked: false, canEnter: false, settling: true }, null],
    [{ blocked: false, canEnter: false, settling: false }, false],
    [{ blocked: true, canEnter: true, settling: true }, false],
  ])('answers %o with %s', (input, answer) => {
    expect(handoffEntryAnswer(input)).toBe(answer);
  });
});
