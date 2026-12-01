/**
 * MYK9-2647: Add Dog opened from the entry form starts on the owner of the dogs already
 * selected there; opened from anywhere else it starts empty, as before. Either way the
 * secretary can change it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { useUserStore } from '@/store/userStore';
import type { User } from '@/types/user-types';
import { AddDogPanel } from '../index';
import {
  quickCreateMocks as mocks,
  resetQuickCreateMocks,
} from '@/test/quickCreate/quickCreateFlowMocks';
import { JOURNEY_TIMEOUT_MS } from '@/test/quickCreate/quickCreateFlowKit';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    addDog: mocks.addDog,
    addDogOfflineFirst: mocks.addDogOfflineFirst,
    updateDog: mocks.updateDog,
    dogs: [],
    isLoading: false,
    error: null,
  }),
}));

const ann = { id: 'ann', firstName: 'Ann', lastName: 'Carter', email: 'ann@example.com' } as User;

function renderPanel(defaultOwnerId?: string) {
  return render(
    <AddDogPanel
      open
      onClose={vi.fn()}
      onDogCreated={vi.fn()}
      userRole={UserRole.SECRETARY}
      {...(defaultOwnerId ? { defaultOwnerId } : {})}
    />
  );
}

async function openEssential(user: ReturnType<typeof renderPanel>['user']) {
  await user.click(await screen.findByRole('button', { name: /No registration number yet/ }));
  await screen.findByLabelText(/Call Name/i);
}

beforeEach(() => {
  resetQuickCreateMocks();
  useUserStore.setState({ people: [ann], users: [ann], isLoading: false });
});

describe('AddDogPanel default owner (MYK9-2647)', { timeout: JOURNEY_TIMEOUT_MS }, () => {
  it('starts on the given owner, and Change opens the search again', async () => {
    const { user } = renderPanel('ann');
    await openEssential(user);

    expect(screen.getByText('Carter, Ann')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change owner' }));
    expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
  });

  it('starts with no owner when none is given', async () => {
    const { user } = renderPanel();
    await openEssential(user);

    expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
    expect(screen.queryByText('Carter, Ann')).toBeNull();
  });

  it('leaving an empty Call Name shows the inline error but not the footer banner, so Change opens on the first click (MYK9-2664)', async () => {
    const { user } = renderPanel('ann');
    await openEssential(user);
    expect(screen.getByLabelText(/Call Name/i)).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Change owner' }));

    expect(screen.getByText('Please enter a call name')).toBeInTheDocument();
    expect(screen.queryByText(/Please fix the following errors/)).toBeNull();
    expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
  });
});
