/**
 * MYK9-2686: the pay-by-check note shows while entries are open and goes at the show's closing
 * moment (a 5:00 PM close: present at 4:59 PM, gone at 5:01 PM), read from the show's own window.
 */
import { cleanup, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowPublicLanding } from '../ShowPublicLanding';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import type { Show } from '@/types/show-types';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', async importOriginal => {
  const original = await importOriginal<typeof import('@/lib/supabase')>();
  return {
    ...original,
    supabase: Object.assign(
      Object.create(Object.getPrototypeOf(original.supabase)),
      original.supabase,
      { rpc }
    ),
  };
});
vi.mock('@/features/payments/ServiceFeeNote', () => ({
  useServiceFeeApplies: () => true,
  ServiceFeeLine: () => <span>A service fee applies when you pay online.</span>,
}));
vi.mock('@/features/heritage/landing/HeritageLandingPage', () => ({
  HeritageLandingPage: () => <ServiceFeeLineInline />,
}));

const show = {
  id: 'show-1',
  name: 'Test Show',
  style: 'heritage',
  status: 'published',
  onlineEntriesEnabled: true,
  acceptCheckPayments: true,
  acceptCashPayments: false,
  entryOpenDate: '2000-01-01T00:00:00+00:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00:00',
  entryWindowTimeZone: 'America/Chicago',
} as unknown as Show;

const NOTE = 'Card payments are paused. Pay by check.';

describe('ShowPublicLanding payment note by closing moment', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: ['show-1'], error: null });
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const landing = (current: Show) => (
    <ShowPublicLanding
      show={current}
      landingTrials={[]}
      hasEntryClassInventory
      entryPendingReason={undefined}
    />
  );

  it('shows the note at 4:59 PM and drops it at 5:01 PM', async () => {
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    const { rerender } = render(landing(show));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
    rerender(landing({ ...show }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('keeps the note at 5:01 PM when the show has no closing time and closes at midnight', async () => {
    const wholeDay = { ...show, entryCloseTime: undefined } as Show;
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    const { rerender } = render(landing(wholeDay));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
    rerender(landing({ ...wholeDay }));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });
});
