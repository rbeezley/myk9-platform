import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { ManagerEntryHandoff } from '../ShowDetailsPage.entryHandoff';

const roster = vi.fn();
const viewer = vi.fn();
const cards = vi.fn();

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: () => roster() }));
vi.mock('@/features/payments/useShowCardEntriesPaused', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/payments/useShowCardEntriesPaused')>()),
  useShowCardEntriesPaused: () => cards(),
}));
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

const cardOnly = { id: 's1', acceptCheckPayments: false, acceptCashPayments: false };

function renderHandoff(entryDogId: string | null, canEnter = true, show = { id: 's1' }) {
  return render(
    <Routes>
      <Route
        path="/shows/:id"
        element={
          <ManagerEntryHandoff show={show} entryDogId={entryDogId} canEnter={canEnter}>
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
    cards.mockReturnValue('open');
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

  it.each([
    ['paused', 'card'],
    ['unknown', 'card'],
  ])('keeps Show Desk on a card-only show when card entries are %s', state => {
    cards.mockReturnValue(state);
    renderHandoff('mine', true, cardOnly);
    expect(screen.getByText('show desk')).toBeInTheDocument();
  });

  it('still enters when card is paused but the show takes check or cash', () => {
    cards.mockReturnValue('paused');
    renderHandoff('mine');
    expect(screen.getByText('wizard /shows/s1/register?dogId=mine')).toBeInTheDocument();
  });

  it('waits for the card answer before choosing', () => {
    cards.mockReturnValue('loading');
    renderHandoff('mine');
    expect(screen.queryByText('show desk')).not.toBeInTheDocument();
    expect(screen.queryByText(/^wizard/)).not.toBeInTheDocument();
  });
});
