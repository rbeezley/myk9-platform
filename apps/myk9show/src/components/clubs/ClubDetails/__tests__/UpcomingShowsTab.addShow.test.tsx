import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { UpcomingShowsTab } from '../UpcomingShowsTab';

const noop = vi.fn();

describe('UpcomingShowsTab first-show invitation (MYK9-890, MYK9-3003)', () => {
  it('offers Add show under Create your first show when the viewer can create shows', () => {
    render(
      <UpcomingShowsTab
        shows={[]}
        onViewShowDetails={noop}
        onRegisterForShow={noop}
        onAddShow={noop}
      />
    );
    expect(screen.getByText('Create your first show')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^add show$/i })).toBeInTheDocument();
  });

  it('hides it, and says who can add shows, when the viewer cannot', () => {
    render(<UpcomingShowsTab shows={[]} onViewShowDetails={noop} onRegisterForShow={noop} />);
    expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/added by the club's admins and appointed secretaries/i)
    ).toBeInTheDocument();
  });

  it('says nothing is scheduled ahead, not "no shows", when only past shows exist', () => {
    render(
      <UpcomingShowsTab
        shows={[]}
        onViewShowDetails={noop}
        onRegisterForShow={noop}
        onAddShow={noop}
        hasPastShows
      />
    );
    expect(screen.getByText(/no upcoming shows/i)).toBeInTheDocument();
    expect(screen.queryByText(/create your first show/i)).not.toBeInTheDocument();
    // The panel's own Add show button is the action here, not the empty state's.
    expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
  });

  it('points to Past and has no button for a viewer who cannot add shows', () => {
    render(
      <UpcomingShowsTab shows={[]} onViewShowDetails={noop} onRegisterForShow={noop} hasPastShows />
    );
    expect(screen.getByText(/no upcoming shows/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
  });
});
