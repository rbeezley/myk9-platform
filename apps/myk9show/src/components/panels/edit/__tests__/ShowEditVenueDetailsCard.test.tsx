import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

const mocks = vi.hoisted(() => ({
  scopes: { value: [] as unknown[] },
  online: { value: true },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: { roles: [], scopes: mocks.scopes.value } }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online.value }));
vi.mock('@/components/clubs/ClubDetails/useClubOfficials', () => ({
  useClubOfficials: () => ({ data: { adminNames: ['Pat Lee'] } }),
}));

import { ShowEditVenueDetailsCard } from '../ShowEditVenueDetailsCard';

const ADMIN = { roleId: UserRole.CLUB_ADMIN, scopeType: ScopeType.CLUB, scopeId: 'club-1' };

const renderCard = () => render(<ShowEditVenueDetailsCard clubId="club-1" />);

describe('ShowEditVenueDetailsCard', () => {
  beforeEach(() => {
    mocks.scopes.value = [ADMIN];
    mocks.online.value = true;
  });

  it('links a club admin to the club page in a new tab', () => {
    renderCard();
    const link = screen.getByRole('link', { name: 'Open venue details' });
    expect(link).toHaveAttribute('href', '/clubs/club-1?edit=venues');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('offers no link offline', () => {
    mocks.online.value = false;
    renderCard();
    expect(screen.getByText(/Connect to the internet/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('names the club admin, with no link, for someone who cannot edit the club', () => {
    mocks.scopes.value = [{ ...ADMIN, roleId: UserRole.SECRETARY }];
    renderCard();
    expect(screen.getByText(/Ask Pat Lee\./)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
