/**
 * MYK9-2686: the public landing's Enter control and its pay-by-check note follow the show's
 * closing MOMENT, read in the show's own zone, not the closing day. Real heritage page; the
 * rendered Enter link and note, not the hook's value.
 */
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ShowPublicLanding } from '../ShowPublicLanding';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ClassInfo } from '@/components/shows/tabs/ClassesTab';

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
  useServiceFeeApplies: () => false,
  ServiceFeeLine: () => null,
}));
vi.mock('@/services/database/club-memberships/officers', () => ({
  fetchShowClubOfficers: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  fetchShowCommittee: vi.fn().mockResolvedValue([]),
}));

const SHOW_ID = 'show-1';
const ENTER_HREF = `/shows/${SHOW_ID}/register`;
const PAUSED_NOTE = 'Card payments are paused. Pay by check.';

const show = {
  id: SHOW_ID,
  name: 'Timed Window Show',
  style: 'heritage',
  status: 'published',
  onlineEntriesEnabled: true,
  acceptCheckPayments: true,
  acceptCashPayments: false,
  entryOpenDate: '2026-12-05T00:00:00+00:00',
  entryOpenTime: '08:00:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00:00',
  entryWindowTimeZone: 'America/Chicago',
  startDate: '2027-01-23',
  endDate: '2027-01-24',
} as unknown as Show;

// The show's zone is its first trial's: Central, three hours behind a Pacific-set viewer clock.
const trial = {
  id: 'trial-1',
  showId: SHOW_ID,
  trialDate: '2027-01-23',
  trialNumber: 'Trial 1',
  status: 'no-status',
  timezone: 'America/Chicago',
} as unknown as Trial;

const renderLanding = () =>
  render(
    <ShowPublicLanding
      show={show}
      landingTrials={[trial]}
      hasEntryClassInventory
      entryPendingReason={undefined}
    />
  );

describe('ShowPublicLanding at the closing minute (MYK9-2686)', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [SHOW_ID], error: null });
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('offers Enter and the pay-by-check note at 4:59 PM on a 5:00 PM close', async () => {
    // Dec 19 16:59 CST = 22:59 UTC.
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    const { container } = renderLanding();
    expect(await screen.findByText(PAUSED_NOTE)).toBeInTheDocument();
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).not.toBeNull();
  });

  it('drops Enter and the note at 5:01 PM', async () => {
    // Dec 19 17:01 CST = 23:01 UTC.
    vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
    const { container } = renderLanding();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByText(PAUSED_NOTE)).not.toBeInTheDocument();
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).toBeNull();
  });
});

describe('ShowPublicLanding on a cold visit (MYK9-2686)', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [SHOW_ID], error: null });
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads a Pacific show in Pacific time while the landing trial list is still empty', async () => {
    // Dec 19 15:30 PST = 23:30 UTC: past 5:01 PM Eastern, before 5:01 PM Pacific.
    vi.setSystemTime(new Date('2026-12-19T23:30:00Z'));
    const pacificShow = {
      ...show,
      entryWindowTimeZone: undefined,
      trials: [
        {
          id: 'trial-1',
          date: '2027-01-23',
          timezone: 'America/Los_Angeles',
          classes: [{ id: 'c' }],
        },
      ],
    } as unknown as Show;
    const { container } = render(
      <ShowPublicLanding
        show={pacificShow}
        landingTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );
    expect(await screen.findByText(PAUSED_NOTE)).toBeInTheDocument();
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).not.toBeNull();
  });
});

describe('ShowPublicLanding with offered classes loaded (MYK9-2686)', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [SHOW_ID], error: null });
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a Pacific show in Pacific time once classes rebuild the preview trials without zones', async () => {
    // 23:30 UTC: closed by an Eastern clock, still open by the Pacific one.
    vi.setSystemTime(new Date('2026-12-19T23:30:00Z'));
    const pacificShow = {
      ...show,
      entryWindowTimeZone: undefined,
      trials: [{ id: 'trial-1', date: '2027-01-23', timezone: 'America/Los_Angeles' }],
    } as unknown as Show;
    const zoneless = { ...trial, timezone: undefined } as unknown as Trial;
    const offeredClasses = [
      {
        id: 'class-1',
        name: 'Novice Containers',
        element: 'Container',
        level: 'Novice',
        section: 'A',
        trialId: 'trial-1',
      },
    ] as unknown as ClassInfo[];
    const { container } = render(
      <ShowPublicLanding
        show={pacificShow}
        landingTrials={[zoneless]}
        offeredClasses={offeredClasses}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );
    expect(await screen.findByText(PAUSED_NOTE)).toBeInTheDocument();
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).not.toBeNull();
  });
});

describe('a mounted landing across the closing instant (MYK9-2686)', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [SHOW_ID], error: null });
    vi.useFakeTimers({
      toFake: [
        'Date',
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('flips "Entries close" to done and removes Enter without remounting', async () => {
    // Dec 19 16:59:30 CST = 22:59:30 UTC; closes at 17:01:00 CST.
    vi.setSystemTime(new Date('2026-12-19T22:59:30Z'));
    const headline = { ...show, style: 'headline' } as unknown as Show;
    const { container } = render(
      <ShowPublicLanding
        show={headline}
        landingTrials={[trial]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    const closeStep = () =>
      Array.from(container.querySelectorAll('.step')).find(step =>
        step.textContent?.includes('Entries close')
      );
    expect(closeStep()).not.toHaveClass('done');
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).not.toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    });
    expect(closeStep()).toHaveClass('done');
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).toBeNull();
  });
});
