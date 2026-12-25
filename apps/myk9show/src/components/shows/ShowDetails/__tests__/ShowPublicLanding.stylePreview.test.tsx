import { describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { render, screen } from '@/test/utils/testUtils';
import { ShowPublicLanding } from '../ShowPublicLanding';

vi.mock('@/features/premium/stylePicker/ShowStyleControl', () => ({
  ShowStyleControl: ({ showId }: { showId: string }) => <div>style row for {showId}</div>,
}));

vi.mock('@/features/heritage/landing/HeritageLandingPage', () => ({
  HeritageLandingPage: () => <div data-testid="heritage-landing" />,
}));

vi.mock('@/features/poster/landing/PosterLandingPage', () => ({
  PosterLandingPage: () => <div data-testid="poster-landing" />,
}));

const published = {
  id: 'show-1',
  name: 'Test Show',
  style: 'poster',
  experienceIsPublished: true,
  experiencePublishedStyle: 'heritage',
} as Show;

function renderLanding(props: Partial<React.ComponentProps<typeof ShowPublicLanding>> = {}) {
  return render(
    <ShowPublicLanding
      show={published}
      landingTrials={[{ id: 'trial-1' } as unknown as Trial]}
      hasEntryClassInventory={null}
      entryPendingReason={undefined}
      {...props}
    />,
    { initialRoute: '/shows/show-1?preview=public' }
  );
}

describe('ShowPublicLanding style', () => {
  it('shows exhibitors the published style, with no style row', async () => {
    renderLanding();

    expect(await screen.findByTestId('heritage-landing')).toBeInTheDocument();
    expect(screen.queryByText('style row for show-1')).not.toBeInTheDocument();
  });

  it('previews the saved draft style for a manager, beside the style row (MYK9-3405)', async () => {
    renderLanding({ styleMode: 'manager-draft-preview' });

    expect(await screen.findByTestId('poster-landing')).toBeInTheDocument();
    expect(screen.getByText('style row for show-1')).toBeInTheDocument();
  });

  it('draws only the page inside the style picker', async () => {
    document.title = 'Before';
    renderLanding({ styleMode: 'manager-draft-preview', embedded: true });

    expect(await screen.findByTestId('poster-landing')).toBeInTheDocument();
    expect(screen.queryByText('style row for show-1')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument();
    expect(document.title).toBe('Before');
  });
});
