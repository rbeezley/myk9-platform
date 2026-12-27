/**
 * MYK9-3185: Edit show has one Waitlist & draw tab that holds the settings card, and an unsaved
 * show says to save first.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { Tabs } from '@/components/ui/tabs';
import { ShowEditWaitlistTab } from '../ShowEditWaitlistTab';

vi.mock('@/components/shows/WaitListSettingsCard', () => ({
  WaitListSettingsCard: ({ showId }: { showId: string }) => (
    <div data-testid="waitlist-settings-card">settings for {showId}</div>
  ),
}));

const inTabs = (node: React.ReactNode) => (
  <Tabs value="waitlist" onValueChange={() => undefined}>
    {node}
  </Tabs>
);

describe('ShowEditWaitlistTab', () => {
  it('shows the settings card for the saved show', () => {
    render(inTabs(<ShowEditWaitlistTab showId="show-1" />));
    expect(screen.getByTestId('waitlist-settings-card')).toHaveTextContent('settings for show-1');
  });

  it('asks an unsaved show to save first', () => {
    render(inTabs(<ShowEditWaitlistTab showId={undefined} />));
    expect(screen.getByText(/Save the show first/)).toBeInTheDocument();
    expect(screen.queryByTestId('waitlist-settings-card')).not.toBeInTheDocument();
  });
});
