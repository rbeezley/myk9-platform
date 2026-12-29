import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { ManagerEntryHandoff } from '../ShowDetailsPage.entryHandoff';

const roster = vi.fn();
const viewer = vi.fn();

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: () => roster() }));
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

function renderHandoff(entryDogId: string | null, canEnter = true) {
  return render(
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
    </Routes>,
    { initialRoute: '/shows/s1' }
  );
}

describe('ManagerEntryHandoff (MYK9-3730)', () => {
  beforeEach(() => {
    roster.mockReturnValue({ dogs, isReady: true, rosterError: null });
    viewer.mockReturnValue('me');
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

  it('waits for the dog list before choosing', () => {
    roster.mockReturnValue({ dogs: [], isReady: false, rosterError: null });
    renderHandoff('mine');
    expect(screen.queryByText('show desk')).not.toBeInTheDocument();
    expect(screen.queryByText(/^wizard/)).not.toBeInTheDocument();
  });

  it('keeps Show Desk when the dog list cannot be read', () => {
    roster.mockReturnValue({ dogs: [], isReady: false, rosterError: new Error('offline') });
    renderHandoff('mine');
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
