import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShowWaitlist } from '@/features/_shared/landing/showWaitlistContext';
import { supabase } from '@/lib/supabase';
import { ShowPublicLanding } from '../ShowPublicLanding';
import type { Show } from '@/types/show-types';

vi.mock('@/features/heritage/landing/HeritageLandingPage', () => ({
  HeritageLandingPage: ({ entryPendingReason }: { entryPendingReason?: string }) => (
    <div>
      <span data-testid="reason">{entryPendingReason ?? 'enter-open'}</span>
      <span data-testid="waitlist">{String(useShowWaitlist())}</span>
    </div>
  ),
}));

const rpc = vi.spyOn(supabase, 'rpc') as unknown as ReturnType<typeof vi.fn>;

const show = {
  id: 'show-1',
  name: 'Test Show',
  style: 'heritage',
  status: 'published',
  onlineEntriesEnabled: true,
  acceptCheckPayments: true,
  entryOpenDate: '2000-01-01T00:00:00+00:00',
  entryCloseDate: '2099-01-01T00:00:00+00:00',
} as unknown as Show;

/** The server's answer for one full class; the card-pause read says "not paused". */
const answer = (waitlistOpen: boolean) =>
  rpc.mockImplementation((name: string) =>
    Promise.resolve({
      data:
        name === 'get_public_show_fullness'
          ? [{ class_id: 'a', full: true, waitlist_open: waitlistOpen, show_full: false }]
          : [],
      error: null,
    })
  );

const renderLanding = () =>
  render(
    <ShowPublicLanding
      show={show}
      landingTrials={[]}
      hasEntryClassInventory
      entryPendingReason={undefined}
    />
  );

describe('ShowPublicLanding full show (MYK9-3368)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('keeps entry open as a waitlist, and says so at the top', async () => {
    answer(true);
    renderLanding();

    expect(await screen.findByRole('note', { name: 'Full: waitlist open' })).toHaveTextContent(
      /^This show is full\. You can still join the waitlist\.$/
    );
    expect(screen.getByTestId('waitlist')).toHaveTextContent('true');
    expect(screen.getByTestId('reason')).toHaveTextContent('enter-open');
  });

  it('withholds entry when nothing takes a waitlist', async () => {
    answer(false);
    renderLanding();

    expect(await screen.findByText('show_full')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist')).toHaveTextContent('false');
    expect(screen.queryByRole('note', { name: 'Full: waitlist open' })).not.toBeInTheDocument();
  });
});
