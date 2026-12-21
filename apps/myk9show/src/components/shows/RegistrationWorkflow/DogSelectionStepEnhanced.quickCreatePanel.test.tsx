import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { useUserStore } from '@/store/userStore';
import { resetQuickCreateMocks } from '@/test/quickCreate/quickCreateFlowMocks';
import { dialogs, JOURNEY_TIMEOUT_MS, panel } from '@/test/quickCreate/quickCreateFlowKit';
import { DogSelectionStepEnhanced } from './DogSelectionStepEnhanced';

// MYK9-1081: the wizard's Create New → "Exhibitor & Dog(s)" opens ONE slide-out with the
// Person form inside it. QuickCreateFlow is deliberately NOT mocked here, unlike
// the other DogSelectionStepEnhanced render files, so this pins the real chain.
const dogStore = vi.hoisted(() => ({ isLoading: false }));
vi.mock('@/hooks/useDogStoreCompat', () => {
  // One stable array: a fresh `dogs` every render loops the step's effects.
  const dogs: unknown[] = [];
  return { useDogStoreCompat: () => ({ dogs, isLoading: dogStore.isLoading }) };
});
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({
    user: { id: 'u1' },
    roles: [UserRole.SECRETARY],
    canBulkOperations: true,
    canCreateExhibitor: true,
    getMaxDogsPerRegistration: () => 50,
  }),
}));
vi.mock('@/hooks/useRegistrationContext', () => ({
  useRegistrationContext: () => ({
    workflowConfig: { features: { advancedSearch: true, createNew: true } },
  }),
}));
vi.mock('@/hooks/useRBAC', () => ({ useRBAC: () => ({ hasPermission: () => false }) }));
vi.mock('@/services/database/users', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/users')>()),
  ...(await import('@/test/quickCreate/quickCreateFlowMocks')).usersModule,
}));
vi.mock('@/services/database/dogs', () => ({ SEARCH_ALL_DOGS_LIMIT: 25, searchAllDogs: vi.fn() }));

beforeEach(() => {
  dogStore.isLoading = false;
  resetQuickCreateMocks();
  useUserStore.setState({ people: [], users: [] });
});

describe('DogSelectionStepEnhanced Exhibitor & Dog(s)', { timeout: JOURNEY_TIMEOUT_MS }, () => {
  it('opens one slide-out with the Person form inside it', async () => {
    const { user } = render(
      <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />
    );

    await user.click(screen.getByRole('button', { name: /Create New/ }));
    await user.click(await screen.findByRole('menuitem', { name: /Exhibitor & Dog/ }));
    await screen.findByLabelText(/First Name/i);

    expect(dialogs()).toHaveLength(1);
    expect(panel()).not.toBeNull();
    expect(within(panel() as HTMLElement).getByLabelText(/First Name/i)).toBeInTheDocument();
  });

  // MYK9-2243: the search takes a dog's name, an owner, a breed or a registration number, so
  // what was typed there is never copied into the new owner's name.
  it('opens the Person form with empty name fields whatever was searched', async () => {
    const { user } = render(
      <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />
    );

    await user.type(screen.getByPlaceholderText(/Search all dogs/), 'Prairie View Sadie');
    await user.click(screen.getByRole('button', { name: /Create New/ }));
    await user.click(await screen.findByRole('menuitem', { name: /Exhibitor & Dog/ }));

    expect(await screen.findByLabelText(/First Name/i)).toHaveValue('');
    expect(screen.getByLabelText(/Last Name/i)).toHaveValue('');
  });

  // MYK9-3326: "Add another entry" on the staff receipt lands here with start=new-exhibitor.
  it('opens on the Person form when arriving from Add another entry, once', async () => {
    const LocationProbe = () => <output data-testid="search">{useLocation().search}</output>;
    render(
      <>
        <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />
        <LocationProbe />
      </>,
      { initialRoute: '/shows/s1/register?source=show-desk&start=new-exhibitor' }
    );

    expect(await screen.findByLabelText(/First Name/i)).toBeInTheDocument();
    expect(dialogs()).toHaveLength(1);
    expect(screen.getByTestId('search')).toHaveTextContent(/^\?source=show-desk$/);
  });

  // No button opened the panel, so closing it hands focus to the dog search, where an
  // existing person or dog is found (MYK9-3326, WCAG 2.4.3).
  it('puts focus in the dog search when the arrival panel is closed', async () => {
    const { user } = render(
      <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />,
      { initialRoute: '/shows/s1/register?start=new-exhibitor' }
    );
    await screen.findByLabelText(/First Name/i);

    await user.keyboard('{Escape}');
    if (panel()) await user.keyboard('{Escape}');

    await waitFor(() => expect(panel()).toBeNull());
    await waitFor(() => expect(screen.getByPlaceholderText(/Search all dogs/)).toHaveFocus());
  });

  // Review round 2: the search box is not on screen while the dogs load, so the panel
  // reads its fallback when it closes, not when it opens.
  it('finds the dog search for focus even when it mounted after the panel opened', async () => {
    dogStore.isLoading = true;
    const step = <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />;
    const { user, rerender } = render(step, {
      initialRoute: '/shows/s1/register?start=new-exhibitor',
    });
    await screen.findByLabelText(/First Name/i);
    expect(screen.queryByPlaceholderText(/Search all dogs/)).not.toBeInTheDocument();

    dogStore.isLoading = false;
    rerender(<DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />);
    await user.keyboard('{Escape}');
    if (panel()) await user.keyboard('{Escape}');

    await waitFor(() => expect(panel()).toBeNull());
    await waitFor(() => expect(screen.getByPlaceholderText(/Search all dogs/)).toHaveFocus());
  });

  it('stays on the dog search without the start parameter', async () => {
    render(<DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />, {
      initialRoute: '/shows/s1/register?source=show-desk',
    });

    expect(await screen.findByPlaceholderText(/Search all dogs/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/First Name/i)).not.toBeInTheDocument();
  });
});
