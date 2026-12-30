/**
 * MYK9-2649: the dialog footer's Next on the Registration step does what the step's own button
 * does (Find dog, then save the registration), so an enabled Next never answers with a scolding.
 * Once the registration fields show, Next is the only button that moves on (MYK9-3823).
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { fromAny } from '@total-typescript/shoehorn';
import { render } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { UserRole } from '@/types/auth-types';
import type { Dog } from '@/types/dog-types';
import { AddDogPanel } from '../index';
import {
  quickCreateMocks as mocks,
  resetQuickCreateMocks,
} from '@/test/quickCreate/quickCreateFlowMocks';
import { chooseOption, JOURNEY_TIMEOUT_MS } from '@/test/quickCreate/quickCreateFlowKit';

const store = vi.hoisted(() => ({ dogs: [] as unknown[] }));

vi.mock('@/hooks/usePeopleQuery', () => ({
  usePeopleQuery: () => ({ data: [], isLoading: false }),
}));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    addDog: mocks.addDog,
    addDogOfflineFirst: mocks.addDogOfflineFirst,
    updateDog: mocks.updateDog,
    dogs: store.dogs,
    isLoading: false,
    error: null,
  }),
}));
vi.mock(
  '@/components/ui/popover',
  async () => (await import('@/test/quickCreate/quickCreateFlowMocks')).popoverModule
);

const TAKEN_MESSAGE =
  'This number is already registered to another dog. Contact the show secretary.';
const REFUSAL = /Save this registration before adding the dog/;
const AKC = 'AKC (American Kennel Club)';

const dogOnDevice = (): Dog =>
  fromAny({
    id: 'dog-1',
    callName: 'Ace',
    name: 'Ace',
    ownerId: 'someone-else',
    sex: 'male',
    registrations: [
      {
        id: 'reg-1',
        organization: 'AKC',
        registrationNumber: 'DN12345601',
        registeredName: 'Ace of Spades',
        breed: 'Labrador Retriever',
        status: 'Active',
      },
    ],
  });

function renderPanel(userRole: UserRole = UserRole.EXHIBITOR) {
  return render(
    <AddDogPanel
      open
      onClose={vi.fn()}
      onDogCreated={vi.fn()}
      userRole={userRole}
      currentUserPersonId="person-1"
    />
  );
}
type User = ReturnType<typeof renderPanel>['user'];

async function typeIdentity(user: User) {
  await chooseOption(user, document.getElementById('organization') as HTMLElement, AKC);
  await user.click(document.getElementById('registrationNumber') as HTMLElement);
  await user.paste('DN12345601');
}
const footerNext = () => screen.getByRole('button', { name: /^Next: Essential/ });
const registryCalls = () =>
  mockSupabase.rpc.mock.calls.filter(([name]) => name === 'registry_identity_taken');

beforeEach(() => {
  resetQuickCreateMocks();
  store.dogs = [];
  onlineManager.setOnline(true);
});
afterEach(() => {
  onlineManager.setOnline(true);
});

describe(
  'AddDogPanel footer Next on Registration (MYK9-2649)',
  { timeout: JOURNEY_TIMEOUT_MS },
  () => {
    it.each([UserRole.EXHIBITOR, UserRole.SECRETARY])(
      '%s: Next with a typed number runs the lookup, shows the details, and a second Next saves and moves on',
      async role => {
        mockSupabase.rpc.mockResolvedValue({ data: false, error: null });
        const { user } = renderPanel(role);
        await typeIdentity(user);

        await user.click(footerNext());

        expect(await screen.findByLabelText(/Registered Name/i)).toBeInTheDocument();
        expect(registryCalls()).toHaveLength(1);
        expect(screen.queryByText(REFUSAL)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Save and continue' })).toBeNull();
        expect(footerNext()).toHaveAttribute('data-variant', 'default');

        await user.type(screen.getByLabelText(/Registered Name/i), 'Mailbox Special Delivery');
        fireEvent.change(screen.getByPlaceholderText(/search breeds/i), {
          target: { value: 'golden' },
        });
        fireEvent.click(screen.getByRole('option', { name: 'Golden Retriever' }));
        await user.click(footerNext());

        expect(await screen.findByLabelText(/Call Name/i)).toBeInTheDocument();
        expect(screen.queryByText(REFUSAL)).toBeNull();
      }
    );

    it('fills one button per stage: none untouched, Find dog once a number is typed (MYK9-2993)', async () => {
      const { user } = renderPanel();
      const findDog = () => screen.getByRole('button', { name: 'Find dog' });
      expect(findDog()).toHaveAttribute('data-variant', 'outline');
      expect(footerNext()).toHaveAttribute('data-variant', 'outline');

      await typeIdentity(user);

      expect(findDog()).toHaveAttribute('data-variant', 'default');
      expect(footerNext()).toHaveAttribute('data-variant', 'outline');
    });

    it('"Not my dog" drops the match card and returns to the number (MYK9-2993)', async () => {
      store.dogs = [dogOnDevice()];
      const { user } = renderPanel();
      await typeIdentity(user);
      await user.click(footerNext());
      expect(await screen.findByRole('button', { name: 'Find dog' })).toHaveAttribute(
        'data-variant',
        'outline'
      );

      await user.click(await screen.findByRole('button', { name: /Not my dog/ }));

      expect(screen.queryByRole('button', { name: /Use existing dog/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'Find dog' })).toHaveAttribute(
        'data-variant',
        'default'
      );
      await waitFor(() => expect(screen.getByLabelText(/Registration Number/i)).toHaveFocus());
    });

    it('Next with a number a visible dog holds offers that dog instead of a duplicate', async () => {
      store.dogs = [dogOnDevice()];
      const { user } = renderPanel();
      await typeIdentity(user);

      await user.click(footerNext());

      expect(await screen.findByText(/This looks like Ace/)).toBeInTheDocument();
      expect(screen.queryByLabelText(/Registered Name/i)).toBeNull();
      expect(screen.queryByText(REFUSAL)).toBeNull();
    });

    it('Next with a number taken by an unseen dog shows only the taken message', async () => {
      mockSupabase.rpc.mockResolvedValue({ data: true, error: null });
      const { user } = renderPanel();
      await typeIdentity(user);

      await user.click(footerNext());

      expect(await screen.findByText(TAKEN_MESSAGE)).toBeInTheDocument();
      expect(screen.queryByText(/This looks like/)).toBeNull();
      expect(screen.queryByLabelText(/Registered Name/i)).toBeNull();
      expect(screen.queryByText(REFUSAL)).toBeNull();
      expect(screen.getByRole('tab', { name: /Registration/ })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });

    it('Next with a bad number asks for a valid one and looks nothing up', async () => {
      const { user } = renderPanel();
      await chooseOption(user, document.getElementById('organization') as HTMLElement, AKC);
      await user.click(document.getElementById('registrationNumber') as HTMLElement);
      await user.paste('bad number!');

      await user.click(footerNext());

      expect(
        await screen.findByText('Only letters, numbers, hyphens, and slashes are allowed.')
      ).toBeInTheDocument();
      expect(registryCalls()).toHaveLength(0);
    });

    it('No registration number yet still skips to Essential, and Next with nothing typed lets staff move on', async () => {
      const first = renderPanel(UserRole.SECRETARY);
      await typeIdentity(first.user);
      await first.user.click(screen.getByRole('button', { name: /No registration number yet/ }));
      expect(await screen.findByLabelText(/Call Name/i)).toBeInTheDocument();
      expect(registryCalls()).toHaveLength(0);
      first.unmount();

      const second = renderPanel(UserRole.SECRETARY);
      await second.user.click(await screen.findByRole('button', { name: /^Next: Essential/ }));
      expect(await screen.findByLabelText(/Call Name/i)).toBeInTheDocument();
      await waitFor(() => expect(mocks.addDog).not.toHaveBeenCalled());
    });
  }
);
