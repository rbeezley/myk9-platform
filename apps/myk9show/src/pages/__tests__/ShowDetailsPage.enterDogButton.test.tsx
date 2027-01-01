import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ManagerEnterDogButton } from '../ShowDetailsPage.enterDogButton';

const dogRead = vi.fn();
const viewer = vi.fn();

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogWithQuery: (id: string) => dogRead(id) }));
vi.mock('@/components/dogs/DogDetailsMain/useDogViewerRelationship', () => ({
  useViewerPersonId: () => viewer(),
}));

const dogs = [
  { id: 'mine', ownerId: 'me', name: 'Cooper Von Somewhere', callName: 'Cooper' },
  { id: 'shared', ownerId: 'them', coOwnerId: 'me', name: 'Juni', callName: 'Juni' },
  { id: 'clients', ownerId: 'them', name: 'Rex', callName: 'Rex' },
];
const readDog = (id: string) => ({ dog: dogs.find(dog => dog.id === id) ?? null });

function button(entryDogId: string | null, canEnter = true) {
  return <ManagerEnterDogButton showId="s1" entryDogId={entryDogId} canEnter={canEnter} />;
}

describe('ManagerEnterDogButton (MYK9-3730)', () => {
  beforeEach(() => {
    dogRead.mockImplementation(readDog);
    viewer.mockReturnValue('me');
  });

  it.each([
    ['mine', 'Cooper'],
    ['shared', 'Juni'],
  ])('offers to enter the carried dog %s', (id, callName) => {
    render(button(id));
    expect(screen.getByRole('link', { name: `Enter ${callName}` })).toHaveAttribute(
      'href',
      `/shows/s1/register?dogId=${id}`
    );
  });

  it.each([
    ['no dog was carried', null, true],
    ["the dog is another owner's", 'clients', true],
    ['the dog is unknown', 'gone', true],
    ['the show takes no entries', 'mine', false],
  ])('offers nothing when %s', (_why, id, canEnter) => {
    render(button(id, canEnter));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  // The automatic jump this replaces decided once, from whatever had loaded.
  it('appears whenever the answers arrive, however late', () => {
    viewer.mockReturnValue(undefined);
    dogRead.mockReturnValue({ dog: null });
    const view = render(button('mine', false));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    viewer.mockReturnValue('me');
    dogRead.mockImplementation(readDog);
    view.rerender(button('mine', true));
    expect(screen.getByRole('link', { name: 'Enter Cooper' })).toBeInTheDocument();
  });
});
