import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Dog } from '@/types/dog-types';
import { QuickCreateDogEdit } from './QuickCreateEditForms';

// MYK9-3536: Add entry's Edit Dog had no way to correct a registered name.
const mocks = vi.hoisted(() => ({ updateDog: vi.fn(), updateRegistration: vi.fn() }));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ updateDog: mocks.updateDog }),
}));
// Reads through the real query cache, so what a save leaves there is what Edit Dog lists.
vi.mock('@/hooks/queries/useRegistrationsDatabase', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  const { queryKeys } = await import('@/lib/queryClient');
  const rows = [
    {
      id: 'reg-1',
      organization: 'AKC (American Kennel Club)',
      registered_name: 'Hollows’s Fergus',
      registration_number: 'SS07690806',
      breed: 'Labrador Retriever',
      status: 'Active',
    },
  ];
  return {
    useDogRegistrationManagement: (dogId: string) => {
      const query = useQuery({
        queryKey: queryKeys.registrationsByDog(dogId),
        queryFn: async () => ({ rows, source: 'server' }),
        staleTime: Infinity,
      });
      return {
        registrations: query.data?.rows,
        createRegistration: vi.fn(),
        updateRegistration: mocks.updateRegistration,
      };
    },
  };
});

const DOG = {
  id: 'dog-1',
  callName: 'Fergus',
  name: 'Fergus',
  sex: 'male',
  gender: 'male',
  ownerId: 'person-1',
  registrations: [
    {
      id: 'reg-1',
      organization: 'AKC (American Kennel Club)',
      registeredName: 'Hollows’s Fergus',
      registrationNumber: 'SS07690806',
      breed: 'Labrador Retriever',
      status: 'Active',
    },
  ],
} as unknown as Dog;

const onSaved = vi.fn();
const onSubModeChange = vi.fn();

function Host() {
  const [dog, setDog] = useState(DOG);
  const closeRef = useRef<(() => void) | null>(null);
  return (
    <QuickCreateDogEdit
      record={dog}
      onSaved={saved => {
        onSaved(saved);
        setDog(saved);
      }}
      onClose={vi.fn()}
      closeRequestRef={closeRef}
      onSubModeChange={onSubModeChange}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateDog.mockResolvedValue({ id: 'dog-1' });
  mocks.updateRegistration.mockImplementation((_input, options) => options.onSuccess());
});

describe('QuickCreateDogEdit registered name', () => {
  it('saves the correction and keeps it, and the typed call name, through the dog save', async () => {
    const { user } = render(<Host />);
    fireEvent.change(screen.getByLabelText(/Call Name/i), { target: { value: 'Gus' } });

    await user.click(await screen.findByRole('button', { name: /Edit AKC .* registered name/ }));
    expect(onSubModeChange).toHaveBeenLastCalledWith('registration-edit');
    fireEvent.change(document.getElementById('registeredName') as HTMLElement, {
      target: { value: 'Hollow’s Fergus' },
    });
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(onSubModeChange).toHaveBeenLastCalledWith('dog'));
    expect(mocks.updateRegistration).toHaveBeenCalledWith(
      {
        id: 'reg-1',
        updates: expect.objectContaining({ registered_name: 'Hollow’s Fergus' }),
      },
      expect.anything()
    );
    expect(screen.getByLabelText(/Call Name/i)).toHaveValue('Gus');
    // At once, not after the read comes back: reopening a stale row and saving it would
    // write the old name again.
    expect(screen.queryByText('Hollows’s Fergus')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Edit AKC .* registered name/ }));
    expect(document.getElementById('registeredName')).toHaveValue('Hollow’s Fergus');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(mocks.updateDog).toHaveBeenCalled());
    await waitFor(() =>
      expect(onSaved).toHaveBeenLastCalledWith(
        expect.objectContaining({
          callName: 'Gus',
          registrations: [expect.objectContaining({ registeredName: 'Hollow’s Fergus' })],
        })
      )
    );
  });
});
