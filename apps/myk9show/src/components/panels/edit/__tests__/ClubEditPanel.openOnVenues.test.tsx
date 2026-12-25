/** MYK9-3484: the venue links open Edit club on Premium with the venues first. */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';

vi.mock('@/components/shows/WithdrawalPolicyCard', () => ({ WithdrawalPolicyCard: () => null }));
vi.mock('../ClubEditPanel/PremiumTemplatesTab', () => ({
  PremiumTemplatesTab: () => <p>Templates section</p>,
}));
vi.mock('../ClubEditPanel/VenueProfilesSection', () => ({
  VenueProfilesSection: () => <p>Venues section</p>,
}));

import { ClubEditPanel } from '../ClubEditPanel';

describe('ClubEditPanel openOnVenues', () => {
  it('starts on the Premium tab with the venues above the templates', async () => {
    render(
      <ClubEditPanel
        open
        openOnVenues
        onClose={vi.fn()}
        clubId="club-1"
        clubName="Heartland"
        initialClubData={{ id: 'club-1', name: 'Heartland' }}
      />
    );
    const venues = await screen.findByText('Venues section');
    const templates = screen.getByText('Templates section');
    expect(venues.compareDocumentPosition(templates)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
