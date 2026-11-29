/**
 * MYK9-2591: the one launcher behind "Add registration" (the list) and "Add number" (the entry
 * form checklist). It opens the dog's own panel with a registration number input: Add when the
 * dog has no registration for the registry, Edit when it has one with a blank number.
 */
import { describe, expect, it, vi } from 'vitest';
import { notifications } from '@/lib/notifications';
import { render, screen } from '@/test/utils/testUtils';
import type { Dog } from '@/types/dog-types';
import { useRegistrationNumberLauncher } from '../useRegistrationNumberLauncher';

vi.mock('@/lib/notifications', () => ({ notifications: { warning: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/queries/useRegistrationsDatabase', () => ({
  useDogRegistrationManagement: () => ({
    createRegistration: vi.fn(),
    updateRegistration: vi.fn(),
    deleteRegistration: vi.fn(),
  }),
}));

function Harness({ dog, registryId }: { dog: Dog; registryId: string }) {
  const { requestNumber, dialogs } = useRegistrationNumberLauncher();
  return (
    <>
      <button type="button" onClick={() => requestNumber(dog, registryId)}>
        Add number
      </button>
      {dialogs}
    </>
  );
}

const noRegistration = { id: 'dog-1', callName: 'Biscuit', registrations: [] } as unknown as Dog;
const blankAkc = {
  id: 'dog-2',
  callName: 'Scout',
  registrations: [{ id: 'reg-akc', organization: 'AKC', registrationNumber: '' }],
} as unknown as Dog;

describe('useRegistrationNumberLauncher', () => {
  it('opens the Add registration panel with a registration number input for a dog with none', async () => {
    const { user } = render(<Harness dog={noRegistration} registryId="AKC" />);

    await user.click(screen.getByRole('button', { name: 'Add number' }));

    expect(await screen.findByLabelText(/registration number/i)).toHaveValue('');
  });

  it('starts the Add form on the held trial’s registry, so the number lands on the right one', async () => {
    const { user } = render(<Harness dog={noRegistration} registryId="UKC" />);

    await user.click(screen.getByRole('button', { name: 'Add number' }));

    const input = await screen.findByLabelText(/registration number/i);
    expect(input).toBeEnabled();
    expect(screen.getByText(/UKC \(United Kennel Club\)/)).toBeInTheDocument();
  });

  it('opens Edit, not Add, when the dog has a registration with a blank number', async () => {
    const { user } = render(<Harness dog={blankAkc} registryId="AKC" />);

    await user.click(screen.getByRole('button', { name: 'Add number' }));

    expect(await screen.findByLabelText(/registration number/i)).toHaveValue('');
    expect(screen.getByRole('button', { name: /^(save|update)/i })).toBeInTheDocument();
  });

  it('opens Edit, showing the number, when the registration already has one', async () => {
    const saved = {
      id: 'dog-3',
      callName: 'Juni',
      registrations: [{ id: 'reg-akc', organization: 'AKC', registrationNumber: 'SR123' }],
    } as unknown as Dog;
    const { user } = render(<Harness dog={saved} registryId="AKC" />);

    await user.click(screen.getByRole('button', { name: 'Add number' }));

    expect(await screen.findByLabelText(/registration number/i)).toHaveValue('SR123');
    expect(notifications.warning).not.toHaveBeenCalled();
  });

  it('opens nothing and says the registrations have not fully loaded after a partial read', async () => {
    const partial = {
      id: 'dog-4',
      callName: 'Mox',
      registrations: [],
      registrationsReadComplete: false,
    } as unknown as Dog;
    const { user } = render(<Harness dog={partial} registryId="AKC" />);

    await user.click(screen.getByRole('button', { name: 'Add number' }));

    expect(notifications.warning).toHaveBeenCalledWith(
      "Mox's registrations have not fully loaded on this device. Reconnect and try again."
    );
    expect(screen.queryByLabelText(/registration number/i)).toBeNull();
  });
});
