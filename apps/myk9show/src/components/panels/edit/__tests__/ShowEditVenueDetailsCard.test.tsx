import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

const mocks = vi.hoisted(() => ({
  profiles: { value: undefined as unknown },
  scopes: { value: [] as unknown[] },
  online: { value: true },
  isError: { value: false },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: { roles: [], scopes: mocks.scopes.value } }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online.value }));
vi.mock('@/hooks/queries/useClubVenueProfiles', () => ({
  useClubVenueProfiles: () => ({ data: mocks.profiles.value, isError: mocks.isError.value }),
}));
vi.mock('@/components/clubs/ClubDetails/useClubOfficials', () => ({
  useClubOfficials: () => ({ data: { adminNames: ['Pat Lee'] } }),
}));

import { ShowEditVenueDetailsCard } from '../ShowEditVenueDetailsCard';

const PROFILE = {
  id: 'v1',
  clubId: 'club-1',
  venueName: 'Fairgrounds',
  vetClinicName: 'Elm Vet',
  vetClinicAddress: null,
  vetClinicPhone: null,
  emergencyLine: null,
  hospitals: [],
  accommodations: [{ name: 'Inn', address: '', phone: '' }],
  campgrounds: [],
  directions: null,
};
const ADMIN = { roleId: UserRole.CLUB_ADMIN, scopeType: ScopeType.CLUB, scopeId: 'club-1' };

const renderCard = (location: string) =>
  render(
    <ShowEditVenueDetailsCard clubId="club-1" location={location} savedVenueName={undefined} />
  );

describe('ShowEditVenueDetailsCard', () => {
  beforeEach(() => {
    mocks.profiles.value = [PROFILE];
    mocks.scopes.value = [ADMIN];
    mocks.online.value = true;
    mocks.isError.value = false;
  });

  it('says what is saved for this location and links to the club page in a new tab', () => {
    renderCard('fairgrounds\n12 Elm St');
    expect(screen.getByText('Saved for "Fairgrounds": vet, hotels.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Edit venue details' });
    expect(link).toHaveAttribute('href', '/clubs/club-1?edit=venues');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('says nothing is saved for another location', () => {
    renderCard('Town Hall');
    expect(screen.getByText(/Nothing saved for "Town Hall"/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add venue details' })).toBeInTheDocument();
  });

  it('offers no link offline, and does not call the cached list current', () => {
    mocks.online.value = false;
    renderCard('Fairgrounds');
    expect(screen.getByText(/Connect to the internet/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('does not say nothing is saved when the refresh failed', () => {
    mocks.profiles.value = [];
    mocks.isError.value = true;
    renderCard('Fairgrounds');
    expect(screen.getByText("Could not check the club's saved venues.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open venue details' })).toBeInTheDocument();
  });

  it('asks for a location first', () => {
    renderCard('');
    expect(screen.getByText(/Set the show's location/)).toBeInTheDocument();
  });

  it('names the club admin, with no link, for someone who cannot edit the club', () => {
    mocks.scopes.value = [{ ...ADMIN, roleId: UserRole.SECRETARY }];
    renderCard('Fairgrounds');
    expect(screen.getByText(/Ask Pat Lee\./)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
