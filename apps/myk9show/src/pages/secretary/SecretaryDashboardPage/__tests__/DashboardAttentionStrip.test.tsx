import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showFactory } from '@/test/utils/factories';
import { render, screen } from '@/test/utils/testUtils';
import { DashboardAttentionStrip } from '../DashboardAttentionStrip';

describe('DashboardAttentionStrip', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists urgent rows before info rows', () => {
    render(
      <>
        <DashboardAttentionStrip
          upcoming={[]}
          items={[
            {
              showId: 'a',
              showName: 'A',
              kind: 'info',
              tier: 'later',
              text: 'Info row',
              href: '/a',
            },
            {
              showId: 'b',
              showName: 'B',
              kind: 'urgent',
              tier: 'soon',
              text: 'Urgent row',
              href: '/b',
            },
          ]}
        />
      </>
    );
    const rows = screen.getAllByRole('link').map(link => link.textContent);
    expect(rows[0]).toContain('Urgent row');
    expect(rows[1]).toContain('Info row');
  });

  it('merges an entry-close row above info rows and drops it after the closing minute', () => {
    // Opens Dec 23 08:00, closes Dec 27 17:00 America/Chicago (CST) = 23:00 UTC.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T22:58:30Z'));
    const upcoming = [
      showFactory.build({
        id: 'show-1',
        name: 'Winter Trials',
        startDate: '2027-01-01',
        status: 'published',
        entryOpenDate: '2026-12-23',
        entryOpenTime: '08:00',
        entryCloseDate: '2026-12-27',
        entryCloseTime: '17:00',
        entryWindowTimeZone: 'America/Chicago',
      }),
    ];
    render(
      <DashboardAttentionStrip
        upcoming={upcoming}
        items={[
          {
            showId: 'a',
            showName: 'A',
            kind: 'info',
            tier: 'later',
            text: 'Info row',
            href: '/a',
          },
        ]}
      />
    );
    const rows = screen.getAllByRole('link').map(link => link.textContent);
    expect(rows[0]).toContain('Entries close');
    expect(rows[1]).toContain('Info row');

    // Still inside the inclusive closing minute (22:59:30).
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText(/Entries close/)).toBeInTheDocument();

    // 23:01:30, past the closing minute: the 60 s tick re-evaluates.
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(screen.queryByText(/Entries close/)).not.toBeInTheDocument();
    expect(screen.getByText('Info row')).toBeInTheDocument();
  });
});
