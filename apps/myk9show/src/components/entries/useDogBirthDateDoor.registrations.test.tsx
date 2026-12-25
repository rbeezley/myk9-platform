import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { useDogBirthDateDoor } from './useDogBirthDateDoor';

const updateDog = vi.fn();

// MYK9-3569: the form holds the registrations it opened with, which it cannot edit.
const dog = {
  id: 'dog-1',
  name: 'Rex',
  callName: 'Rex',
  sex: 'male',
  gender: 'Male',
  ownerId: 'p1',
  registrations: [
    {
      organization: 'AKC',
      registrationNumber: 'SR123',
      registeredName: 'Stale Name',
      breed: 'Beagle',
      status: 'Active',
    },
  ],
};

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [dog], isReady: true, updateDog }),
}));
vi.mock('@/hooks/queries/useCanEditDog', () => ({ useCanChangeDogOwner: () => true }));

function Door() {
  const { door, dialogs } = useDogBirthDateDoor();
  return (
    <>
      <button type="button" onClick={() => door.open('dog-1')}>
        Add date of birth
      </button>
      {dialogs}
    </>
  );
}

describe('"Add date of birth" saves only what Edit Dog can change (MYK9-3569)', () => {
  it('does not send the registrations the form opened with', async () => {
    updateDog.mockResolvedValue(dog);
    const user = userEvent.setup();
    render(<Door />);
    await user.click(screen.getByRole('button', { name: 'Add date of birth' }));
    const callName = await screen.findByDisplayValue('Rex');
    await user.clear(callName);
    await user.type(callName, 'Rexy');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(updateDog).toHaveBeenCalledWith('dog-1', expect.objectContaining({ callName: 'Rexy' }))
    );
    expect(updateDog.mock.calls[0]?.[1]).not.toHaveProperty('registrations');
  });
});
