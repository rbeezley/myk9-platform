/**
 * My Shows is one column at every width (MYK9-1447): today's show, upcoming shows soonest first
 * with their entries inline, then a collapsed Past shows section. `?show=` anchors to a show.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import {
  day,
  heartlandRows,
  makeClass,
  makeRow,
  NOW,
  toOrders,
} from '@/test/fixtures/myShowsFixtures';
import { groupEntriesByShow } from './groupEntriesByShow';
import { splitShowsIntoSections } from './myShowSections';
import { MyShowsList, type MyShowsListProps } from './MyShowsList';

function showRow(id: string, name: string, dog: string, start: string, end: string) {
  return makeRow({
    id: `e-${id}`,
    registrationId: `r-${id}`,
    showId: `show-${id}`,
    showName: name,
    showDate: day(start),
    showEndDate: day(end),
    dogId: `dog-${dog}`,
    dogName: dog,
    classes: [
      makeClass({
        id: `c-${id}`,
        classId: `class-${id}`,
        name: `${name} Container`,
        trialDate: day(start),
      }),
    ],
  });
}

// Deliberately out of order: past first, the later upcoming show before the earlier one.
function shuffledRows() {
  return [
    showRow('past', 'Prairie Past Trial', 'Pepper', '2026-09-12', '2026-09-13'),
    showRow('later', 'Later Upcoming Trial', 'Nova', '2026-11-14', '2026-11-15'),
    ...heartlandRows(),
    showRow('early', 'Early Upcoming Trial', 'Biscuit', '2026-11-07', '2026-11-08'),
  ];
}

function renderList(route = '/exhibitor/entries', overrides: Partial<MyShowsListProps> = {}) {
  const props: MyShowsListProps = {
    filteredEntries: toOrders(shuffledRows()),
    source: 'confirmed',
    seenResultReleaseKeys: new Set<string>(),
    now: NOW,
    onCheckInDay: vi.fn(),
    onOpenCheckIn: vi.fn(),
    onOpenEdit: vi.fn(),
    onOpenReceipts: vi.fn(),
    onLeaveClass: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<MyShowsList {...props} />, { initialRoute: route }) };
}

const SHOW_NAMES = [
  'Heartland Scent Work Classic',
  'Early Upcoming Trial',
  'Later Upcoming Trial',
  'Prairie Past Trial',
];

/** Document position of each element: lower comes first on the page. */
function isBefore(a: HTMLElement, b: HTMLElement): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('splitShowsIntoSections', () => {
  it('puts a running show in today, sorts upcoming soonest first and past most recent first', () => {
    const groups = groupEntriesByShow(
      toOrders([
        ...shuffledRows(),
        showRow('older', 'Older Past Trial', 'Rio', '2026-08-01', '2026-08-02'),
      ])
    );

    const sections = splitShowsIntoSections(groups, NOW);

    expect(sections.today.map(g => g.showName)).toEqual(['Heartland Scent Work Classic']);
    expect(sections.upcoming.map(g => g.showName)).toEqual([
      'Early Upcoming Trial',
      'Later Upcoming Trial',
    ]);
    expect(sections.past.map(g => g.showName)).toEqual(['Prairie Past Trial', 'Older Past Trial']);
  });
});

describe('MyShowsList sections', () => {
  beforeEach(() => {
    localStorage.clear();
    mockViewportWidth(1280);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('orders today, upcoming soonest first, then Past shows', () => {
    renderList();

    const today = screen.getByRole('heading', { name: 'Today' });
    const upcoming = screen.getByRole('heading', { name: 'Upcoming shows' });
    const pastToggle = screen.getByRole('heading', { name: 'Past shows' });
    const [heartland, early, later] = SHOW_NAMES.slice(0, 3).map(name =>
      screen.getByRole('heading', { name })
    );

    expect(isBefore(today, heartland!)).toBe(true);
    expect(isBefore(heartland!, upcoming)).toBe(true);
    expect(isBefore(upcoming, early!)).toBe(true);
    expect(isBefore(early!, later!)).toBe(true);
    expect(isBefore(later!, pastToggle)).toBe(true);
  });

  it('keeps Past shows collapsed until opened', async () => {
    const user = userEvent.setup();
    renderList();
    // Collapsed, it still says how many and the latest result (MYK9-3433 step 6).
    const toggle = screen.getByRole('button', { name: /^1 show\b/ });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'Prairie Past Trial' })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Prairie Past Trial' })).toBeInTheDocument();
  });

  it("keeps today's show open and lists several upcoming shows as closed rows", () => {
    renderList();

    const today = screen.getByRole('region', { name: 'Heartland Scent Work Classic' });
    expect(within(today).getByText('Juni')).toBeInTheDocument();
    expect(
      within(today).getByRole('button', { name: 'Actions for Heartland Scent Work Classic' })
    ).toBeInTheDocument();

    for (const [name, dog] of [
      ['Early Upcoming Trial', 'Biscuit'],
      ['Later Upcoming Trial', 'Nova'],
    ] as const) {
      const region = screen.getByRole('region', { name });
      const row = within(region).getByRole('button', { name });
      expect(row).toHaveAttribute('aria-expanded', 'false');
      // The head names the dogs; the dog card and the Actions menu wait inside.
      expect(row).toHaveAccessibleDescription(new RegExp(`${dog}$`));
      expect(within(region).queryByRole('button', { name: `Actions for ${name}` })).toBeNull();
    }
    expect(screen.queryByTestId('master-detail-layout')).not.toBeInTheDocument();
  });

  it('opens an upcoming row in place, with its Actions menu and dogs inside', async () => {
    const user = userEvent.setup();
    renderList();
    const region = screen.getByRole('region', { name: 'Early Upcoming Trial' });

    await user.click(within(region).getByRole('button', { name: 'Early Upcoming Trial' }));

    expect(within(region).getByRole('button', { name: 'Early Upcoming Trial' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(
      within(region).getByRole('button', { name: 'Actions for Early Upcoming Trial' })
    ).toBeInTheDocument();
    expect(within(region).getByText('Early Upcoming Trial Container')).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Early Upcoming Trial' })).toHaveAttribute(
      'data-panel-open'
    );
    // The other row stays as it was.
    expect(screen.getByRole('button', { name: 'Later Upcoming Trial' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('says each dog in one line in an opened row, with the show page link and no class menus', async () => {
    const user = userEvent.setup();
    renderList();
    const region = screen.getByRole('region', { name: 'Early Upcoming Trial' });

    await user.click(within(region).getByRole('button', { name: 'Early Upcoming Trial' }));

    const line = within(region).getByTestId('my-show-dog-line');
    expect(within(line).getByText('Biscuit')).toBeInTheDocument();
    expect(within(line).getByText('Early Upcoming Trial Container')).toBeInTheDocument();
    expect(
      within(region).getByRole('link', { name: 'Show page for Early Upcoming Trial' })
    ).toHaveAttribute('href', '/shows/show-early');
    expect(within(region).queryByRole('button', { name: /^Options for/ })).not.toBeInTheDocument();
  });

  it('keeps the full dog card for a show whose page cannot open', () => {
    const row = showRow('early', 'Early Upcoming Trial', 'Biscuit', '2026-11-07', '2026-11-08');
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([{ ...row, isShowUnreadable: true }]),
    });

    expect(screen.queryByTestId('my-show-dog-line')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Show page for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Options for Biscuit/ })).toBeInTheDocument();
  });

  it('keeps full cards on upcoming rows for a viewer who manages shows', () => {
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([
        showRow('early', 'Early Upcoming Trial', 'Biscuit', '2026-11-07', '2026-11-08'),
      ]),
      viewerManagesShows: true,
    });

    expect(screen.queryByTestId('my-show-dog-line')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Options for Biscuit/ })).toBeInTheDocument();
  });

  it('keeps result links beside the full cards of a past show for a viewer who manages shows', () => {
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([
        showRow('past', 'Prairie Past Trial', 'Pepper', '2026-09-12', '2026-09-13'),
      ]),
      viewerManagesShows: true,
    });

    expect(screen.queryByTestId('past-show-results')).not.toBeInTheDocument();
    const links = screen.getByTestId('past-show-links');
    expect(within(links).getByRole('link', { name: 'Pepper\u2019s record' })).toHaveAttribute(
      'href',
      '/dogs/dog-Pepper'
    );
    expect(
      within(links).getByRole('link', { name: 'All results for this show in Ringside' })
    ).toHaveAttribute('href', '/at-show/show-past');
  });

  it('keeps the full card when a class already runs today in its trial zone', () => {
    // 17:00 UTC is already the next morning on Kiritimati (UTC+14): the browser still files the
    // show as upcoming, but its class runs today where the trial is.
    const row = showRow('kiri', 'Island Trial', 'Biscuit', '2026-10-25', '2026-10-25');
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([
        {
          ...row,
          classes: row.classes.map(cls => ({ ...cls, trialTimezone: 'Pacific/Kiritimati' })),
        },
      ]),
    });

    expect(screen.getByRole('button', { name: 'Island Trial' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.queryByTestId('my-show-dog-line')).not.toBeInTheDocument();
  });

  it('opens a single upcoming show by itself', () => {
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([
        showRow('early', 'Early Upcoming Trial', 'Biscuit', '2026-11-07', '2026-11-08'),
      ]),
    });

    expect(screen.getByRole('button', { name: 'Early Upcoming Trial' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(
      screen.getByRole('button', { name: 'Actions for Early Upcoming Trial' })
    ).toBeInTheDocument();
  });

  it('opens the row a link names, and only that one', () => {
    renderList('/exhibitor/entries?show=show-later');

    expect(screen.getByRole('button', { name: 'Later Upcoming Trial' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Early Upcoming Trial' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('is the same column at 1024 and 390', () => {
    for (const width of [1024, 390]) {
      mockViewportWidth(width);
      const { unmount } = renderList();
      expect(screen.queryByTestId('master-detail-layout')).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 3, name: 'Early Upcoming Trial' })
      ).toBeInTheDocument();
      unmount();
    }
  });

  it('shows the empty state when no show is listed', () => {
    renderList('/exhibitor/entries', { filteredEntries: [], emptyState: <p>nothing here</p> });

    expect(screen.getByText('nothing here')).toBeInTheDocument();
  });

  it('opens Past shows by default when there is nothing else to show', () => {
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([
        showRow('past', 'Prairie Past Trial', 'Pepper', '2026-09-12', '2026-09-13'),
      ]),
    });

    expect(screen.getByRole('heading', { name: 'Prairie Past Trial' })).toBeInTheDocument();
    // The only past show opens by itself, to its results rather than dog cards (step 6).
    const results = screen.getByTestId('past-show-results');
    expect(within(results).getByText('Pepper')).toBeInTheDocument();
    expect(within(results).getAllByText('not run').length).toBeGreaterThan(0);
    // Nothing was scored there, so the folded line claims no result.
    expect(screen.getByRole('button', { name: '1 show' })).toBeInTheDocument();
  });

  it('names the latest show and its result on the folded Past shows line', () => {
    const scored = showRow('past', 'Prairie Past Trial', 'Pepper', '2026-09-12', '2026-09-13');
    scored.classes = scored.classes.map(cls => ({
      ...cls,
      isScored: true,
      resultStatus: 'qualified',
      searchTimeSeconds: 52.4,
      finalPlacement: 2,
      classScoredCount: 14,
      resultsReleasedAt: '2026-09-13T22:00:00Z',
      judgeSignedOffAt: '2026-09-13T21:00:00Z',
    }));
    renderList('/exhibitor/entries', {
      filteredEntries: toOrders([...heartlandRows(), scored]),
    });

    const toggle = screen.getByRole('button', { name: /^1 show\b/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAccessibleName(
      '1 show · latest: Prairie Past Trial, Pepper qualified in 1 of 1'
    );
  });
});

describe('MyShowsList ?show= anchor', () => {
  beforeEach(() => {
    localStorage.clear();
    mockViewportWidth(1280);
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('scrolls to and marks the show it names, then lets the mark go', async () => {
    vi.useFakeTimers();
    renderList('/exhibitor/entries?show=show-later');

    const section = document.getElementById('my-show-show-later')!;
    expect(section).toHaveAttribute('data-highlighted', 'true');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.instances[0]).toBe(section);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
    expect(within(section).getByRole('heading', { name: 'Later Upcoming Trial' })).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(section).not.toHaveAttribute('data-highlighted');
    vi.useRealTimers();
  });

  it('jumps instantly when the viewer prefers reduced motion', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    });
    renderList('/exhibitor/entries?show=show-early');

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'start',
    });
  });

  it('opens Past shows for a past show it names', () => {
    renderList('/exhibitor/entries?show=show-past');

    const section = document.getElementById('my-show-show-past')!;
    expect(section).toHaveAttribute('data-highlighted', 'true');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a show that is not listed', () => {
    renderList('/exhibitor/entries?show=gone');

    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector('[data-highlighted]')).toBeNull();
  });
});
