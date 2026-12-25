import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PremiumDownloadCard } from '../PremiumDownloadCard';

const controlMock = vi.hoisted(() => vi.fn());

vi.mock('../usePremiumPublishControl', () => ({
  usePremiumPublishControl: controlMock,
}));
vi.mock('../stylePicker/ShowStyleControl', () => ({ ShowStyleControl: () => null }));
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

  it('lets the generate button wrap its label (MYK9-3253)', () => {
    controlMock.mockReturnValue(control(false));
    render(<PremiumDownloadCard showId="s1" canManageShow />);
    const button = screen.getByRole('button', { name: /generate & publish premium/i });
    expect(button).toHaveClass('whitespace-normal');
    expect(button).not.toHaveClass('whitespace-nowrap');
  });
});
