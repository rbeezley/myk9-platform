import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PremiumDownloadCard } from '../PremiumDownloadCard';

const controlMock = vi.hoisted(() => vi.fn());

vi.mock('../usePremiumPublishControl', () => ({
  usePremiumPublishControl: controlMock,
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

describe('PremiumDownloadCard style line (MYK9-2910)', () => {
  beforeEach(() => {
    controlMock.mockReset();
  });

  it('names the show style before the premium is published', () => {
    controlMock.mockReturnValue(control(false));
    render(<PremiumDownloadCard showId="s1" canManageShow showStyle="heritage" />);
    expect(screen.getByText('Draft style: Heritage')).toBeInTheDocument();
  });

  it('names the show style after the premium is published', () => {
    controlMock.mockReturnValue(control(true));
    render(<PremiumDownloadCard showId="s1" canManageShow showStyle="fieldGuide" />);
    expect(screen.getByText('Draft style: Field Guide')).toBeInTheDocument();
  });

  it('prints no style line when the caller passes none', () => {
    controlMock.mockReturnValue(control(false));
    render(<PremiumDownloadCard showId="s1" canManageShow />);
    expect(screen.queryByText(/^Draft style:/)).not.toBeInTheDocument();
  });

  it('lets the generate button wrap its label (MYK9-3253)', () => {
    controlMock.mockReturnValue(control(false));
    render(<PremiumDownloadCard showId="s1" canManageShow />);
    const button = screen.getByRole('button', { name: /generate & publish premium/i });
    expect(button).toHaveClass('whitespace-normal');
    expect(button).not.toHaveClass('whitespace-nowrap');
  });
});
