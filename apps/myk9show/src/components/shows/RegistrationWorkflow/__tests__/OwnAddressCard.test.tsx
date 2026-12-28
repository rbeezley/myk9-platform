import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { OwnAddressCard } from '../OwnAddressForm';

const { mockProfile } = vi.hoisted(() => ({ mockProfile: vi.fn() }));

vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: mockProfile }));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', ownerId: 'me' }], refetch: vi.fn() }),
}));

function withAddress(street: string | null) {
  mockProfile.mockReturnValue({
    profile: {
      person_id: 'me',
      person: { street_address: street, city: null, state: null, zip_code: null },
    },
    saveOwnAddressAsync: vi.fn(),
    isSavingOwnAddress: false,
  });
}

const card = () => (
  <OwnAddressCard selectedDogs={['dog-1']} workflowMode="exhibitor" registryId="AKC" />
);

describe('OwnAddressCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks on the Dogs step for the parts that are missing', () => {
    withAddress(null);
    render(card());

    expect(screen.getByRole('heading', { name: 'Your home address' })).toBeInTheDocument();
    for (const name of ['Street address', 'City', 'State or province', 'ZIP or postal code']) {
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Save address' })).toBeDisabled();
  });

  it('keeps a part already on file and does not ask for it again', () => {
    withAddress('12 Elm St');
    render(card());

    expect(screen.queryByRole('textbox', { name: 'Street address' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'City' })).toBeInTheDocument();
  });
});
