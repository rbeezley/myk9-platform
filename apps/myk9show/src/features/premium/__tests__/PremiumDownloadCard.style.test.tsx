import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PremiumDownloadCard } from '../PremiumDownloadCard';

const controlMock = vi.hoisted(() => vi.fn());

vi.mock('../usePremiumPublishControl', () => ({
  usePremiumPublishControl: controlMock,
}));
vi.mock('../stylePicker/ShowStyleControl', () => ({
  ShowStyleControl: ({ showId }: { showId: string }) => <div>style row for {showId}</div>,
}));
vi.mock('../usePublishInfo', () => ({ openPublishedPremium: vi.fn() }));

function control(hasPublishedPremium: boolean) {
  return {
    run: vi.fn(),
    isBusy: false,
    publishFailed: false,
    failureMessage: '',
    info: hasPublishedPremium ? { publishedAt: '2026-12-03T12:00:00.000Z' } : undefined,
    hasPublishedPremium,
    stale: false,
    landingUnpublished: false,
    needsRepublish: false,
    action: { label: 'Generate & publish premium', disabledReason: undefined },
    infoState: 'ready',
  };
}

describe('PremiumDownloadCard publish button', () => {
  beforeEach(() => {
    controlMock.mockReset();
  });

  it('shows the style row to a manager only (MYK9-3405)', () => {
    controlMock.mockReturnValue(control(true));
    const view = render(<PremiumDownloadCard showId="s1" canManageShow />);
    expect(screen.getByText('style row for s1')).toBeInTheDocument();
    view.unmount();

    render(<PremiumDownloadCard showId="s1" canManageShow={false} />);
    expect(screen.queryByText('style row for s1')).not.toBeInTheDocument();
  });

  it('lets the generate button wrap its label (MYK9-3253)', () => {
    controlMock.mockReturnValue(control(false));
    render(<PremiumDownloadCard showId="s1" canManageShow />);
    const button = screen.getByRole('button', { name: /generate & publish premium/i });
    expect(button).toHaveClass('whitespace-normal');
    expect(button).not.toHaveClass('whitespace-nowrap');
  });
});
